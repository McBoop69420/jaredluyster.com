// Shows the DVR adds by itself (no key, no sign-in): the Dan Le Batard Show's full streams, read
// from the channel's public Streams tab, on air or finished (scheduled ones wait until they start),
// and Zaslow Show 2.0's full episodes, uploads read from its own channel's public feed. Shows from
// December 14, 2026 on join the queue. New videos only (the queue's `imported` ids), so one you
// remove stays removed.
//
// Helpers only (no onRequest*), so Pages doesn't turn it into a route.

import { isVideoId, type Playlist, type PlaylistItem } from "./dvr.ts";

const CHANNEL_URL = "https://www.youtube.com/@LeBatardShow";
const CHANNEL = "Dan Le Batard Show";
const FULL_SHOW = /dan le batard show|\bDLS\b/i;
const SINCE = Date.UTC(2026, 11, 14); // earlier shows aren't wanted
const ZASLOW_URL = "https://www.youtube.com/@zaslowshow";
const ZASLOW_FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=UCxzOYmDGN8vxrdxFQqIBVRA";
// A whole episode, or half of a split one: "12/9 FULL SHOW - ...", "12/7 PART TWO - ...".
const ZASLOW_EPISODE = /^\d{1,2}\/\d{1,2}\s+(?:FULL SHOW|PART (?:ONE|TWO|THREE))\b/i;
const XML_ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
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

// Zaslow Show 2.0's feed, newest first. Its titles carry no year, so the upload time dates them.
export function parseZaslowFeed(xml: string): PlaylistItem[] {
  const items: PlaylistItem[] = [];
  for (const entry of xml.split("<entry>").slice(1)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = entry.match(/<title>([^<]*)<\/title>/)?.[1]?.replace(/&(?:amp|lt|gt|quot|apos|#39);/g, (e) => XML_ENTITIES[e]).trim();
    const published = Date.parse(entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? "");
    // Midnight on the first day, Eastern time.
    if (!isVideoId(id) || !title || !ZASLOW_EPISODE.test(title) || !(published >= SINCE + 5 * 3600 * 1000)) continue;
    items.push({ id, title, channel: "Zaslow Show 2.0", channelUrl: ZASLOW_URL, embeddable: true, addedAt: "", duration: 0 });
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
  const found = await Promise.all([
    check(`${CHANNEL_URL}/streams`, parseStreams),
    check(ZASLOW_FEED, parseZaslowFeed),
  ]);
  const items = found.flat();
  const next = { checkedAt: now.toISOString(), items: items.length ? items : last.items };
  await bucket.put("youtube-live.json", JSON.stringify(next), { httpMetadata: { contentType: "application/json" } });
  return next;
}

// One source's shows, or none if it can't be read.
async function check(url: string, parse: (body: string) => PlaylistItem[]): Promise<PlaylistItem[]> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return parse(await res.text());
    console.warn(`dvr show check: HTTP ${res.status} from ${url}`);
  } catch (e) {
    console.warn(`dvr show check failed: ${(e as Error).message}`);
  }
  return [];
}
