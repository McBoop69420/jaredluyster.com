// Builds the DVR's show catalog (functions/dvr/_lib/shows.ts) from public YouTube playlists and
// Dropout's public season pages: the
// episode list a show card in dvr.jaredluyster.com walks through one at a time. Reads YouTube's
// public playlist pages and Dropout's (no key, no sign-in); writes nothing anywhere but that one file.
//
// Run: node scripts/dvr-show-catalog.mjs            (every show)
//      node scripts/dvr-show-catalog.mjs gladlands  (only the named ones; the rest stay as they are)
// Then check the diff (a new series shows up as new lines), run the DVR tests, commit and push.
// Progress is saved by video id, so a regenerated list never moves anyone's place.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Each show: its playlists, read in order; a video already seen in an earlier playlist is skipped.
// The first playlist sets the order; later ones only add what it lacks (newer series), so put the
// complete "all episodes" playlist first and the per-series ones after it.
// `loop` makes the show start over from its first episode after the last, instead of waiting for
// new ones.
// `reverse` flips a playlist that lists its newest video first (a series still being posted).
// `from` starts the show at that video id, leaving out everything before it (after any `reverse`).
// `to` ends the show at that video id, so later uploads stay out of it.
// `numbered` labels the episodes #1, #2... in order, for a channel whose titles carry no number.
// `extras` are episodes in no playlist this script can read in full (a playlist page lists only
// its first 100 videos) or that the show's playlist puts out of order, each placed after the
// episode labelled `after` (or before the one labelled `before`). An extra can give its own `label`
// and `name` when its title doesn't read like the show's others. `labels` fixes episodes whose
// YouTube title doesn't say enough.
// `dropout` is a season on Dropout instead of playlists: the part of its page's address after
// watch.dropout.tv/. Its episodes open there, as Dropout lets no other site play them.
const SHOWS = [
  {
    key: "taskmaster",
    title: "Taskmaster",
    channel: "Taskmaster",
    channelUrl: "https://www.youtube.com/@Taskmaster",
    loop: true,
    playlists: [
      "PLRWvNQVqAeWIH8s4IZfWLylrMoIO379df", // Taskmaster - Full Episodes
      ...[
        "PLRWvNQVqAeWLgSYhY37RzGKSJV-NXp5wt", // Season 12
        "PLRWvNQVqAeWKI_aaJJTlJPYV2tgeEJ0VL", // Season 13
        "PLRWvNQVqAeWKOS500GkZc66Fx2bm0Jdtz", // Season 14
        "PLRWvNQVqAeWK0lxht_Hrgh_bqcyzJOu73", // Season 15
        "PLRWvNQVqAeWIMRiSQjbKp8_v0wHOiWALn", // Season 16
        "PLRWvNQVqAeWKVc1UOyI-UzgT5u88ohWMr", // Season 17
        "PLRWvNQVqAeWKov-zTwmgQ1J7AFNKlJOrK", // Season 18
        "PLRWvNQVqAeWIkom7BxCSd6Cag1IzfyZSQ", // Season 19
        "PLRWvNQVqAeWIw0I16OiwaYadP76yrM1H2", // Season 20
        "PLRWvNQVqAeWIafhw3XHnmz_EHOp32qoZW", // Season 21
        "PLFVQxZZUqPnA", // Season 22
      ],
    ],
    // Champion of Champions N pits the winners of the five series before it, so each goes right
    // after the last of those series: watching it there gives nothing away. Each New Year Treat
    // aired on New Year's Day, so it goes after the series that had just finished. Placed in this
    // order, so one can follow another listed above it.
    extras: [
      { id: "AyCmlsXodSo", after: "S15E10", duration: 2798, title: "Champion of Champions 3 - 'Spider in my pocket.' | Full Episode | Taskmaster" },
      { id: "9Rx_uGQ2PSQ", after: "S20E10", duration: 2787, title: "Champion of Champions 4 - 'Put that on my gravestone.' | Full Episode" },
      { id: "vqo4AwoKK0c", after: "Champion of Champions 2", duration: 2674, title: "Taskmaster's New Year Treat 2021 | Full Episode | Taskmaster" },
      { id: "f26ROu92wzU", after: "S12E10", duration: 2766, title: "Taskmaster's New Year Treat 2022 | Full Episode | Taskmaster" },
      { id: "mAXW8kGvUZ4", after: "S14E10", duration: 2744, title: "Taskmaster's New Year Treat 2023 | Full Episode | Taskmaster" },
      { id: "9REf3-Z_RYE", after: "S16E10", duration: 2791, title: "Taskmaster's New Year Treat 2024 | Full Episode | Taskmaster" },
      { id: "Gulpqqa61dw", after: "S18E10", duration: 2756, title: "Taskmaster's New Year Treat 2025 | Full Episode | Taskmaster" },
      { id: "l_8bpOp5Py8", after: "Champion of Champions 4", duration: 2779, title: "Taskmaster's New Year Treat 2026 - Episode 1 | Full Episode" },
      { id: "3dibidP-aU8", after: "New Year Treat 2026, Ep 1", duration: 2745, title: "Taskmaster's New Year Treat 2026 - Episode 2 | Full Episode" },
    ],
    labels: { EylSOBOuqNY: "Champion of Champions 1, Ep 2" },
    // Only full episodes: the playlists also hold the odd trailer or clip.
    keep: (title) => /full episode|^(taskmaster )?(series|season) \d+,? episode \d+|champion of champions|new year/i.test(title),
  },
  {
    key: "road-quest",
    title: "Road Quest",
    channel: "LoadingReadyRun",
    channelUrl: "https://www.youtube.com/@loadingreadyrun",
    playlists: ["PLV_qemO0oath2Wpt7-8jQMT2yChOf9mjs"], // Road Quest
    loop: true,
    // The twelve episodes, with the pilot (last in the playlist) first. The playlist also holds a
    // Q&A, backer shoutouts and ten days of dashcam footage, which are left out.
    keep: (title) => /\|\|\s*road quest ep\s*\d+\s*$/i.test(title),
    extras: [
      { id: "ZxTnogTT99k", before: "Ep 1", duration: 1819, label: "Pilot", name: "Announcement", title: "ROAD QUEST — Announcement/Pilot" },
    ],
    describe: describeEp,
  },
  {
    key: "100-objects",
    title: "A History of the United States in 100 Objects",
    channel: "99% Invisible",
    channelUrl: "https://www.youtube.com/@99pi",
    playlists: ["PLgM0gYv7Sm1M6IwGaKNETyQLC7IO644py"], // 100 Objects, newest first
    reverse: true,
    // The numbered objects only: the playlist also holds the series trailer.
    keep: (title) => /^100 objects #\d+:/i.test(title),
    describe: describeObject,
  },
  {
    key: "dami-lee",
    title: "DamiLee",
    channel: "DamiLee",
    channelUrl: "https://www.youtube.com/@DamiLeeArch",
    // The channel's own list of every upload but Shorts and live streams, newest first ("UULF" and
    // the channel's id). The page lists the newest 100, so once `from` is older than that the script
    // stops with an error rather than dropping the first ones.
    playlists: ["UULFJ_2hNMxOzNjviJBiLWHMqg"],
    reverse: true,
    from: "2RWH0_-JVTc", // What Happens when Humans are gone? (Sketching Session)
    to: "oOXKLUpOsoM", // The Hut Behind the Deadly Race to the South Pole; newer ones go to the queue (live.ts)
    numbered: true,
    keep: () => true,
    describe: (raw) => ({ label: "", name: raw.replace(/\s+/g, " ").trim() }),
  },
  {
    key: "gladlands",
    title: "Gladlands",
    channel: "Dropout",
    channelUrl: "https://watch.dropout.tv/dimension-20-the-complete-series/season:28",
    dropout: "dimension-20-the-complete-series/season:28", // Dimension 20, season 28
  },
];

const OUT = fileURLToPath(new URL("../functions/dvr/_lib/shows.ts", import.meta.url));
const UA = { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9" };

// "Getting Off the Island || Road Quest Ep1" -> { label: "Ep 1", name: "Getting Off the Island" }
// (LoadingReadyRun's titles: the episode's name, then the show and its number.)
export function describeEp(raw) {
  const m = raw.replace(/\s+/g, " ").trim().match(/^(.*?)\s*\|\|.*?\bep(?:isode)?\s*(\d+)\s*$/i);
  return m ? { label: `Ep ${+m[2]}`, name: m[1] } : { label: "", name: "" };
}

// "100 Objects #18: Hair Relaxer" -> { label: "#18", name: "Hair Relaxer" }
export function describeObject(raw) {
  const m = raw.replace(/\s+/g, " ").trim().match(/^100 objects\s*#(\d+):\s*(.*)$/i);
  return m ? { label: `#${+m[1]}`, name: m[2].replace(/^["“]+|["”]+$/g, "") } : { label: "", name: "" };
}

// "Season 6, Episode 5 - 'H.' | Full Episode | Taskmaster" -> { label: "S6E5", name: "H." }
// Each show reads its titles with this unless it names its own `describe`.
export function describe(raw) {
  const title = raw.replace(/\s+/g, " ").trim();
  const se = title.match(/(?:series|season)\s*(\d+),?\s*episode\s*(\d+)/i);
  const coc = !se && title.match(/champion of champions\s*(\d+)?(?:\s*-\s*episode\s*(\d+))?/i);
  const nyt = !se && !coc && title.match(/new year'?s? treat\s*(\d{4})?(?:\s*-\s*episode\s*(\d+))?/i);
  const special = coc || nyt;
  const label = se ? `S${+se[1]}E${+se[2]}`
    : special ? `${coc ? "Champion of Champions" : "New Year Treat"}${special[1] ? " " + special[1] : ""}${special[2] ? ", Ep " + special[2] : ""}`
    : "";
  // The episode's own name: the first part after the label, between the | separators, that isn't
  // "Full Episode" or the show's name, with its quotes taken off.
  const found = se || special;
  const rest = found ? title.slice(found.index + found[0].length) : title;
  const name = rest.split("|")
    .map((part) => part.trim().replace(/^[-–:]\s*/, "").replace(/^['"‘’“”]+|['"‘’“”]+$/g, "").trim())
    .find((part) => part && !/^(full episodes?|taskmaster)$/i.test(part)) ?? "";
  return { label, name };
}

// The videos on a playlist's public page: the first 100, which is why the long "all episodes"
// playlist is backed by the per-series ones.
async function readPlaylist(id) {
  const html = await (await fetch(`https://www.youtube.com/playlist?list=${id}`, { headers: UA })).text();
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!m) throw new Error(`playlist ${id}: no page data`);
  const videos = [];
  collect(JSON.parse(m[1]), videos);
  return videos;
}

// Pulls the videos out of a playlist page (old and new layouts).
function collect(data, out) {
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    if (o.playlistVideoRenderer) {
      const v = o.playlistVideoRenderer;
      const t = v.title?.simpleText ?? (v.title?.runs ?? []).map((r) => r.text).join("");
      if (v.videoId && v.isPlayable !== false) out.push({ id: v.videoId, title: t, duration: +v.lengthSeconds || 0 });
      return;
    }
    if (o.lockupViewModel) {
      const l = o.lockupViewModel;
      if (l.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" && l.contentId) {
        const t = l.metadata?.lockupMetadataViewModel?.title?.content ?? "";
        const d = JSON.stringify(l.contentImage ?? {}).match(/"text":"(\d+(?::\d\d){1,2})"/)?.[1];
        out.push({ id: l.contentId, title: t, duration: d ? d.split(":").reduce((a, n) => a * 60 + +n, 0) : 0 });
      }
      return;
    }
    Object.values(o).forEach(walk);
  })(data);
}

// The episodes on a Dropout season page. Only numbered ones: a season can also list a trailer.
export function parseDropout(html) {
  const text = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const episodes = [];
  for (const chunk of html.split(/<li\s+class="js-collection-item/).slice(1)) {
    const id = chunk.match(/data-item-id="(\d+)"/)?.[1];
    const url = chunk.match(/href="(https:\/\/watch\.dropout\.tv\/[^"]+\/videos\/[^"]+)"/)?.[1];
    const number = chunk.match(/media-episode'>\s*Episode (\d+)/)?.[1];
    const title = chunk.match(/<strong title="([^"]*)"/)?.[1];
    const image = chunk.match(/src="(https:\/\/vhx\.imgix\.net\/[^"?]+)/)?.[1];
    const length = chunk.match(/class="duration-container[^>]*>\s*([\d:]+)/)?.[1] ?? "";
    if (!id || !url || !number || !title) continue;
    episodes.push({
      id: `dropout-${id}`, label: `Ep ${+number}`, title: text(title),
      duration: length.split(":").reduce((a, n) => a * 60 + +n, 0),
      url: text(url), ...(image ? { image: `${image}?auto=format%2Ccompress&fit=crop&h=360&q=70&w=640` } : {}),
    });
  }
  // The page says how many there are; a longer season than one page holds must not be cut short.
  const total = +(html.match(/(\d+) Episodes?\b/)?.[1] ?? 0);
  if (!episodes.length || episodes.length < total) throw new Error(`Dropout page: read ${episodes.length} of ${total} episodes`);
  return episodes;
}

async function buildDropout(show) {
  const res = await fetch(`https://watch.dropout.tv/${show.dropout}`, { headers: UA });
  if (!res.ok) throw new Error(`${show.key}: Dropout answered HTTP ${res.status}`);
  const episodes = parseDropout(await res.text());
  return { key: show.key, title: show.title, channel: show.channel, channelUrl: show.channelUrl, episodes };
}

// The catalog as last written, by show key, for a run that rebuilds only some shows.
function written() {
  const file = readFileSync(OUT, "utf8");
  const start = "export const SHOWS: Show[] = ";
  return new Map(JSON.parse(file.slice(file.indexOf(start) + start.length).replace(/;\s*$/, "")).map((s) => [s.key, s]));
}

async function build(show) {
  if (show.dropout) return buildDropout(show);
  const seen = new Set();
  const episodes = [];
  for (const id of show.playlists) {
    const videos = await readPlaylist(id);
    if (show.reverse) videos.reverse();
    if (show.from) {
      const at = videos.findIndex((v) => v.id === show.from);
      if (at < 0) throw new Error(`${show.key}: playlist ${id} doesn't list its first video, ${show.from}`);
      videos.splice(0, at);
    }
    if (show.to) {
      const at = videos.findIndex((v) => v.id === show.to);
      if (at < 0) throw new Error(`${show.key}: playlist ${id} doesn't list its last video, ${show.to}`);
      videos.splice(at + 1);
    }
    let added = 0;
    for (const v of videos) {
      if (seen.has(v.id) || !show.keep(v.title)) continue;
      seen.add(v.id);
      const { label, name } = (show.describe ?? describe)(v.title);
      episodes.push({ id: v.id, label, title: name, duration: v.duration });
      added++;
    }
    console.log(`${show.key}: playlist ${id}: ${videos.length} videos, ${added} new episodes`);
  }
  for (const x of show.extras ?? []) {
    if (seen.has(x.id)) continue;
    const next = x.before ?? x.after;
    const at = episodes.findIndex((e) => e.label === next);
    if (at < 0) throw new Error(`${show.key}: no episode ${next} to put ${x.id} ${x.before ? "before" : "after"}`);
    const parsed = (show.describe ?? describe)(x.title);
    const label = x.label ?? parsed.label;
    const name = x.name ?? parsed.name;
    episodes.splice(x.before ? at : at + 1, 0, { id: x.id, label, title: name, duration: x.duration });
    seen.add(x.id);
  }
  if (show.numbered) episodes.forEach((e, n) => { e.label = `#${n + 1}`; });
  for (const e of episodes) if (show.labels?.[e.id]) e.label = show.labels[e.id];
  return { key: show.key, title: show.title, channel: show.channel, channelUrl: show.channelUrl, ...(show.loop ? { loop: true } : {}), episodes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const only = process.argv.slice(2);
  const unknown = only.filter((key) => !SHOWS.some((s) => s.key === key));
  if (unknown.length) throw new Error(`no show called ${unknown.join(", ")}`);
  const kept = only.length ? written() : new Map();
  const shows = [];
  for (const show of SHOWS) shows.push((!only.includes(show.key) && kept.get(show.key)) || await build(show));
  const body = [
    "// GENERATED by scripts/dvr-show-catalog.mjs from the shows' public YouTube playlists and Dropout pages. Edit that",
    "// script, not this file. Shows in the DVR walk these lists one episode at a time",
    "// (functions/dvr/_lib/dvr.ts syncShows). Public data only: video ids, links and episode titles.",
    "",
    'import type { Show } from "./dvr.ts";',
    "",
    "export const SHOWS: Show[] = " + JSON.stringify(shows, null, 2) + ";",
    "",
  ].join("\n");
  writeFileSync(OUT, body);
  for (const s of shows) console.log(`${s.key}: ${s.episodes.length} episodes -> ${OUT}`);
}
