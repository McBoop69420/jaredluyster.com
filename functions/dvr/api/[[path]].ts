// Serves /dvr/api/* for dvr.jaredluyster.com: one place to keep up with what to watch. A private
// queue of YouTube videos (pasted links) and a read-only snapshot of the Plex server on
// JARED-SERVER and the servers friends share with it, all in the DVR R2 bucket. Nothing is
// recorded: YouTube plays from YouTube, a shared server's movies and shows stream from that server
// into the page, and the rest of Plex opens in Plex. Pages calls this by the absolute /dvr/api/ path even on the subdomain,
// because Pages only runs a Function for the path as requested, never one a middleware rewrite
// produces.
//
// Nothing here is public. Gated twice, the same layering as fhcondos:
//   1. a `dvr` Access application covers the whole dvr.jaredluyster.com host;
//   2. this Function verifies the signed Access JWT itself and only answers on that host, so the
//      ungated *.pages.dev copy and the apex's /dvr/ path get nothing. Only emails in
//      DVR_OWNER_EMAILS (a SECRET, the repo is public) get in; until it is set every route
//      answers 503 (fails closed).
//
//   GET    state          the queue, the latest Plex snapshot (or null), the YouTube playlist's
//                         sync status (or null), the show catalog, the Plex servers that play
//                         here (machine ids only), who is signed in, and `more`: true while
//                         some channels still wait to be checked (load again at once). New
//                         videos in the playlist snapshot, new Dan Le Batard live shows (live.ts),
//                         and followed shows' next episodes are taken into the queue here.
//   POST   queue          add a video: {"url": "<any YouTube link>"}; a repeat moves it to the top
//   PATCH  queue/<id>     {"watched": bool} and/or {"position": s, "duration": s}; watching a
//                         show's episode queues its next one
//   DELETE queue/<id>     take it off the list (for a show's episode, that skips it)
//   POST   shows/<key>    follow a show from an episode, or jump to one: {"episode": "<video id>"}
//   DELETE shows/<key>    stop following it
//   GET    thumb/<name>   a Plex poster the sync job uploaded (plex-thumbs/<name>)
//   GET    play/<machine> a shared Plex server's addresses and this account's access token for
//                         it, so the page can stream from it (plex-play.json, from the sync job)

import { authenticate, type AccessEnv } from "../../redzone/_lib/access.ts";
import {
  addVideo,
  applyPatch,
  catalogView,
  emptyQueue,
  followShow,
  importPlaylist,
  isMachineId,
  isThumbName,
  isItemId,
  normalizePlaylist,
  normalizePlexPlay,
  normalizeQueue,
  parsePatch,
  parseYouTubeId,
  removeVideo,
  setPublished,
  syncShows,
  undated,
  unfollowShow,
  videoInfoFromOEmbed,
  type Playlist,
  type Queue,
  type VideoInfo,
} from "../_lib/dvr.ts";
import { livePlaylist, readLive, releaseDate } from "../_lib/live.ts";
import { SHOWS } from "../_lib/shows.ts";

interface Env {
  DVR?: R2Bucket;
  DVR_OWNER_EMAILS?: string; // SECRET
  DVR_ACCESS_AUD?: string; // optional: the `dvr` Access app's AUD tag
  ACCESS_TEAM_DOMAIN?: string;
  // Local dev only (`wrangler pages dev --binding DVR_DEV_EMAIL=...`): skips the JWT check, and
  // only ever on a localhost host, so it can't open the real store.
  DVR_DEV_EMAIL?: string;
}

type Context = { request: Request; env: Env; params: { path?: string | string[] } };

const HOST = "dvr.jaredluyster.com";
const DEV_HOSTS = new Set(["localhost", "127.0.0.1", "dvr.localhost"]);
const QUEUE_KEY = "queue.json";
const PLEX_KEY = "plex.json";
const PLAYLIST_KEY = "youtube-playlist.json"; // written by scripts/dvr-youtube-sync.mjs
const PLAY_KEY = "plex-play.json"; // written by scripts/dvr-plex-sync.ps1
const MAX_BODY = 4096;
// Release dates looked up in one page load. A Worker may make only so many requests, and checking
// the channels takes most of them, so a load that just did that looks up none.
const MAX_DATES = 40;
// Plex is switched off for now: YouTube only. The state never carries a Plex snapshot or playable
// servers, and the poster and play routes answer 404. Set true to bring it all back (the sync job
// on JARED-SERVER keeps writing the files).
const PLEX_ENABLED = false;

export const onRequest = async (context: Context): Promise<Response> => {
  const { request, env } = context;
  const host = new URL(request.url).hostname.toLowerCase();
  const isDev = DEV_HOSTS.has(host);
  if (host !== HOST && !isDev) return json({ error: "not-found" }, 404);
  if (!env.DVR) return json({ error: "not-configured" }, 503);

  let email: string;
  if (isDev) {
    if (!env.DVR_DEV_EMAIL) return json({ error: "not-found" }, 404);
    email = env.DVR_DEV_EMAIL.toLowerCase();
  } else {
    const accessEnv: AccessEnv = { ACCESS_TEAM_DOMAIN: env.ACCESS_TEAM_DOMAIN, ACCESS_AUD: env.DVR_ACCESS_AUD };
    const auth = await authenticate(request, accessEnv, env.DVR_OWNER_EMAILS);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    email = auth.email;
  }

  const raw = context.params.path;
  const seg = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const method = request.method;
  const bucket = env.DVR;

  if (seg.length === 1 && seg[0] === "state") {
    if (method !== "GET") return json({ error: "method-not-allowed" }, 405, { Allow: "GET" });
    const loadedAt = new Date();
    const [read, plex, playlist, play, live] = await Promise.all([readQueue(bucket), PLEX_ENABLED ? readPlex(bucket) : null, readPlaylist(bucket), PLEX_ENABLED ? readPlay(bucket) : [], readLive(bucket, loadedAt)]);
    let queue = read.queue;
    // The feeds date their own videos, ones taken in before dates were kept included.
    const feedDates = new Map(live.items.map((i) => [i.id, i.published ?? ""]));
    const catchUp = (q: Queue): Queue | null => {
      const now = new Date();
      let imported: Queue | null = null;
      for (const source of [playlist, livePlaylist(live)]) {
        if (source) imported = importPlaylist(imported ?? q, source, now)?.queue ?? imported;
      }
      imported = setPublished(imported ?? q, feedDates) ?? imported;
      return syncShows(imported ?? q, SHOWS, now) ?? imported;
    };
    if (catchUp(queue)) {
      // New playlist videos, live shows or a show's next episode: take them in (a clash leaves it for next load).
      queue = (await mutate(bucket, catchUp)) ?? queue;
    }
    const need = live.more === undefined ? undated(queue).slice(0, MAX_DATES) : [];
    if (need.length) {
      const dates = new Map(await Promise.all(need.map(async (id) => [id, await releaseDate(id, loadedAt)] as const)));
      queue = (await mutate(bucket, (q) => setPublished(q, dates))) ?? queue;
    }
    const youtube = playlist ? { title: playlist.title, syncedAt: playlist.syncedAt, count: playlist.items.length } : null;
    const plexPlay = play.map((s) => s.machineId);
    return json({ queue, plex, playlist: youtube, shows: catalogView(SHOWS), plexPlay, email, more: !!live.more });
  }

  if (seg.length === 1 && seg[0] === "queue") {
    if (method !== "POST") return json({ error: "method-not-allowed" }, 405, { Allow: "POST" });
    const body = await readBody(request);
    const id = parseYouTubeId(body && typeof body === "object" ? (body as { url?: unknown }).url : null);
    if (!id) return json({ error: "not-a-video" }, 400);
    const [info, published] = await Promise.all([lookUp(id), releaseDate(id, new Date())]);
    if (!info) return json({ error: "unavailable" }, 404);
    if (published) info.published = published;
    let result: { item: unknown; existed: boolean } | null = null;
    const saved = await mutate(bucket, (queue) => {
      const r = addVideo(queue, id, info, new Date());
      result = { item: r.item, existed: r.existed };
      return r.queue;
    });
    if (!saved) return json({ error: "conflict" }, 409);
    return json({ ok: true, ...result!, queue: saved }, result!.existed ? 200 : 201);
  }

  if (seg.length === 2 && seg[0] === "queue" && isItemId(seg[1])) {
    const id = seg[1];
    if (method === "PATCH") {
      const patch = parsePatch(await readBody(request));
      if (!patch) return json({ error: "bad-patch" }, 400);
      let missing = false;
      const saved = await mutate(bucket, (queue) => {
        const next = applyPatch(queue, id, patch, new Date());
        if (!next) missing = true;
        return next && (syncShows(next, SHOWS, new Date()) ?? next);
      });
      if (missing) return json({ error: "not-found" }, 404);
      if (!saved) return json({ error: "conflict" }, 409);
      return json({ ok: true, item: saved.items.find((i) => i.id === id), queue: saved });
    }
    if (method === "DELETE") {
      let missing = false;
      const saved = await mutate(bucket, (queue) => {
        const next = removeVideo(queue, id);
        if (!next) missing = true;
        return next && (syncShows(next, SHOWS, new Date()) ?? next);
      });
      if (missing) return json({ error: "not-found" }, 404);
      if (!saved) return json({ error: "conflict" }, 409);
      return json({ ok: true, queue: saved });
    }
    return json({ error: "method-not-allowed" }, 405, { Allow: "PATCH, DELETE" });
  }

  if (seg.length === 2 && seg[0] === "shows" && SHOWS.some((s) => s.key === seg[1])) {
    const key = seg[1];
    if (method === "POST") {
      const body = await readBody(request);
      const episode = body && typeof body === "object" ? (body as { episode?: unknown }).episode : null;
      if (!isItemId(episode) || !SHOWS.find((s) => s.key === key)!.episodes.some((e) => e.id === episode)) {
        return json({ error: "not-an-episode" }, 400);
      }
      const saved = await mutate(bucket, (queue) => followShow(queue, SHOWS, key, episode, new Date()));
      if (!saved) return json({ error: "conflict" }, 409);
      return json({ ok: true, queue: saved });
    }
    if (method === "DELETE") {
      let missing = false;
      const saved = await mutate(bucket, (queue) => {
        const next = unfollowShow(queue, key);
        if (!next) missing = true;
        return next;
      });
      if (missing) return json({ error: "not-found" }, 404);
      if (!saved) return json({ error: "conflict" }, 409);
      return json({ ok: true, queue: saved });
    }
    return json({ error: "method-not-allowed" }, 405, { Allow: "POST, DELETE" });
  }

  if (PLEX_ENABLED && seg.length === 2 && seg[0] === "thumb" && isThumbName(seg[1])) {
    if (method !== "GET") return json({ error: "method-not-allowed" }, 405, { Allow: "GET" });
    const obj = await bucket.get(`plex-thumbs/${seg[1]}`);
    if (!obj) return json({ error: "not-found" }, 404);
    return new Response(obj.body, {
      headers: {
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        // The name carries Plex's thumb version, so a changed poster gets a new URL.
        "Cache-Control": "private, max-age=2592000, immutable",
      },
    });
  }

  if (PLEX_ENABLED && seg.length === 2 && seg[0] === "play" && isMachineId(seg[1])) {
    if (method !== "GET") return json({ error: "method-not-allowed" }, 405, { Allow: "GET" });
    const server = (await readPlay(bucket)).find((s) => s.machineId === seg[1]);
    if (!server) return json({ error: "not-found" }, 404);
    return json(server);
  }

  return json({ error: "not-found" }, 404);
};

async function readQueue(bucket: R2Bucket): Promise<{ queue: Queue; etag: string | null }> {
  const obj = await bucket.get(QUEUE_KEY);
  if (!obj) return { queue: emptyQueue(), etag: null };
  return { queue: normalizeQueue(safeParse(await obj.text())), etag: obj.etag };
}

async function readPlex(bucket: R2Bucket): Promise<unknown> {
  const obj = await bucket.get(PLEX_KEY);
  if (!obj) return null;
  const plex = safeParse(await obj.text());
  return plex && typeof plex === "object" ? plex : null;
}

async function readPlay(bucket: R2Bucket) {
  const obj = await bucket.get(PLAY_KEY);
  return obj ? normalizePlexPlay(safeParse(await obj.text())) : [];
}

async function readPlaylist(bucket: R2Bucket): Promise<Playlist | null> {
  const obj = await bucket.get(PLAYLIST_KEY);
  if (!obj) return null;
  return normalizePlaylist(safeParse(await obj.text()));
}

// Read, change, write back only if nobody wrote in between (another tab saving a play position,
// say); on a clash, start over from the fresh copy. `change` returns null when there is nothing to
// write (the caller then reports why).
async function mutate(bucket: R2Bucket, change: (queue: Queue) => Queue | null): Promise<Queue | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { queue, etag } = await readQueue(bucket);
    const next = change(queue);
    if (!next) return null;
    const body = JSON.stringify(next);
    const opts = { httpMetadata: { contentType: "application/json" } };
    let written: R2Object | null;
    if (etag) {
      written = await bucket.put(QUEUE_KEY, body, { ...opts, onlyIf: { etagMatches: etag } });
    } else {
      if (await bucket.head(QUEUE_KEY)) continue;
      written = await bucket.put(QUEUE_KEY, body, opts);
    }
    if (written) return next;
  }
  return null;
}

// Title and channel from YouTube's oEmbed endpoint (no API key). 404/400 means the video does not
// exist or is private; 401/403 means it exists but its owner blocks embedding, so the page links
// out to YouTube for that one. A network failure still adds it with a placeholder title.
async function lookUp(id: string): Promise<VideoInfo | null> {
  const watch = `https://www.youtube.com/watch?v=${id}`;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return videoInfoFromOEmbed(await res.json());
    if (res.status === 401 || res.status === 403) {
      return { title: "YouTube video", channel: "", channelUrl: "", embeddable: false };
    }
    if (res.status === 404 || res.status === 400) return null;
  } catch {
    // fall through to the placeholder
  }
  return { title: "YouTube video", channel: "", channelUrl: "", embeddable: true };
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  return safeParse(text);
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", ...extra },
  });
}
