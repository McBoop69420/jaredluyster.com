// Live shows the DVR adds by itself: the Dan Le Batard Show's full streams, read from the channel's
// public Streams tab (no key, no sign-in). Shows from December 14, 2026 on join the queue, on air
// or finished; scheduled ones wait until they start. New videos only (the queue's `imported` ids), so one
// you remove stays removed.
//
// Helpers only (no onRequest*), so Pages doesn't turn it into a route.

import { isVideoId, type Playlist, type PlaylistItem } from "./dvr.ts";

const CHANNEL_URL = "https://www.youtube.com/@LeBatardShow";
const CHANNEL = "Dan Le Batard Show";
const FULL_SHOW = /dan le batard show|\bDLS\b/i;
const SINCE = Date.UTC(2026, 11, 14); // earlier shows aren't wanted
export const LIVE_CHECK_MS = 5 * 60 * 1000;

// `checkedAt` is when YouTube was last asked, so page loads in between don't ask again.
export type LiveSnapshot = { checkedAt: string; items: PlaylistItem[] };

// The air date in a title ("... | 12/14/26 | ...") as UTC milliseconds, or null without one.
function airDate(title: string): number | null {
  const m = title.match(/\b(\d{1,2})\/(\d{1,2})\/(?:20)?(\d{2})\b/);
  return m ? Date.UTC(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2])) : null;
}

// The Streams tab, newest first. Picked apart as text: parsing the page's whole data block costs
// more CPU than a request here can count on.
export function parseStreams(html: string): PlaylistItem[] {
  const items: PlaylistItem[] = [];
  for (const chunk of html.split('"lockupViewModel":{').slice(1)) {
    const id = chunk.match(/"contentId":"([^"]+)"/)?.[1];
    const raw = chunk.match(/"lockupMetadataViewModel":\{"title":\{"content":("(?:[^"\\]|\\.)*")/)?.[1];
    // On air has a LIVE badge, finished has a length; a scheduled one has neither yet.
    const started = chunk.includes("THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE") || /"text":"\d+(?::\d\d){1,2}"/.test(chunk);
    if (!isVideoId(id) || !raw || !started) continue;
    const title = JSON.parse(raw) as string;
    // Every daily show is dated; a watchalong or other extra isn't.
    const aired = airDate(title);
    if (!FULL_SHOW.test(title) || aired === null || aired < SINCE) continue;
    items.push({ id, title, channel: CHANNEL, channelUrl: CHANNEL_URL, embeddable: true, addedAt: "", duration: 0 });
  }
  return items;
}

// The snapshot in the shape importPlaylist takes in, oldest first so the newest lands on top.
export function livePlaylist(snapshot: LiveSnapshot): Playlist {
  return { syncedAt: snapshot.checkedAt, title: CHANNEL, items: snapshot.items.slice().reverse() };
}

// Asks YouTube again when the last answer is old. A failed or unreadable answer keeps the last one.
export async function readLive(bucket: R2Bucket, now: Date): Promise<LiveSnapshot> {
  const obj = await bucket.get("youtube-live.json");
  let last: LiveSnapshot = { checkedAt: "", items: [] };
  try {
    const saved = obj ? (JSON.parse(await obj.text()) as LiveSnapshot) : null;
    if (saved && Array.isArray(saved.items)) last = saved;
  } catch {
    // unreadable: check again
  }
  if (now.getTime() - (Date.parse(last.checkedAt) || 0) < LIVE_CHECK_MS) return last;
  let items: PlaylistItem[] = [];
  try {
    const res = await fetch(`${CHANNEL_URL}/streams`, {
      headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) items = parseStreams(await res.text());
    if (!items.length) console.warn(`dvr live check: no streams read (HTTP ${res.status})`);
  } catch (e) {
    console.warn(`dvr live check failed: ${(e as Error).message}`);
  }
  const next = { checkedAt: now.toISOString(), items: items.length ? items : last.items };
  await bucket.put("youtube-live.json", JSON.stringify(next), { httpMetadata: { contentType: "application/json" } });
  return next;
}
