// Shows the DVR adds by itself (no key, no sign-in): the Dan Le Batard Show's full streams, read
// from the channel's public Streams tab, on air or finished (scheduled ones wait until they start),
// and the full episodes of Zaslow Show 2.0 and every upload but Shorts and trailers from Pablo Torre Finds Out, uploads read from each show's
// own channel's public feed, plus every upload but Shorts from William Osman, William Osman 2,
// Safety Third, Football America, Epic History, UsefulCharts, Lucy Rohden, Max Fisher, Sam Ellis, Johnny Harris, The Stepback with Blake Griffin, College Football Happy Hour, Star Wars Explained, The Stupendous Wave, Michael MacKelvie, Technology Connections, Jomboy Media, jakkuh, Katie Nolan, LoadingReadyRun, LRRMTG, LGR, Secret Base, Good Work, Jack and Zo, Climate Town, We Got Ice, Michael Reeves, LRR Tabletop, PBS Terra, Morning Brew, Dig., Eddy Burback, NakeyJakey, Ahoy, The Present Past, History Abridged, Wendover Productions, Be Smart, sn0ren, Speeed, Christophe and Lume, DamiLee's uploads newer than the DamiLee show in shows.ts, new full episodes of the UK Taskmaster, and Saturday Night Live's full Weekend Updates. Shows from December 14, 2026 on join the queue, and so does each channel's latest video however old (not DamiLee's or Taskmaster's: their shows have it). New videos only (the queue's
// `imported` ids), so one you remove stays removed.
//
// Helpers only (no onRequest*), so Pages doesn't turn it into a route.

import { isVideoId, type Playlist, type PlaylistItem } from "./dvr.ts";

const CHANNEL_URL = "https://www.youtube.com/@LeBatardShow";
const CHANNEL = "Dan Le Batard Show";
const FULL_SHOW = /dan le batard show|\bDLS\b/i;
const SINCE = Date.UTC(2026, 11, 14); // earlier shows aren't wanted
// Shows read from their channel's feed. `episode` picks the full episodes out of the uploads by title;
// Shorts are never taken. `notBefore` ("HH:MM", Eastern) keeps an episode out until then on the day
// it's uploaded. `after` (an upload time) takes only uploads newer than that, for a channel whose
// earlier videos are already a show in shows.ts. `manyShorts` reads YouTube's feed without Shorts: a
// feed lists only the last 15 uploads, so a channel posting many Shorts a day would push its videos out.
type FeedShow = { channel: string; channelUrl: string; channelId: string; episode: RegExp; notBefore?: string; after?: string; manyShorts?: boolean };
export const ZASLOW: FeedShow = {
  channel: "Zaslow Show 2.0",
  channelUrl: "https://www.youtube.com/@zaslowshow",
  channelId: "UCxzOYmDGN8vxrdxFQqIBVRA",
  // A whole episode, or half of a split one: "12/9 FULL SHOW - ...", "12/7 PART TWO - ...". The date
  // is sometimes typed with a dash: "12-28 FULL SHOW - ...".
  episode: /^\d{1,2}[/-]\d{1,2}\s+(?:FULL SHOW|PART (?:ONE|TWO|THREE))\b/i,
  notBefore: "17:30",
};
export const PABLO: FeedShow = {
  channel: "Pablo Torre Finds Out",
  channelUrl: "https://www.youtube.com/@PabloTorreFindsOut",
  channelId: "UCx3FZj77zMjFP4K_ig6dvnA",
  // Every upload but Shorts and trailers: bonus episodes (a Michigan football one) lack the "| PTFO" tag.
  episode: /^(?!.*\btrailer\b)/i,
};
export const TASKMASTER: FeedShow = {
  channel: "Taskmaster",
  channelUrl: "https://www.youtube.com/@Taskmaster",
  channelId: "UCT5C7yaO3RVuOgwP8JVAujQ",
  // The original UK show's whole episodes: "Taskmaster Season 22, Episode 10 - ...", and its New Year
  // Treat and Champion of Champions specials. The channel also posts Taskmaster NZ, Australia and
  // Junior Taskmaster (named before the season), podcasts, outtakes and single tasks.
  episode: /^(?!.*\b(?:podcast|trailer|teaser|preview|outtakes?)\b)(?:taskmaster\s+)?(?:(?:season|series)\s+\d+,?\s+episode\s+\d+\b|(?:taskmaster['’]s\s+)?(?:new year['’]?s? treat|champion of champions)\b.*\bfull episode\b)/i,
  after: "2026-11-05T22:00:10Z", // Season 22, Episode 10, the last one in the taskmaster show
  manyShorts: true,
};
export const SNL: FeedShow = {
  channel: "Saturday Night Live",
  channelUrl: "https://www.youtube.com/@SaturdayNightLive",
  channelId: "UCqFzWxSCi39LnW1JKFR3efg",
  // The whole Weekend Update is "Weekend Update ft. Kenan Thompson - SNL", posted the Monday after the
  // show. "Weekend Update: ..." is one piece of it. The feed's 15 uploads reach back about a week.
  episode: /^weekend update\s+(?:ft|feat|featuring)\b/i,
  manyShorts: true,
};
// These post nothing but full videos (and Shorts).
const everyVideo = (channel: string, handle: string, channelId: string): FeedShow =>
  ({ channel, channelUrl: `https://www.youtube.com/@${handle}`, channelId, episode: /./ });
export const FEED_SHOWS: FeedShow[] = [
  ZASLOW,
  PABLO,
  TASKMASTER,
  SNL,
  everyVideo("William Osman", "williamosman", "UCfMJ2MchTSW2kWaT0kK94Yw"),
  everyVideo("William Osman 2", "williamosman2", "UCbguawtJlHjxXzdAskubQVg"),
  everyVideo("Safety Third", "SafetyThird", "UC7QE72cxiBkiwnvGoFfqYOg"),
  everyVideo("Football America!", "FootballAmericaShow", "UCYF4LxzX4nkbTe1Shx0C_0g"),
  everyVideo("Epic History", "EpichistoryTv", "UCvPXiKxH-eH9xq-80vpgmKQ"),
  everyVideo("UsefulCharts", "UsefulCharts", "UC7o-UFkoAPCoKxpKOfrs4zQ"),
  everyVideo("Lucy Rohden", "cfblucy", "UCjD3HWwOuDHmn6PlkTdBM6g"),
  everyVideo("Max Fisher", "MaxFisher", "UCqPTW4CeoAgq111DA__mP9g"),
  everyVideo("Sam Ellis", "SamEllis", "UC7KbIaEOuY7H2j-cvhJ3mYA"),
  everyVideo("Johnny Harris", "johnnyharris", "UCmGSJVG3mCRXVOP4yZrU1Dw"),
  everyVideo("The Stepback with Blake Griffin", "stepbackwithblakegriffin", "UCAjJRR7HCCzjZNHUuOFSWQA"),
  everyVideo("College Football Happy Hour", "CFBHappyHour", "UCkSjoxrftpsD-dC3NbLYUrw"),
  { ...everyVideo("Star Wars Explained", "StarWarsExplained", "UCIKlsX1qfGqKPt4KAW-JOZg"), manyShorts: true },
  { ...everyVideo("The Stupendous Wave", "TheStupendousWave", "UCdIt7cmllmxBK1-rQdu87Gg"), manyShorts: true },
  everyVideo("Michael MacKelvie", "MichaelMacKelvie", "UCkv6xZ98rkJjHZLtYlAqJmg"),
  everyVideo("Technology Connections", "TechnologyConnections", "UCy0tKL1T7wFoYcxCe0xjN6Q"),
  { ...everyVideo("Jomboy Media", "JomboyMedia", "UCl9E4Zxa8CVr2LBLD0_TaNg"), manyShorts: true },
  { ...everyVideo("jakkuh", "jakkuh_t", "UCJa14zeVf8p6clixTOIOVyQ"), manyShorts: true },
  everyVideo("Katie Nolan", "KatieNolan", "UCsz2u4jRqnI0caP6hlCkX0g"),
  everyVideo("LoadingReadyRun", "loadingreadyrun", "UCwjN2uVdL9A0i3gaIHKFzuA"),
  { ...everyVideo("LRRMTG", "LRRMTG", "UCicNMfc3PGR1H2yPOxFJrLA"), manyShorts: true },
  everyVideo("LGR", "LGR", "UCLx053rWZxCiYWsBETgdKrQ"),
  { ...everyVideo("Secret Base", "SecretBaseSBN", "UCDRmGMSgrtZkOsh_NQl4_xw"), manyShorts: true },
  { ...everyVideo("Good Work", "GoodWorkMB", "UC_-hYjoNe4PJNFa9iZ4lraA"), manyShorts: true },
  { ...everyVideo("Jack and Zo", "Jackandzoarehere", "UC1CvuXQPbzj6ZBYGut-ht3g"), manyShorts: true },
  { ...everyVideo("Climate Town", "ClimateTown", "UCuVLG9pThvBABcYCm7pkNkA"), manyShorts: true },
  { ...everyVideo("We Got Ice", "wegotice", "UC3xKDcL6cDmjVGJFKfi8T3w"), manyShorts: true },
  { ...everyVideo("Michael Reeves", "MichaelReeves", "UCtHaxi4GTYDpJgMSGy7AeSw"), manyShorts: true },
  everyVideo("LRR Tabletop", "LRRTT", "UCdWlJzQqscth452iqXjRj3g"),
  { ...everyVideo("PBS Terra", "pbsterra", "UCpxYSWgxVt3Pyn1ovXsGQ0g"), manyShorts: true },
  { ...everyVideo("Morning Brew", "morning-brew", "UCqit4NtRDfdEHKX_zgmAwrg"), manyShorts: true },
  everyVideo("Dig.", "dig.archaeology", "UCIcW12i3fdyCN32NjD3dAuA"),
  everyVideo("Eddy Burback", "eddyburback", "UCuo9VyowIT-ljA5G2ZuC6Yw"),
  everyVideo("NakeyJakey", "NakeyJakey", "UCSdma21fnJzgmPodhC9SJ3g"),
  everyVideo("Ahoy", "XboxAhoy", "UCE1jXbVAGJQEORz9nZqb5bQ"),
  everyVideo("The Present Past", "ThePresentPast_", "UC5Axef4J11DIu17y2RKVqNQ"),
  { ...everyVideo("History Abridged", "JackRackam", "UCaQzyr4MWn1b9W4TdpxxeKw"), manyShorts: true },
  everyVideo("Wendover Productions", "Wendoverproductions", "UC9RM-iSvTu1uPJb8X5yp3EQ"),
  { ...everyVideo("Be Smart", "besmart", "UCH4BNI0-FOK2dMXoFtViWHw"), manyShorts: true },
  { ...everyVideo("sn0ren", "sn0ren", "UC3AZigNkQD-7GQugXoH3xzA"), manyShorts: true },
  everyVideo("Speeed", "SpeeedCo", "UC_mmaVYaFmlfdxuKb6U69Yw"),
  { ...everyVideo("Christophe", "christophe", "UCqykZoZjaOPb6i_Y5gk0kLQ"), manyShorts: true },
  { ...everyVideo("Lume", "lume-channel", "UCRMHn-rak9qpukKv4-r8G5w"), manyShorts: true },
  // Videos up to this upload time, the last one's in the dami-lee show, are watched there.
  { ...everyVideo("DamiLee", "DamiLeeArch", "UCJ_2hNMxOzNjviJBiLWHMqg"), after: "2026-12-17T15:30:32Z" },
];
// "UULF" and the channel's id (without its "UC") is the channel's own list of full videos only.
export const feedUrl = (show: FeedShow): string =>
  `https://www.youtube.com/feeds/videos.xml?${show.manyShorts ? `playlist_id=UULF${show.channelId.slice(2)}` : `channel_id=${show.channelId}`}`;
const XML_ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
export const LIVE_CHECK_MS = 5 * 60 * 1000;
// Channels asked in one page load. Cloudflare's free plan lets a load make 50 requests, and a failed
// channel is asked twice, so this stays well under half. The page loads again at once while `more`
// says channels are still waiting, so a longer list only means more loads, each as small as this.
export const PER_CHECK = 16;

// `checkedAt` is when YouTube was last asked anything, `seen` when each source was (by its key).
// `more` (never saved) is set only by a load that asked YouTube: true if other sources are due too.
export type LiveSnapshot = { checkedAt: string; items: PlaylistItem[]; seen?: Record<string, string>; more?: boolean };
type Source = { key: string; channel: string; url: string; parse: (body: string, now: Date) => PlaylistItem[] };
const SOURCES: Source[] = [
  { key: "streams", channel: CHANNEL, url: `${CHANNEL_URL}/streams`, parse: parseStreams },
  ...FEED_SHOWS.map((show) => ({ key: show.channelId, channel: show.channel, url: feedUrl(show), parse: (xml: string, now: Date) => parseFeed(xml, show, now) })),
];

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

// Eastern wall-clock time as "YYYY-MM-DD HH:MM", so two of them compare as text.
const eastern = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" });

// A show's feed, newest first. The upload time dates each one (these titles carry no year). Every
// upload since the first day is taken, plus the show's latest episode whenever it was posted, so a
// channel added later starts with one video in the queue instead of an empty slot.
export function parseFeed(xml: string, show: FeedShow, now = new Date()): PlaylistItem[] {
  const found: { item: PlaylistItem; published: number }[] = [];
  for (const entry of xml.split("<entry>").slice(1)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = entry.match(/<title>([^<]*)<\/title>/)?.[1]?.replace(/&(?:amp|lt|gt|quot|apos|#39);/g, (e) => XML_ENTITIES[e]).trim();
    const published = Date.parse(entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? "");
    // Shorts are clips, whatever they're titled.
    if (entry.includes("youtube.com/shorts/") || !isVideoId(id) || !title || !show.episode.test(title) || !(published > 0)) continue;
    if (show.after && published <= Date.parse(show.after)) continue;
    if (show.notBefore && eastern.format(now) < `${eastern.format(published).slice(0, 10)} ${show.notBefore}`) continue;
    found.push({ item: { id, title, channel: show.channel, channelUrl: show.channelUrl, embeddable: true, addedAt: "", duration: 0, published: new Date(published).toISOString() }, published });
  }
  const latest = Math.max(0, ...found.map((f) => f.published));
  // Since midnight on the first day, Eastern time.
  return found.filter((f) => f.published >= SINCE + 5 * 3600 * 1000 || f.published === latest).map((f) => f.item);
}

// The latest episode each feed show had out before December 14, 2026 (two of Pablo Torre's), not yet
// watched, so they join the queue too, then single older videos asked for by name. Like the rest, each goes in once: removed stays removed.
// Oldest first in each group.
export const CATCH_UP: PlaylistItem[] = ([
  ["William Osman", "yw67_k6oDQY", "i tried increasing my pain tolerance"],
  ["Zaslow Show 2.0", "cAyy9o9YkxE", "12/9 FULL SHOW - Alone at the Panthers | Jeremy Taché on the HEAT"],
  ["Safety Third", "gIu_j0QZbbI", "Nobody Will Explain This Fish's Name - Safety Third 187"],
  ["Pablo Torre Finds Out", "29XK6dJYqQ4", "Dissecting LIV Golf's Bankruptcy + Tiger & Phil's Future, with Alan Shipnuck | PTFO"],
  ["Pablo Torre Finds Out", "qAcfQc9IUyM", "How the Fight Game Went Corporate, with Luke Thomas | PTFO"],
  ["William Osman 2", "6Eg8BGssmXY", "1 year of rain in 2 days"],
  ["History Abridged", "_vywmrfbA0Y", "Literally the Entire History of the Roman Empire"],
  ["Epic History", "WZ4S-JblrLw", "Seven Years' War - Part 1"],
  ["The Present Past", "drpHRao_wLI", "History Books"],
  ["Epic History", "B53KgI3k9Gg", "World War 2: 1940 (Part 1)"],
] as const).map(([channel, id, title]) => ({
  id, title, channel, channelUrl: FEED_SHOWS.find((s) => s.channel === channel)!.channelUrl,
  embeddable: true, addedAt: "", duration: 0,
}));

// The snapshot in the shape importPlaylist takes in, oldest first so the newest lands on top.
export function livePlaylist(snapshot: LiveSnapshot): Playlist {
  return { syncedAt: snapshot.checkedAt, title: CHANNEL, items: [...CATCH_UP, ...snapshot.items.slice().reverse()] };
}

// Asks YouTube about the sources last asked 5 minutes ago or more, longest ago first (a new one has
// never been asked), up to PER_CHECK of them. One that can't be read keeps its last answer.
export async function readLive(bucket: R2Bucket, now: Date): Promise<LiveSnapshot> {
  const obj = await bucket.get("youtube-live.json");
  let last: LiveSnapshot = { checkedAt: "", items: [] };
  try {
    const saved = obj ? (JSON.parse(await obj.text()) as LiveSnapshot) : null;
    if (saved && Array.isArray(saved.items)) last = saved;
  } catch {
    // unreadable: check again
  }
  const askedAt = (s: Source) => Date.parse(last.seen?.[s.key] ?? "") || 0;
  const due = SOURCES.filter((s) => now.getTime() - askedAt(s) >= LIVE_CHECK_MS).sort((a, b) => askedAt(a) - askedAt(b));
  if (!due.length) return last;
  const batch = due.slice(0, PER_CHECK);
  const found = new Map(await Promise.all(batch.map(async (s) => [s.key, await check(s.url, (body) => s.parse(body, now))] as const)));
  const items = SOURCES.flatMap((s) => found.get(s.key) ?? last.items.filter((i) => i.channel === s.channel));
  const seen = Object.fromEntries(SOURCES.flatMap((s) => {
    const at = found.has(s.key) ? now.toISOString() : last.seen?.[s.key];
    return at ? [[s.key, at]] : [];
  }));
  const next: LiveSnapshot = { checkedAt: now.toISOString(), items, seen };
  await bucket.put("youtube-live.json", JSON.stringify(next), { httpMetadata: { contentType: "application/json" } });
  return { ...next, more: due.length > batch.length };
}

// The day in the line under a video's title: "Sep 11, 2025", "Premiered Dec 12, 2026", "Streamed live on
// Dec 16, 2026", or while on air "Started streaming 2 hours ago". A bare day counts as noon Eastern.
export function parseDateText(text: unknown, now: Date): string {
  if (typeof text !== "string") return "";
  const day = text.match(/\b([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\b/);
  if (day) {
    const t = Date.parse(`${day[1]} ${day[2]}, ${day[3]} 17:00:00 GMT`);
    return t > 0 ? new Date(Math.min(t, now.getTime())).toISOString() : "";
  }
  const ago = text.match(/\b(\d+) (second|minute|hour|day)s? ago\b/);
  const unit = { second: 1, minute: 60, hour: 3600, day: 86400 }[ago?.[2] ?? ""];
  return ago && unit ? new Date(now.getTime() - Number(ago[1]) * unit * 1000).toISOString() : "";
}

// When YouTube released a video, for one no feed dated (a pasted link, a live show), or "" if that
// can't be read (tried again on a later load). Asks for the date line only, a few hundred bytes.
// (The `player` endpoint has the exact time, but doesn't give it to Cloudflare's servers.)
export async function releaseDate(id: string, now: Date): Promise<string> {
  try {
    const res = await fetch("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-FieldMask": "contents.twoColumnWatchNextResults.results.results.contents.videoPrimaryInfoRenderer.dateText",
      },
      body: JSON.stringify({ videoId: id, context: { client: { clientName: "WEB", clientVersion: "2.20261201.00.00", hl: "en", gl: "US" } } }),
      signal: AbortSignal.timeout(4000),
    });
    const text = await res.text();
    const line = text.match(/"dateText":\{"simpleText":"([^"]*)"/)?.[1];
    const date = res.ok ? parseDateText(line, now) : "";
    if (!date) console.warn(`dvr release date: none for ${id} (HTTP ${res.status}): ${text.slice(0, 200)}`);
    return date;
  } catch (e) {
    console.warn(`dvr release date failed: ${(e as Error).message}`);
    return "";
  }
}

// One source's shows, or null if it can't be read. With this many channels one request now and then
// fails, so a failed one is asked once more rather than leaving that channel out until the next check.
async function check(url: string, parse: (body: string) => PlaylistItem[]): Promise<PlaylistItem[] | null> {
  for (const timeout of [5000, 3000]) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.ok) return parse(await res.text());
      console.warn(`dvr show check: HTTP ${res.status} from ${url}`);
    } catch (e) {
      console.warn(`dvr show check failed: ${(e as Error).message}`);
    }
  }
  return null;
}
