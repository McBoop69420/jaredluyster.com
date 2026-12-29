// The DVR's data: a private watch queue of YouTube videos (`queue.json` in the DVR bucket), a
// read-only snapshot of Plex (`plex.json`, written by scripts/dvr-plex-sync.ps1 on JARED-SERVER,
// which also writes `plex-play.json` so shared servers can stream on the page),
// and the videos in the owner's private YouTube playlist called "DVR" (`youtube-playlist.json`,
// written by scripts/dvr-youtube-sync.mjs), which flow into the queue. Shows on YouTube (the catalog
// in shows.ts) feed the queue one episode at a time. Nothing is recorded or downloaded; YouTube
// plays from YouTube, Plex from Plex (a shared server streams into the page; the rest opens in Plex).
//
// Pure functions only (no R2, no Request) so the rules can be unit-tested directly. This file
// exports helpers only (no onRequest*), so Pages doesn't turn it into a route.

export type QueueItem = {
  id: string; // the 11-character YouTube video id, or "dropout-" and Dropout's number for an episode there
  title: string;
  channel: string;
  channelUrl: string;
  addedAt: string; // ISO time
  published: string; // ISO time YouTube released it, "" until looked up; the page orders the queue by it
  watched: boolean;
  watchedAt: string; // ISO time, "" while unwatched
  position: number; // seconds into the video, for resuming
  duration: number; // seconds, 0 until the player reports it
  embeddable: boolean; // false when it can't play on another site (the uploader blocks it, or it's on Dropout): the page links out instead
  show: string; // the followed show this episode was queued for (a SHOWS key), "" for anything else
};

// A followed show: `current` is its episode that is up now. `queued` says it has been put in the
// queue; once that queue item is watched or removed, the show moves on to the next episode.
export type Follow = { key: string; current: string; queued: boolean };

// `imported`: ids already taken in from the YouTube playlist, so a video removed here doesn't come
// back while it's still in the playlist.
export type Queue = { version: 1; items: QueueItem[]; imported: string[]; shows: Follow[] };

// Bounded: the whole queue is rewritten on every change. Watched videos are trimmed first.
export const MAX_ITEMS = 1500;
export const MAX_IMPORTED = 5000; // a YouTube playlist holds at most 5,000 videos
const MAX = { title: 200, channel: 120, url: 300 };

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SHOW_KEY = /^[a-z0-9-]{1,40}$/;
const MAX_FOLLOWS = 50;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function isVideoId(v: unknown): v is string {
  return typeof v === "string" && VIDEO_ID.test(v);
}

// Anything the queue can hold: a YouTube video, or a show's episode on Dropout. Dropout's come only
// from the catalog in shows.ts, never from a pasted link.
const DROPOUT_ID = /^dropout-\d{5,10}$/;
export function isItemId(v: unknown): v is string {
  return isVideoId(v) || (typeof v === "string" && DROPOUT_ID.test(v));
}

// Accepts any of the link shapes YouTube hands out (watch, youtu.be, shorts, live, embed) and a
// bare video id. Returns null for anything else, including playlists and channels.
export function parseYouTubeId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (isVideoId(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    id = parts[0] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "live", "embed", "v", "e"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  return isVideoId(id) ? id : null;
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 24 * 3600 * 10) : 0;
}

function iso(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export function safeUrl(v: unknown): string {
  const s = str(v, MAX.url);
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export function emptyQueue(): Queue {
  return { version: 1, items: [], imported: [], shows: [] };
}

export function normalizeItem(raw: unknown): QueueItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isItemId(r.id)) return null;
  const watched = r.watched === true;
  return {
    id: r.id,
    title: str(r.title, MAX.title) || "YouTube video",
    channel: str(r.channel, MAX.channel),
    channelUrl: safeUrl(r.channelUrl),
    addedAt: iso(r.addedAt) || new Date(0).toISOString(),
    // The same as addedAt was a stand-in for a date YouTube withheld, not a real one: look it up again.
    published: iso(r.published) === iso(r.addedAt) ? "" : iso(r.published),
    watched,
    watchedAt: watched ? iso(r.watchedAt) : "",
    position: num(r.position),
    duration: num(r.duration),
    embeddable: r.embeddable !== false,
    show: typeof r.show === "string" && SHOW_KEY.test(r.show) ? r.show : "",
  };
}

export function normalizeQueue(raw: unknown): Queue {
  const items: QueueItem[] = [];
  const seen = new Set<string>();
  const list = raw && typeof raw === "object" ? (raw as { items?: unknown }).items : null;
  for (const entry of Array.isArray(list) ? list : []) {
    const item = normalizeItem(entry);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      items.push(item);
    }
  }
  const r = raw && typeof raw === "object" ? (raw as { imported?: unknown; shows?: unknown }) : {};
  return { version: 1, items: trim(items), imported: cleanIds(r.imported), shows: cleanFollows(r.shows) };
}

function cleanFollows(raw: unknown): Follow[] {
  const out: Follow[] = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    if (!f || typeof f !== "object") continue;
    const { key, current, queued } = f as Record<string, unknown>;
    if (typeof key !== "string" || !SHOW_KEY.test(key) || !isItemId(current) || out.some((o) => o.key === key)) continue;
    out.push({ key, current, queued: queued === true });
    if (out.length >= MAX_FOLLOWS) break;
  }
  return out;
}

// Valid, unique video ids, newest (last) kept when over the cap.
function cleanIds(raw: unknown): string[] {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).filter(isVideoId))];
  return ids.slice(-MAX_IMPORTED);
}

// Over the cap, drop the oldest watched videos first, then the oldest unwatched.
function trim(items: QueueItem[]): QueueItem[] {
  if (items.length <= MAX_ITEMS) return items;
  const drop = new Set<QueueItem>();
  const byAge = (a: QueueItem, b: QueueItem) => (a.watchedAt || a.addedAt).localeCompare(b.watchedAt || b.addedAt);
  const ranked = [...items.filter((i) => i.watched).sort(byAge), ...items.filter((i) => !i.watched).sort(byAge)];
  for (const item of ranked) {
    if (items.length - drop.size <= MAX_ITEMS) break;
    drop.add(item);
  }
  return items.filter((i) => !drop.has(i));
}

export type VideoInfo = { title: string; channel: string; channelUrl: string; embeddable: boolean; published?: string };

// Adds a video to the front of the queue. A video already there moves back to the front and,
// if it was watched, returns to the unwatched list (you asked to see it again).
export function addVideo(queue: Queue, id: string, info: VideoInfo, now: Date): { queue: Queue; item: QueueItem; existed: boolean } {
  const existing = queue.items.find((i) => i.id === id);
  const item: QueueItem = existing
    ? { ...existing, watched: false, watchedAt: "", addedAt: now.toISOString() }
    : normalizeItem({ id, ...info, addedAt: now.toISOString(), watched: false })!;
  if (existing && info.title && info.title !== "YouTube video") {
    item.title = str(info.title, MAX.title);
    item.channel = str(info.channel, MAX.channel) || existing.channel;
    item.channelUrl = safeUrl(info.channelUrl) || existing.channelUrl;
  }
  if (existing && !item.published) item.published = iso(info.published);
  const items = [item, ...queue.items.filter((i) => i.id !== id)];
  return { queue: { ...queue, items: trim(items) }, item, existed: Boolean(existing) };
}

export type Patch = { watched?: boolean; position?: number; duration?: number };

export function parsePatch(raw: unknown): Patch | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const patch: Patch = {};
  if ("watched" in r) {
    if (typeof r.watched !== "boolean") return null;
    patch.watched = r.watched;
  }
  if ("position" in r) {
    if (typeof r.position !== "number" || !Number.isFinite(r.position) || r.position < 0) return null;
    patch.position = num(r.position);
  }
  if ("duration" in r) {
    if (typeof r.duration !== "number" || !Number.isFinite(r.duration) || r.duration < 0) return null;
    patch.duration = num(r.duration);
  }
  return Object.keys(patch).length ? patch : null;
}

export function applyPatch(queue: Queue, id: string, patch: Patch, now: Date): Queue | null {
  const idx = queue.items.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  const item = { ...queue.items[idx] };
  if (patch.duration !== undefined && patch.duration > 0) item.duration = patch.duration;
  if (patch.position !== undefined) item.position = patch.position;
  if (patch.watched !== undefined) {
    if (patch.watched && !item.watched) item.watchedAt = now.toISOString();
    if (!patch.watched) item.watchedAt = "";
    item.watched = patch.watched;
    // Finished or reset: the next play starts from the top.
    item.position = 0;
  }
  const items = queue.items.slice();
  items[idx] = item;
  return { ...queue, items };
}

// Queue videos whose release date isn't known yet. Show episodes don't need one: each show has its
// own card, and is watched in its own order.
export function undated(queue: Queue): string[] {
  return queue.items.filter((i) => !i.watched && !i.show && !i.published).map((i) => i.id);
}

// Fills in release dates that aren't known yet. Returns null when nothing changed.
export function setPublished(queue: Queue, dates: Map<string, string>): Queue | null {
  let changed = false;
  const items = queue.items.map((i) => {
    const published = i.published ? "" : iso(dates.get(i.id));
    if (!published) return i;
    changed = true;
    return { ...i, published };
  });
  return changed ? { ...queue, items } : null;
}

export function removeVideo(queue: Queue, id: string): Queue | null {
  const items = queue.items.filter((i) => i.id !== id);
  return items.length === queue.items.length ? null : { ...queue, items };
}

// YouTube's oEmbed answer, reduced to what the queue keeps. Anything unexpected falls back to
// a placeholder title, which the page shows until the player loads the real one.
export function videoInfoFromOEmbed(body: unknown): VideoInfo {
  const r = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return {
    title: str(r.title, MAX.title) || "YouTube video",
    channel: str(r.author_name, MAX.channel),
    channelUrl: safeUrl(r.author_url),
    embeddable: true,
  };
}

// Plex images are uploaded by the sync job as plex-thumbs/<ratingKey>-<version>.jpg (posters) and
// <ratingKey>-<version>-w.jpg (16:9, for the Continue watching row). A friend's shared server's
// images start with the first 8 characters of its id (rating keys repeat across servers).
const THUMB_NAME = /^(?:[0-9a-z]{8}-)?[0-9]{1,10}-[0-9]{1,12}(-w)?\.jpg$/;
export function isThumbName(v: unknown): v is string {
  return typeof v === "string" && THUMB_NAME.test(v);
}

// ---------- playing a shared Plex server here ----------
// `plex-play.json`, written by the sync job: for each server a friend shares, its addresses and
// the access token plex.tv gives this account for it (that share only, never the account's own
// token). The page asks for one server's entry when you press play and streams from that server
// directly, through Plex's own transcoder. Its machine id is what the snapshot's libraries carry.

export type PlexPlayServer = { machineId: string; name: string; token: string; uris: string[] };

const MACHINE_ID = /^[0-9a-z]{8,64}$/;
const PLEX_TOKEN = /^[A-Za-z0-9_-]{8,200}$/;
// A server's own plex.direct name (public address or Plex's relay), or this machine's Plex in local dev.
const PLEX_URI = /^(?:https:\/\/[0-9a-z-]{1,80}\.[0-9a-f]{32}\.plex\.direct(?::\d{1,5})?|http:\/\/127\.0\.0\.1:32400)$/;
const MAX_PLAY_SERVERS = 20;
const MAX_URIS = 8;

export function isMachineId(v: unknown): v is string {
  return typeof v === "string" && MACHINE_ID.test(v);
}

export function normalizePlexPlay(raw: unknown): PlexPlayServer[] {
  const list = raw && typeof raw === "object" ? (raw as { servers?: unknown }).servers : null;
  if (!Array.isArray(list)) return [];
  const out: PlexPlayServer[] = [];
  for (const s of list.slice(0, MAX_PLAY_SERVERS)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    if (!isMachineId(o.machineId) || typeof o.token !== "string" || !PLEX_TOKEN.test(o.token)) continue;
    const uris = Array.isArray(o.uris) ? o.uris.filter((u): u is string => typeof u === "string" && PLEX_URI.test(u)).slice(0, MAX_URIS) : [];
    if (!uris.length || out.some((x) => x.machineId === o.machineId)) continue;
    out.push({ machineId: o.machineId, name: str(o.name, MAX.channel), token: o.token, uris });
  }
  return out;
}

// ---------- the YouTube "DVR" playlist ----------

export type PlaylistItem = VideoInfo & { id: string; addedAt: string; duration: number };
export type Playlist = { syncedAt: string; title: string; items: PlaylistItem[] };

// The sync job's snapshot, cleaned: valid ids only, once each, in playlist order.
export function normalizePlaylist(raw: unknown): Playlist | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const items: PlaylistItem[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(r.items) ? r.items : []) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (!isVideoId(e.id) || seen.has(e.id)) continue;
    seen.add(e.id);
    items.push({
      id: e.id,
      title: str(e.title, MAX.title) || "YouTube video",
      channel: str(e.channel, MAX.channel),
      channelUrl: safeUrl(e.channelUrl),
      embeddable: e.embeddable !== false,
      addedAt: iso(e.addedAt),
      duration: num(e.duration),
    });
    if (items.length >= MAX_IMPORTED) break;
  }
  return { syncedAt: iso(r.syncedAt), title: str(r.title, MAX.title) || "DVR", items };
}

// Takes in the playlist's videos the queue hasn't seen before, newest at the front. A video already
// in the queue (pasted earlier) stays as it is. Returns null when there is nothing new.
export function importPlaylist(queue: Queue, playlist: Playlist, now: Date): { queue: Queue; added: number } | null {
  const known = new Set(queue.imported);
  const fresh = playlist.items.filter((p) => !known.has(p.id));
  if (!fresh.length) return null;
  const inQueue = new Set(queue.items.map((i) => i.id));
  const oldestFirst = fresh.slice().sort((a, b) => (a.addedAt || "").localeCompare(b.addedAt || ""));
  let items = queue.items;
  let added = 0;
  for (const p of oldestFirst) {
    if (inQueue.has(p.id)) continue;
    const item = normalizeItem({ ...p, addedAt: p.addedAt || now.toISOString(), watched: false })!;
    items = [item, ...items];
    inQueue.add(p.id);
    added++;
  }
  const imported = cleanIds([...queue.imported, ...oldestFirst.map((p) => p.id)]);
  return { queue: { ...queue, items: trim(items), imported }, added };
}

// ---------- shows: a series watched in order, one episode in the queue at a time ----------

// An episode with a `url` is watched there, not here (Dropout lets no other site play its videos), and
// brings its own `image`. One without is a YouTube video, played on the page.
export type Episode = { id: string; label: string; title: string; duration: number; url?: string; image?: string };
// `loop`: after the last episode the show starts over from the first, rather than waiting.
export type Show = { key: string; title: string; channel: string; channelUrl: string; episodes: Episode[]; loop?: boolean };

function episodeItem(show: Show, ep: Episode): VideoInfo {
  const name = [show.title, ep.label].filter(Boolean).join(" ");
  return {
    title: ep.title ? `${name}: ${ep.title}` : name,
    channel: show.channel || show.title,
    channelUrl: show.channelUrl,
    embeddable: !ep.url,
  };
}

// Puts an episode at the front of the queue, unwatched, tagged with its show. Like addVideo, a
// copy already there (pasted, or watched before) moves up rather than repeating.
function queueEpisode(queue: Queue, show: Show, ep: Episode, now: Date): Queue {
  const r = addVideo(queue, ep.id, episodeItem(show, ep), now);
  const item = { ...r.item, show: show.key, duration: r.item.duration || num(ep.duration) };
  return { ...r.queue, items: r.queue.items.map((i) => (i.id === ep.id ? item : i)) };
}

// Brings each followed show up to date: queues its current episode if it isn't yet, and moves on to
// the next episode once the current one is watched or taken off the queue (that is how you skip
// one). After the last episode the show waits, and picks up again when the catalog gains more, or
// starts over from the first episode if the show loops.
// Returns null when nothing changed.
export function syncShows(queue: Queue, catalog: Show[], now: Date): Queue | null {
  let q = queue;
  let changed = false;
  q.shows.forEach((follow, n) => {
    const show = catalog.find((s) => s.key === follow.key);
    if (!show) return;
    let f = follow;
    const idx = show.episodes.findIndex((e) => e.id === f.current);
    if (idx < 0) return;
    if (f.queued) {
      const item = q.items.find((i) => i.id === f.current);
      if (item && !item.watched) return;
      const next = show.episodes[idx + 1] ?? (show.loop ? show.episodes[0] : undefined);
      if (!next) return;
      f = { ...f, current: next.id, queued: false };
    }
    const ep = show.episodes.find((e) => e.id === f.current)!;
    q = queueEpisode(q, show, ep, now);
    const shows = q.shows.slice();
    shows[n] = { ...f, queued: true };
    q = { ...q, shows };
    changed = true;
  });
  return changed ? q : null;
}

// Follows a show from a chosen episode (also how you jump around in one you follow). The show's
// other unwatched episodes leave the queue, so only the chosen one is up.
export function followShow(queue: Queue, catalog: Show[], key: string, episodeId: string, now: Date): Queue | null {
  const show = catalog.find((s) => s.key === key);
  const ep = show?.episodes.find((e) => e.id === episodeId);
  if (!show || !ep) return null;
  const items = queue.items.filter((i) => i.show !== key || i.watched || i.id === ep.id);
  const shows = queue.shows.filter((f) => f.key !== key);
  if (shows.length >= MAX_FOLLOWS) return null;
  // A copy of the episode watched before comes back unwatched: you chose to see it again.
  return queueEpisode({ ...queue, items, shows: [...shows, { key, current: ep.id, queued: true }] }, show, ep, now);
}

// Stops following a show; its unwatched episode leaves the queue.
export function unfollowShow(queue: Queue, key: string): Queue | null {
  if (!queue.shows.some((f) => f.key === key)) return null;
  return {
    ...queue,
    items: queue.items.filter((i) => i.show !== key || i.watched),
    shows: queue.shows.filter((f) => f.key !== key),
  };
}

// The catalog as the page needs it (where you are in each show comes from the queue's `shows`).
export function catalogView(catalog: Show[]) {
  return catalog.map((show) => ({
    key: show.key,
    title: show.title,
    channel: show.channel,
    channelUrl: show.channelUrl,
    episodes: show.episodes.map((e) => ({ id: e.id, label: e.label, title: e.title, duration: e.duration, url: e.url, image: e.image })),
  }));
}
