// Run: node --test dvr/tests/api.test.mjs
// Exercises functions/dvr/api/[[path]].ts and _lib/dvr.ts against an in-memory R2 fake, with
// YouTube's oEmbed endpoint stubbed. Access JWT verification itself is covered by
// redzone/tests/api.test.mjs (same module); here the routes are reached through the localhost dev
// bypass, and the production host is checked to refuse without a token. Never served: the
// middleware 404s /tests/.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { onRequest } from "../../functions/dvr/api/[[path]].ts";
import { addVideo, applyPatch, emptyQueue, followShow, importPlaylist, syncShows, unfollowShow, isThumbName, MAX_ITEMS, normalizePlaylist, normalizePlexPlay, normalizeQueue, parsePatch, parseYouTubeId, removeVideo } from "../../functions/dvr/_lib/dvr.ts";
import { SHOWS } from "../../functions/dvr/_lib/shows.ts";
import { CATCH_UP, parseDateText, parseStreams, parseFeed, feedUrl, readLive, PER_CHECK, LIVE_CHECK_MS, FEED_SHOWS, PABLO, TASKMASTER, SNL, ZASLOW } from "../../functions/dvr/_lib/live.ts";
import { describe, describeEp, parseDropout } from "../../scripts/dvr-show-catalog.mjs";

function fakeR2() {
  const store = new Map();
  let n = 0;
  const meta = (key, v) => ({ key, etag: v.etag, httpEtag: `"${v.etag}"` });
  return {
    store,
    async get(key) {
      const v = store.get(key);
      if (!v) return null;
      return { ...meta(key, v), body: v.text, text: async () => v.text };
    },
    async head(key) {
      const v = store.get(key);
      return v ? meta(key, v) : null;
    },
    async put(key, value, opts = {}) {
      const cur = store.get(key);
      if (opts.onlyIf?.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null;
      const v = { text: value, etag: `e${++n}` };
      store.set(key, v);
      return meta(key, v);
    },
  };
}

const DEV = "http://dvr.localhost:8797";
const PROD = "https://dvr.jaredluyster.com";

function call(env, path, { method = "GET", body, host = DEV } = {}) {
  const request = new Request(`${host}/dvr/api/${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return onRequest({ request, env, params: { path: path.split("/") } });
}

// A store where the one-time catch-up videos were already taken in, so tests see only their own.
function caughtUpR2() {
  const bucket = fakeR2();
  bucket.store.set("queue.json", { text: JSON.stringify({ version: 1, items: [], imported: CATCH_UP.map((c) => c.id) }), etag: "seed" });
  return bucket;
}

const env = (extra = {}, bucket = caughtUpR2()) => ({
  DVR: bucket,
  DVR_OWNER_EMAILS: "me@example.com",
  DVR_DEV_EMAIL: "me@example.com",
  ...extra,
});

// oEmbed stub: ids starting "gone" are 404, "nembd" are 401 (embedding blocked).
const realFetch = globalThis.fetch;
test.beforeEach(() => {
  globalThis.fetch = async (url) => {
    const id = new URL(new URL(String(url)).searchParams.get("url")).searchParams.get("v");
    if (id.startsWith("gone")) return new Response("Not Found", { status: 404 });
    if (id.startsWith("nembd")) return new Response("Unauthorized", { status: 401 });
    return Response.json({ title: `Video ${id}`, author_name: "A Channel", author_url: "https://www.youtube.com/@achannel" });
  };
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("parses every YouTube link shape, and nothing else", () => {
  const id = "dQw4w9WgXcQ";
  for (const link of [
    id,
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s&list=PL123`,
    `youtube.com/watch?v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `  https://youtu.be/${id}  `,
  ]) {
    assert.equal(parseYouTubeId(link), id, link);
  }
  for (const bad of [
    "",
    "hello",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/@channel",
    `https://evil.example/watch?v=${id}`,
    `https://youtube.com.evil.example/watch?v=${id}`,
    "https://youtu.be/short",
    null,
    42,
  ]) {
    assert.equal(parseYouTubeId(bad), null, String(bad));
  }
});

test("queue rules: re-adding moves to the top and un-watches; patches; caps", () => {
  const t0 = new Date("2026-12-01T00:00:00Z");
  const info = { title: "T", channel: "C", channelUrl: "https://www.youtube.com/@c", embeddable: true };
  let q = addVideo(emptyQueue(), "aaaaaaaaaaa", info, t0).queue;
  q = addVideo(q, "bbbbbbbbbbb", info, t0).queue;
  q = applyPatch(q, "aaaaaaaaaaa", { watched: true }, t0);
  assert.equal(q.items[1].watched, true);
  assert.equal(q.items[1].watchedAt, t0.toISOString());
  const again = addVideo(q, "aaaaaaaaaaa", info, new Date("2026-12-02T00:00:00Z"));
  assert.equal(again.existed, true);
  assert.equal(again.queue.items[0].id, "aaaaaaaaaaa");
  assert.equal(again.queue.items[0].watched, false);
  assert.equal(again.queue.items.length, 2);

  q = applyPatch(q, "bbbbbbbbbbb", parsePatch({ position: 95.6, duration: 600 }), t0);
  assert.equal(q.items[0].position, 96);
  assert.equal(q.items[0].duration, 600);
  q = applyPatch(q, "bbbbbbbbbbb", { watched: true }, t0);
  assert.equal(q.items[0].position, 0, "finishing resets the resume point");
  assert.equal(applyPatch(q, "zzzzzzzzzzz", { watched: true }, t0), null);

  assert.equal(parsePatch({ watched: "yes" }), null);
  assert.equal(parsePatch({ position: -1 }), null);
  assert.equal(parsePatch({}), null);
  assert.deepEqual(parsePatch({ watched: false, extra: 1 }), { watched: false });

  // Over the cap the oldest watched go first; unwatched survive.
  const items = [];
  for (let i = 0; i < MAX_ITEMS + 5; i++) {
    const id = `v${String(i).padStart(10, "0")}`;
    items.push({ id, title: "x", addedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), watched: i < 10, watchedAt: i < 10 ? new Date(Date.UTC(2026, 0, 2, 0, i)).toISOString() : "" });
  }
  const capped = normalizeQueue({ items });
  assert.equal(capped.items.length, MAX_ITEMS);
  assert.equal(capped.items.filter((i) => i.watched).length, 5);
  assert.equal(capped.items.filter((i) => !i.watched).length, MAX_ITEMS - 5);

  // Junk and duplicates are dropped; bad URLs are emptied.
  const clean = normalizeQueue({ items: [{ id: "bad" }, { id: "ccccccccccc", channelUrl: "javascript:alert(1)" }, { id: "ccccccccccc" }] });
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].channelUrl, "");
});

test("thumb names are only [<server>-]<ratingKey>-<version>.jpg", () => {
  assert.equal(isThumbName("123-1700000000.jpg"), true);
  assert.equal(isThumbName("123-1700000000-w.jpg"), true);
  assert.equal(isThumbName("../queue.json"), false);
  assert.equal(isThumbName("123.jpg"), false);
  assert.equal(isThumbName("a1b2c3d4-123-1700000000.jpg"), true);
  assert.equal(isThumbName("a1b2c3d4-123-1700000000-w.jpg"), true);
  assert.equal(isThumbName("A1B2C3D4-123-1700000000.jpg"), false);
  assert.equal(isThumbName("a1b2c3d-123-1700000000.jpg"), false);
  assert.equal(isThumbName("a1b2c3d4-../queue.json"), false);
});

test("add, list, mark watched, resume point, remove", async () => {
  const e = env();
  let res = await call(e, "state");
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.deepEqual(body.queue.items, []);
  assert.equal(body.plex, null);
  assert.equal(body.email, "me@example.com");

  res = await call(e, "queue", { method: "POST", body: { url: "https://youtu.be/dQw4w9WgXcQ" } });
  assert.equal(res.status, 201);
  body = await res.json();
  assert.equal(body.item.title, "Video dQw4w9WgXcQ");
  assert.equal(body.item.channel, "A Channel");

  res = await call(e, "queue", { method: "POST", body: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  assert.equal(res.status, 200, "a repeat is not a new entry");
  assert.equal((await res.json()).queue.items.length, 1);

  res = await call(e, "queue/dQw4w9WgXcQ", { method: "PATCH", body: { position: 120, duration: 212 } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).item.position, 120);

  res = await call(e, "queue/dQw4w9WgXcQ", { method: "PATCH", body: { watched: true } });
  body = await res.json();
  assert.equal(body.item.watched, true);
  assert.equal(body.item.position, 0);

  res = await call(e, "queue/dQw4w9WgXcQ", { method: "DELETE" });
  assert.equal(res.status, 200);
  res = await call(e, "queue/dQw4w9WgXcQ", { method: "DELETE" });
  assert.equal(res.status, 404);
});

test("bad links, missing videos, and embedding-blocked videos", async () => {
  const e = env();
  assert.equal((await call(e, "queue", { method: "POST", body: { url: "https://example.com" } })).status, 400);
  assert.equal((await call(e, "queue", { method: "POST", body: { url: "https://youtu.be/gone1234567" } })).status, 404);
  const res = await call(e, "queue", { method: "POST", body: { url: "https://youtu.be/nembd123456" } });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).item.embeddable, false);
  assert.equal((await call(e, "queue/nembd123456", { method: "PATCH", body: { watched: "no" } })).status, 400);
  assert.equal((await call(e, "queue/zzzzzzzzzzz", { method: "PATCH", body: { watched: true } })).status, 404);
});

test("Plex is switched off: no snapshot, nothing playable, no posters or play details", async () => {
  const bucket = fakeR2();
  const mm = "723907fad36c43199aa5f3944061be00aaaaaaaa";
  const uri = "https://203-0-113-9.723907fad36c43199aa5f3944061be00.plex.direct:32400";
  await bucket.put("plex.json", JSON.stringify({ version: 1, syncedAt: "2026-12-09T12:00:00Z", libraries: [] }));
  await bucket.put("plex-thumbs/42-1700000000.jpg", "JPEG");
  await bucket.put("plex-play.json", JSON.stringify({ servers: [{ machineId: mm, name: "Mighty Mouse", token: "share-Token_123", uris: [uri] }] }));
  const e = env({}, bucket);
  const state = await (await call(e, "state")).json();
  assert.equal(state.plex, null);
  assert.deepEqual(state.plexPlay, []);
  assert.ok(!JSON.stringify(state).includes("share-Token_123"), "no token in state");
  assert.equal((await call(e, "thumb/42-1700000000.jpg")).status, 404);
  assert.equal((await call(e, `play/${mm}`)).status, 404);

  // The parser stays for when Plex comes back.
  assert.deepEqual(normalizePlexPlay({ servers: [{ machineId: "d".repeat(40), token: "tok12345", uris: ["http://127.0.0.1:32400"] }] })[0].uris, ["http://127.0.0.1:32400"], "local dev address");
  assert.deepEqual(normalizePlexPlay(null), []);
});

test("playlist import: new videos in, newest first, removed ones stay out", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const pl = normalizePlaylist({
    syncedAt: "2026-12-10T11:00:00Z",
    title: "DVR",
    items: [
      { id: "aaaaaaaaaaa", title: "Older", channel: "C", channelUrl: "https://www.youtube.com/channel/x", addedAt: "2026-12-01T00:00:00Z", duration: 600 },
      { id: "bbbbbbbbbbb", title: "Newer", addedAt: "2026-12-05T00:00:00Z", embeddable: false },
      { id: "bbbbbbbbbbb", title: "dupe" },
      { id: "bad" },
      { id: "ccccccccccc", title: "Pasted already", addedAt: "2026-12-06T00:00:00Z", channelUrl: "javascript:x" },
    ],
  });
  assert.equal(pl.items.length, 3);
  assert.equal(pl.items[2].channelUrl, "");
  let q = addVideo(emptyQueue(), "ccccccccccc", { title: "Mine", channel: "", channelUrl: "", embeddable: true }, now).queue;
  q = applyPatch(q, "ccccccccccc", { watched: true }, now);
  const r = importPlaylist(q, pl, now);
  assert.equal(r.added, 2);
  assert.deepEqual(r.queue.items.map((i) => i.id), ["bbbbbbbbbbb", "aaaaaaaaaaa", "ccccccccccc"]);
  assert.equal(r.queue.items[0].embeddable, false);
  assert.equal(r.queue.items[1].duration, 600);
  assert.equal(r.queue.items[1].addedAt, "2026-12-01T00:00:00.000Z");
  assert.equal(r.queue.items[2].watched, true, "a video already queued is left as it was");
  assert.equal(importPlaylist(r.queue, pl, now), null, "nothing new the second time");
  // Removed here, still in the playlist: stays out. imported survives other changes and a reload.
  const removed = normalizeQueue(JSON.parse(JSON.stringify(removeVideo(r.queue, "aaaaaaaaaaa"))));
  assert.equal(removed.imported.length, 3);
  assert.equal(importPlaylist(removed, pl, now), null);
  assert.equal(normalizePlaylist(null), null);
});

test("state takes new playlist videos into the queue once", async () => {
  const bucket = caughtUpR2();
  await bucket.put("youtube-playlist.json", JSON.stringify({ syncedAt: "2026-12-10T11:00:00Z", title: "DVR", items: [{ id: "ddddddddddd", title: "From the playlist" }] }));
  const e = env({}, bucket);
  let body = await (await call(e, "state")).json();
  assert.deepEqual(body.queue.items.map((i) => i.id), ["ddddddddddd"]);
  assert.deepEqual(body.playlist, { title: "DVR", syncedAt: "2026-12-10T11:00:00.000Z", count: 1 });
  assert.equal((await call(e, "queue/ddddddddddd", { method: "DELETE" })).status, 200);
  body = await (await call(e, "state")).json();
  assert.equal(body.queue.items.length, 0, "a removed video doesn't come back");
  body = await (await call(env(), "state")).json();
  assert.equal(body.playlist, null);
});

test("fails closed: wrong host, no bucket, no owner list, no login", async () => {
  assert.equal((await call(env(), "state", { host: "https://jaredluyster-com.pages.dev" })).status, 404);
  assert.equal((await call(env(), "state", { host: "https://jaredluyster.com" })).status, 404);
  assert.equal((await call(env({ DVR: undefined }), "state")).status, 503);
  assert.equal((await call(env({ DVR_DEV_EMAIL: undefined }), "state")).status, 404, "no dev bypass without the dev email");
  assert.equal((await call(env({ DVR_OWNER_EMAILS: undefined }), "state", { host: PROD })).status, 503);
  assert.equal((await call(env(), "state", { host: PROD })).status, 401, "production needs an Access token");
});

test("unknown routes and methods", async () => {
  const e = env();
  assert.equal((await call(e, "nope")).status, 404);
  assert.equal((await call(e, "state", { method: "POST" })).status, 405);
  assert.equal((await call(e, "queue")).status, 405);
  assert.equal((await call(e, "queue/not-an-id", { method: "DELETE" })).status, 404);
});

// ---------- shows ----------

const SHOW = {
  key: "panel", title: "Panel Show", channel: "Panel", channelUrl: "https://www.youtube.com/@panel",
  episodes: [
    { id: "ep1aaaaaaaa", label: "S1E1", title: "First", duration: 2700 },
    { id: "ep2aaaaaaaa", label: "S1E2", title: "Second", duration: 2700 },
    { id: "ep3aaaaaaaa", label: "S1E3", title: "", duration: 2700 },
  ],
};

test("shows: one episode queued at a time, watched or skipped moves on, the end waits", () => {
  const t = new Date("2026-12-12T00:00:00Z");
  let q = followShow(emptyQueue(), [SHOW], "panel", "ep2aaaaaaaa", t);
  assert.deepEqual(q.shows, [{ key: "panel", current: "ep2aaaaaaaa", queued: true }]);
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].title, "Panel Show S1E2: Second");
  assert.equal(q.items[0].show, "panel");
  assert.equal(q.items[0].duration, 2700);
  assert.equal(syncShows(q, [SHOW], t), null, "nothing to do while the episode is unwatched");

  // Watching it queues the next, at the front.
  q = applyPatch(q, "ep2aaaaaaaa", { watched: true }, t);
  q = syncShows(q, [SHOW], t);
  assert.equal(q.shows[0].current, "ep3aaaaaaaa");
  assert.deepEqual(q.items.map((i) => [i.id, i.watched]), [["ep3aaaaaaaa", false], ["ep2aaaaaaaa", true]]);
  assert.equal(q.items[0].title, "Panel Show S1E3", "no episode name, no colon");

  // The last one watched: caught up, until the catalog grows.
  q = applyPatch(q, "ep3aaaaaaaa", { watched: true }, t);
  assert.equal(syncShows(q, [SHOW], t), null);
  const grown = { ...SHOW, episodes: [...SHOW.episodes, { id: "ep4aaaaaaaa", label: "S2E1", title: "New", duration: 0 }] };
  q = syncShows(q, [grown], t);
  assert.equal(q.shows[0].current, "ep4aaaaaaaa");
  assert.equal(q.items[0].id, "ep4aaaaaaaa");

  // A looping show starts over from its first episode instead of waiting.
  const looping = { ...SHOW, loop: true };
  q = syncShows(applyPatch(q, "ep4aaaaaaaa", { watched: true }, t), [{ ...grown, loop: true }], t);
  assert.equal(q.shows[0].current, "ep1aaaaaaaa");
  assert.deepEqual([q.items[0].id, q.items[0].watched], ["ep1aaaaaaaa", false], "the first episode is back, unwatched");
  assert.equal(syncShows(q, [looping], t), null, "and it waits there like any other episode");

  // Removing the episode that's up skips it.
  let r = followShow(emptyQueue(), [SHOW], "panel", "ep1aaaaaaaa", t);
  r = syncShows(removeVideo(r, "ep1aaaaaaaa"), [SHOW], t);
  assert.deepEqual(r.items.map((i) => i.id), ["ep2aaaaaaaa"]);

  // Jumping drops the old unwatched episode; a watched one comes back unwatched.
  r = followShow(r, [SHOW], "panel", "ep3aaaaaaaa", t);
  assert.deepEqual(r.items.map((i) => i.id), ["ep3aaaaaaaa"]);
  r = applyPatch(r, "ep3aaaaaaaa", { watched: true }, t);
  r = followShow(r, [SHOW], "panel", "ep3aaaaaaaa", t);
  assert.equal(r.items[0].watched, false);

  // Unknown shows and episodes are refused; unfollowing clears the unwatched episode only.
  assert.equal(followShow(emptyQueue(), [SHOW], "nope", "ep1aaaaaaaa", t), null);
  assert.equal(followShow(emptyQueue(), [SHOW], "panel", "zzzzzzzzzzz", t), null);
  let u = followShow(emptyQueue(), [SHOW], "panel", "ep1aaaaaaaa", t);
  u = syncShows(applyPatch(u, "ep1aaaaaaaa", { watched: true }, t), [SHOW], t);
  u = unfollowShow(u, "panel");
  assert.deepEqual(u.shows, []);
  assert.deepEqual(u.items.map((i) => i.id), ["ep1aaaaaaaa"]);
  assert.equal(unfollowShow(u, "panel"), null);

  // Follows survive a round trip; junk ones don't.
  const n = normalizeQueue({ items: [], shows: [{ key: "panel", current: "ep1aaaaaaaa", queued: true }, { key: "panel", current: "ep2aaaaaaaa" }, { key: "Bad Key", current: "ep1aaaaaaaa" }, { key: "x", current: "short" }] });
  assert.deepEqual(n.shows, [{ key: "panel", current: "ep1aaaaaaaa", queued: true }]);
  assert.deepEqual(normalizeQueue({}).shows, []);
});

test("shows over the API: follow, watch to advance, skip, stop", async () => {
  const e = env();
  const tm = SHOWS.find((s) => s.key === "taskmaster");
  const ep = (label) => tm.episodes.find((x) => x.label === label).id;
  let body = await (await call(e, "state")).json();
  assert.ok(body.shows.some((s) => s.key === "taskmaster" && s.episodes.length > 100));
  assert.deepEqual(body.queue.shows, []);

  let res = await call(e, "shows/taskmaster", { method: "POST", body: { episode: ep("S6E5") } });
  assert.equal(res.status, 200);
  body = await res.json();
  assert.equal(body.queue.items[0].id, ep("S6E5"));
  assert.match(body.queue.items[0].title, /^Taskmaster S6E5: H\.$/);

  res = await call(e, `queue/${ep("S6E5")}`, { method: "PATCH", body: { watched: true } });
  body = await res.json();
  assert.equal(body.item.watched, true);
  assert.equal(body.queue.items[0].id, ep("S6E6"), "the next episode comes back with the answer");

  body = await (await call(e, `queue/${ep("S6E6")}`, { method: "DELETE" })).json();
  assert.equal(body.queue.items[0].id, ep("S6E7"), "removing skips");
  assert.equal(body.queue.shows[0].current, ep("S6E7"));

  assert.equal((await call(e, "shows/taskmaster", { method: "POST", body: { episode: "dQw4w9WgXcQ" } })).status, 400);
  assert.equal((await call(e, "shows/nope", { method: "POST", body: { episode: ep("S1E1") } })).status, 404);
  assert.equal((await call(e, "shows/taskmaster")).status, 405);
  body = await (await call(e, "shows/taskmaster", { method: "DELETE" })).json();
  assert.deepEqual(body.queue.shows, []);
  assert.equal(body.queue.items.filter((i) => !i.watched).length, 0);
  assert.equal((await call(e, "shows/taskmaster", { method: "DELETE" })).status, 404);
});

test("a Dropout show: followed, watched in order, never played on the page", () => {
  const t = new Date("2026-12-29T18:00:00Z");
  const glad = SHOWS.find((s) => s.key === "gladlands");
  assert.deepEqual(glad.episodes.map((e) => e.label), ["Ep 1", "Ep 2", "Ep 3", "Ep 4", "Ep 5", "Ep 6"]);
  assert.ok(glad.episodes.every((e) => e.url.startsWith("https://watch.dropout.tv/") && e.image.startsWith("https://vhx.imgix.net/") && e.duration > 3600));
  const [one, two] = glad.episodes;
  let q = followShow(emptyQueue(), SHOWS, "gladlands", one.id, t);
  assert.equal(q.items[0].title, "Gladlands Ep 1: Welcome to the Wastes");
  assert.equal(q.items[0].embeddable, false);
  q = syncShows(applyPatch(q, one.id, { watched: true }, t), SHOWS, t);
  assert.equal(q.shows[0].current, two.id);
  // Saved and read back, the place holds.
  const back = normalizeQueue(JSON.parse(JSON.stringify(q)));
  assert.deepEqual(back.shows, q.shows);
  assert.deepEqual(back.items.map((i) => i.id), [two.id, one.id]);
});

test("a Dropout season page: numbered episodes only, and never a cut-short list", () => {
  const li = (id, sub) => `<li\n  class="js-collection-item x" data-item-id="${id}">
    <a href="https://watch.dropout.tv/show/season:1/videos/v${id}"><img src="https://vhx.imgix.net/a/${id}.jpg?auto=format" />
    <div class="duration-container is-locked"> 1:45:32 </div></a><strong title="Q&amp;A it&#39;s ${id}">x</strong>${sub}</li>`;
  const ep = (n) => `<span class='media-identifier media-episode'>Episode ${n}</span>`;
  const page = (total) => `<h2>${total} Episodes</h2>` + li(100001, ep(1)) + li(100002, "") + li(100003, ep(2));
  const eps = parseDropout(page(2));
  assert.deepEqual(eps.map((e) => [e.id, e.label, e.duration]), [["dropout-100001", "Ep 1", 6332], ["dropout-100003", "Ep 2", 6332]]);
  assert.equal(eps[0].title, "Q&A it's 100001");
  assert.equal(eps[0].url, "https://watch.dropout.tv/show/season:1/videos/v100001");
  assert.throws(() => parseDropout(page(30)), /read 2 of 30/);
});

test("show catalog: titles read right, ids unique", () => {
  assert.deepEqual(describe("Season 6, Episode 5 - 'H.' | Full Episode | Taskmaster"), { label: "S6E5", name: "H." });
  assert.deepEqual(describe("Season 2, Episode 5 - 'There's Strength in Arches.' | Full Episode | Taskmaster"), { label: "S2E5", name: "There's Strength in Arches." });
  assert.deepEqual(describe("Season 9, Episode 6 | Full Episode | \"Bready Bready Bready' | Taskmaster"), { label: "S9E6", name: "Bready Bready Bready" });
  assert.deepEqual(describe("Series 15, Episode 1 - The Curse Of Politeness"), { label: "S15E1", name: "The Curse Of Politeness" });
  assert.deepEqual(describe("Champion of Champions 2 - The Alpine Darling | Full Episode | Taskmaster"), { label: "Champion of Champions 2", name: "The Alpine Darling" });
  assert.deepEqual(describe("Taskmaster's New Year Treat 2024 | Full Episode | Taskmaster"), { label: "New Year Treat 2024", name: "" });
  assert.deepEqual(describe("Taskmaster's New Year Treat 2026 - Episode 2 | Full Episode"), { label: "New Year Treat 2026, Ep 2", name: "" });
  assert.deepEqual(describeEp("Getting Off the Island || Road Quest Ep1"), { label: "Ep 1", name: "Getting Off the Island" });
  assert.deepEqual(describeEp("The Worst Highway in BC || Road Quest Ep7"), { label: "Ep 7", name: "The Worst Highway in BC" });
  const rq = SHOWS.find((s) => s.key === "road-quest").episodes;
  assert.equal(rq.length, 13);
  assert.deepEqual(rq.slice(0, 2).map((e) => e.label), ["Pilot", "Ep 1"], "the pilot comes first");
  const dami = SHOWS.find((s) => s.key === "dami-lee").episodes;
  assert.equal(dami.length, 47, "a fixed list: newer uploads go in the queue");
  assert.deepEqual([dami[0].id, dami[0].label], ["2RWH0_-JVTc", "#1"], "starts at What Happens when Humans are gone?");
  assert.equal(dami[46].id, "oOXKLUpOsoM", "oldest first");
  for (const show of SHOWS) {
    const ids = show.episodes.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length, `${show.key}: an episode twice`);
    assert.ok(show.episodes.every((e) => (e.url ? /^dropout-\d+$/ : /^[A-Za-z0-9_-]{11}$/).test(e.id)));
    assert.ok(show.episodes.every((e) => e.label), `${show.key}: an episode without a label`);
    const labels = show.episodes.map((e) => e.label);
    assert.equal(new Set(labels).size, labels.length, `${show.key}: two episodes with one label`);
  }
});

// Checks every channel, as the page does: again while there are more.
const SOURCE_COUNT = 1 + FEED_SHOWS.length;
async function readAll(bucket, now) {
  for (let n = 0; n < 50; n++) {
    const live = await readLive(bucket, now);
    if (!live.more) return live;
  }
  throw new Error("never done");
}

// One Streams tab entry, in the order YouTube writes its parts.
const stream = (id, title, badge) =>
  `{"lockupViewModel":{"contentImage":{${badge}},"metadata":{"lockupMetadataViewModel":{"title":{"content":${JSON.stringify(title)}}}},"contentId":"${id}"}}`;
const onAir = '"text":"LIVE","badgeStyle":"THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE"';
const done = '"text":"3:07:45"';
const streamsPage = [
  stream("upcomingaaa", "LIVE at 9am ET | 12/17/26 | The Dan Le Batard Show", '"text":"Upcoming"'),
  stream("onairaaaaaa", 'The "Big" One | DLS FULL SHOW | 12/17/26', onAir),
  stream("otherstream", "Some other stream", done),
  stream("watchalong1", "UFC 334 LIVE Watchalong | The Dan Le Batard Show", done),
  stream("olderfouryr", "LIVE at 9am ET | 11/2/2026 | The Dan Le Batard Show", done),
  stream("finished001", "LIVE at 9am ET | 12/16/26 | The Dan Le Batard Show", done),
  stream("finished002", "LIVE at 9am ET | 12/15/26 | The Dan Le Batard Show", done),
  stream("finished003", "LIVE at 9am ET | 12/11/26 | The Dan Le Batard Show", done),
].join(",");

test("reads the live show and finished ones since 12/14/26 from the Streams tab", () => {
  const items = parseStreams(streamsPage);
  assert.deepEqual(items.map((i) => i.id), ["onairaaaaaa", "finished001", "finished002"]);
  assert.equal(items[0].title, 'The "Big" One | DLS FULL SHOW | 12/17/26');
  assert.deepEqual(parseStreams("<html>consent wall</html>"), []);
});

test("loading the DVR adds live shows, newest first, and a removed one stays removed", async () => {
  let asked = 0;
  globalThis.fetch = async (url) => { if (!String(url).includes("/youtubei/")) asked++; return new Response(streamsPage); };
  const e = env();
  const first = await (await call(e, "state")).json();
  assert.deepEqual(first.queue.items.map((i) => i.id), ["onairaaaaaa", "finished001", "finished002"]);
  await call(e, "queue/onairaaaaaa", { method: "DELETE" });
  assert.equal(first.more, true);
  let again = first;
  while (again.more) again = await (await call(e, "state")).json();
  again = await (await call(e, "state")).json();
  assert.equal(again.more, false);
  assert.deepEqual(again.queue.items.map((i) => i.id), ["finished001", "finished002"]);
  assert.equal(asked, SOURCE_COUNT); // one ask per source; the last load is within the 5 minutes
});

test("a channel added since the last check is asked for right away, not after 5 minutes", async () => {
  let asked = 0;
  globalThis.fetch = async () => { asked++; return new Response("<feed></feed>"); };
  const bucket = fakeR2();
  const now = new Date("2026-12-28T22:30:00Z");
  await readAll(bucket, now);
  assert.equal(asked, SOURCE_COUNT);
  await readLive(bucket, now);
  assert.equal(asked, SOURCE_COUNT, "the same channels wait for the 5 minutes");
  const live = JSON.parse(bucket.store.get("youtube-live.json").text);
  delete live.seen[ZASLOW.channelId];
  await bucket.put("youtube-live.json", JSON.stringify(live));
  await readLive(bucket, now);
  assert.equal(asked, SOURCE_COUNT + 1, "only the new one is asked");
});

test("one load never nears Cloudflare's 50 requests, and every channel gets its turn", async () => {
  let urls = [];
  globalThis.fetch = async (url) => { urls.push(String(url)); return new Response("", { status: 500 }); };
  const bucket = fakeR2();
  const now = new Date("2026-12-28T22:30:00Z");
  const all = new Set();
  let live, loads = 0;
  do {
    urls = [];
    live = await readLive(bucket, now);
    assert.ok(urls.length <= 2 * PER_CHECK && urls.length < 40, `${urls.length} requests`); // every one failing, so asked twice
    urls.forEach((u) => all.add(u));
    loads++;
  } while (live.more && loads < 50);
  assert.equal(all.size, SOURCE_COUNT);
  assert.equal(loads, Math.ceil(SOURCE_COUNT / PER_CHECK));
});

test("a channel that can't be read keeps its last answer, and so do the ones not asked this time", async () => {
  const url = feedUrl(ZASLOW);
  const feed = "<feed>" + entry("zasfull0001", "12/15 FULL SHOW - Heat", "2026-12-15T19:00:00+00:00") + "</feed>";
  globalThis.fetch = async (u) => new Response(u === url ? feed : "<feed></feed>");
  const bucket = fakeR2();
  const now = new Date("2026-12-28T22:30:00Z");
  assert.deepEqual((await readAll(bucket, now)).items.map((i) => i.id), ["zasfull0001"]);
  globalThis.fetch = async () => { throw new Error("offline"); };
  const later = new Date(now.getTime() + LIVE_CHECK_MS);
  assert.deepEqual((await readAll(bucket, later)).items.map((i) => i.id), ["zasfull0001"]);
});

test("a channel whose request fails once is asked again right away", async () => {
  const url = feedUrl(FEED_SHOWS.find((s) => s.channel === "Climate Town"));
  let asked = 0;
  globalThis.fetch = async (u) => {
    if (u !== url) return new Response("<feed></feed>");
    return ++asked === 1 ? new Response("", { status: 500 }) : new Response("<feed>" + entry("climate0001", "A video", "2026-12-16T18:00:00+00:00") + "</feed>");
  };
  const live = await readAll(fakeR2(), new Date("2026-12-28T22:30:00Z"));
  assert.deepEqual(live.items.map((i) => i.id), ["climate0001"]);
  assert.equal(asked, 2);
});

test("a failed live check leaves the DVR working", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  const res = await call(env(), "state");
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).queue.items, []);
});

const entry = (id, title, published) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${published}</published></entry>`;

test("reads Zaslow Show 2.0 full episodes from 12/14/26 on, not clips", () => {
  const feed = "<feed><title>ZASLOW SHOW 2.0</title>" + [
    entry("zasfull0001", "12/15 FULL SHOW - Heat &amp; Canes", "2026-12-15T19:00:00+00:00"),
    entry("zasclip0001", "Amber Wilson calls out Mike Ryan", "2026-12-15T18:00:00+00:00"),
    entry("zaspart0002", "12/14 PART TWO - More", "2026-12-15T00:30:00+00:00"),
    entry("zaspart0001", "12/14 PART ONE - Some", "2026-12-14T19:00:00+00:00"),
    entry("zasold00001", "12/9 FULL SHOW - Old", "2026-12-09T19:00:00+00:00"),
  ].join("") + "</feed>";
  const items = parseFeed(feed, ZASLOW, new Date("2026-12-16T12:00:00Z"));
  assert.deepEqual(items.map((i) => i.id), ["zasfull0001", "zaspart0002", "zaspart0001"]);
  assert.equal(items[0].title, "12/15 FULL SHOW - Heat & Canes");
});

test("takes a Zaslow episode whose date is typed with a dash", () => {
  const feed = "<feed>" + entry("zasdash0001", "12-28 FULL SHOW - Dolphins", "2026-12-28T19:18:42+00:00") + "</feed>";
  assert.deepEqual(parseFeed(feed, ZASLOW, new Date("2026-12-29T16:00:00Z")).map((i) => i.id), ["zasdash0001"]);
});

test("holds a Zaslow episode until 5:30 PM Eastern on the day it's uploaded", () => {
  const feed = "<feed>" + entry("zasfull0001", "12/15 FULL SHOW - Heat", "2026-12-15T19:00:00+00:00") + "</feed>";
  const at = (time) => parseFeed(feed, ZASLOW, new Date(time)).length;
  assert.equal(at("2026-12-15T22:29:00Z"), 0); // 5:29 PM
  assert.equal(at("2026-12-15T22:30:00Z"), 1);
  assert.equal(at("2026-12-16T13:00:00Z"), 1); // the next morning
});

test("reads Pablo Torre Finds Out full episodes, tagged or not, but not Shorts or trailers", () => {
  const at = "2026-12-15T10:00:00+00:00";
  const short = entry("ptfoshort01", "A clip | PTFO", at).replace("<title>", '<link href="https://www.youtube.com/shorts/ptfoshort01"/><title>');
  const feed = "<feed>" + [
    entry("ptfofull001", "Dissecting LIV Golf, with Alan Shipnuck | PTFO", at),
    short,
    entry("ptfoother01", "A trailer", at),
    entry("ptfobonus01", "Documenting Michigan Football's Year from Hell", at),
    entry("ptfoold0001", "An older one | PTFO", "2026-12-11T10:00:00+00:00"),
  ].join("") + "</feed>";
  assert.deepEqual(parseFeed(feed, PABLO).map((i) => i.id), ["ptfofull001", "ptfobonus01"]);
});

test("a feed show always brings its latest video, however old, but not the older ones", () => {
  const feed = "<feed>" + entry("latestold01", "Newest", "2026-11-20T19:00:00+00:00") + entry("olderold001", "Older", "2026-11-01T19:00:00+00:00") + "</feed>";
  const show = FEED_SHOWS.find((s) => s.channel === "Johnny Harris");
  assert.deepEqual(parseFeed(feed, show).map((i) => i.id), ["latestold01"]);
});

test("DamiLee's new uploads join the queue, but not the ones already in the show, nor Shorts", () => {
  const show = FEED_SHOWS.find((s) => s.channel === "DamiLee");
  const last = entry("oOXKLUpOsoM", "The Hut", "2026-12-17T15:30:32+00:00");
  const short = entry("damishort01", "A Short", "2026-12-29T15:00:00+00:00").replace("<title>", '<link href="https://www.youtube.com/shorts/damishort01"/><title>');
  assert.deepEqual(parseFeed("<feed>" + last + "</feed>", show), []);
  assert.deepEqual(parseFeed("<feed>" + short + entry("daminew0001", "New", "2026-12-28T15:00:00+00:00") + last + "</feed>", show).map((i) => i.id), ["daminew0001"]);
});

test("takes every upload but Shorts from the Osman channels, Safety Third, Football America, Epic History, UsefulCharts, Lucy Rohden, Max Fisher, Sam Ellis, Johnny Harris, The Stepback, CFB Happy Hour, Star Wars Explained, The Stupendous Wave, Michael MacKelvie, Technology Connections, Jomboy Media, jakkuh, Katie Nolan, LoadingReadyRun, LRRMTG, LGR, Secret Base, Good Work, Jack and Zo, Climate Town, We Got Ice, Michael Reeves, LRR Tabletop, PBS Terra, Morning Brew, Dig., Eddy Burback, NakeyJakey, Ahoy, The Present Past, History Abridged, Wendover Productions, Be Smart, sn0ren, Speeed, Christophe and Lume", () => {
  const at = "2026-12-17T19:00:00+00:00";
  const short = entry("osmnshort01", "A Short", at).replace("<title>", '<link href="https://www.youtube.com/shorts/osmnshort01"/><title>');
  const feed = "<feed>" + entry("osmnvideo01", "1 year of rain in 2 days", at) + short + "</feed>";
  for (const name of ["William Osman", "William Osman 2", "Safety Third", "Football America!", "Epic History", "UsefulCharts", "Lucy Rohden", "Max Fisher", "Sam Ellis", "Johnny Harris", "The Stepback with Blake Griffin", "College Football Happy Hour", "Star Wars Explained", "The Stupendous Wave", "Michael MacKelvie", "Technology Connections", "Jomboy Media", "jakkuh", "Katie Nolan", "LoadingReadyRun", "LRRMTG", "LGR", "Secret Base", "Good Work", "Jack and Zo", "Climate Town", "We Got Ice", "Michael Reeves", "LRR Tabletop", "PBS Terra", "Morning Brew", "Dig.", "Eddy Burback", "NakeyJakey", "Ahoy", "The Present Past", "History Abridged", "Wendover Productions", "Be Smart", "sn0ren", "Speeed", "Christophe", "Lume"]) {
    const show = FEED_SHOWS.find((s) => s.channel === name);
    assert.deepEqual(parseFeed(feed, show).map((i) => [i.id, i.channel]), [["osmnvideo01", name]]);
  }
});

test("takes new UK Taskmaster episodes, but not other versions, podcasts, clips or ones already in the show", () => {
  const at = "2027-03-04T22:00:00+00:00";
  const wanted = [
    "Taskmaster Season 23, Episode 1 - 'A title.' | Full Episode",
    "Series 15, Episode 1 - The Curse Of Politeness",
    "Taskmaster's New Year Treat 2027 - Episode 1 | Full Episode",
    "Champion of Champions 5 - 'A title.' | Full Episode",
  ];
  const others = [
    "Taskmaster NZ - Season 5, Episode 10 - 'Oh baby it’s elegance.' | Full Episode",
    "Taskmaster Australia - Season 4, Episode 9 - 'The beepie beepies.' | Full Episode",
    "Junior Taskmaster Series 1, Episode 1 - 'Happy birthday bandana.' | Full Episode",
    "'A representative of beans.' S22 CHAMPION on Season 22, Episode 10 | PODCAST",
    "Taskmaster Season 22 Trailer | Starts September 3rd",
    "Taskmaster's New Year Treat 2024 | Trailer | Taskmaster",
    "Season 22 OUTTAKES - Part 3 | Taskmaster",
    "Taskmasterclass: The End of the World | Full Episode",
  ];
  const feed = "<feed>" + [...others, ...wanted].map((t, n) => entry(`taskmast${String(n).padStart(3, "0")}`, t, at)).join("") +
    entry("K6wxNcWGvRk", "Taskmaster Season 22, Episode 10 - 'Big, clumsy emu steps.' | Full Episode", "2026-11-05T22:00:10+00:00") + "</feed>";
  assert.deepEqual(parseFeed(feed, TASKMASTER).map((i) => i.title), wanted);
});

test("takes only full Weekend Updates from Saturday Night Live", () => {
  const at = "2026-12-21T14:00:41+00:00";
  const full = ["Weekend Update ft. Jeremy Culhane - SNL", "Weekend Update ft. Mikey Day and Marcello Hernández - SNL"];
  const others = [
    "Weekend Update: Pensive Boy - SNL",
    "Weekend Update: Lutnick Testifies on NVIDIA Scandal, Senate Overrides Trump’s Epstein Veto - SNL",
    "Weekend Update: Colin Jost and Michael Che Swap Jokes for Season 51 Finale - SNL",
    "Memorable Weekend Update Moments | Season 48 | Saturday Night Live",
    "Timothée Chalamet Monologue - SNL",
  ];
  const feed = "<feed>" + [...others, ...full].map((t, n) => entry(`snlvideo${String(n).padStart(3, "0")}`, t, at)).join("") + "</feed>";
  assert.deepEqual(parseFeed(feed, SNL).map((i) => i.title), full);
});

test("channels that post many Shorts are read from their feed without Shorts", () => {
  const url = (name) => feedUrl(FEED_SHOWS.find((s) => s.channel === name));
  assert.equal(url("The Stupendous Wave"), "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFdIt7cmllmxBK1-rQdu87Gg");
  assert.equal(url("Star Wars Explained"), "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFIKlsX1qfGqKPt4KAW-JOZg");
  assert.equal(url("Johnny Harris"), "https://www.youtube.com/feeds/videos.xml?channel_id=UCmGSJVG3mCRXVOP4yZrU1Dw");
});

test("the latest episode from each other channel joins the queue once", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  const e = env({}, fakeR2());
  const first = await (await call(e, "state")).json();
  assert.deepEqual(first.queue.items.map((i) => i.id), CATCH_UP.map((c) => c.id).reverse());
  assert.equal(new Set(CATCH_UP.map((c) => c.channel)).size, 8);
  await call(e, `queue/${CATCH_UP[0].id}`, { method: "DELETE" });
  const again = await (await call(e, "state")).json();
  assert.equal(again.queue.items.length, CATCH_UP.length - 1);
});

test("release dates: from the feeds, looked up for the rest, a stand-in date replaced", async () => {
  const bucket = caughtUpR2();
  const e = env({}, bucket);
  let asked = [];
  const stub = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("/youtubei/v1/next")) return stub(url, init);
    const { videoId } = JSON.parse(init.body);
    asked.push(videoId);
    if (videoId === "nodate00001") return Response.json({ contents: {} });
    return new Response('{"contents":[{"videoPrimaryInfoRenderer":{"dateText":{"simpleText":"Premiered Sep 11, 2025"}}}]}');
  };
  const added = await (await call(e, "queue", { method: "POST", body: { url: "pasted00001" } })).json();
  assert.equal(added.item.published, "2025-09-11T17:00:00.000Z");

  // Videos from before dates were kept, on a load that doesn't also check the channels.
  while ((await (await call(e, "state")).json()).more);
  const live = JSON.parse(bucket.store.get("youtube-live.json").text);
  live.items = [{ id: "feedvideo01", title: "F", channel: "", channelUrl: "", embeddable: true, addedAt: "", duration: 0, published: "2026-12-18T19:00:00.000Z" }];
  bucket.store.set("youtube-live.json", { text: JSON.stringify(live), etag: "y" });
  const addedAt = "2026-12-28T00:00:00.000Z";
  const old = (id, more = {}) => ({ id, title: id, addedAt, ...more });
  const queue = JSON.parse(bucket.store.get("queue.json").text);
  queue.items = [old("older000001"), old("standin0001", { published: addedAt }), old("nodate00001"), old("feedvideo01", { published: addedAt }), old("watched0001", { watched: true }), old("episode0001", { show: "road-quest" })];
  queue.imported.push("feedvideo01");
  bucket.store.set("queue.json", { text: JSON.stringify(queue), etag: "x" });
  asked = [];
  const dates = async () => Object.fromEntries((await (await call(e, "state")).json()).queue.items.map((i) => [i.id, i.published]));
  assert.deepEqual(await dates(), {
    older000001: "2025-09-11T17:00:00.000Z", standin0001: "2025-09-11T17:00:00.000Z", nodate00001: "",
    feedvideo01: "2026-12-18T19:00:00.000Z", watched0001: "", episode0001: "",
  });
  assert.deepEqual(asked.sort(), ["nodate00001", "older000001", "standin0001"]);
  asked = [];
  await dates();
  assert.deepEqual(asked, ["nodate00001"]); // only the one without an answer is asked again
});

test("reads the date line under a video", () => {
  const now = new Date("2026-12-28T20:00:00Z");
  assert.equal(parseDateText("Dec 19, 2026", now), "2026-12-19T17:00:00.000Z");
  assert.equal(parseDateText("Streamed live on Dec 16, 2026", now), "2026-12-16T17:00:00.000Z");
  assert.equal(parseDateText("Started streaming 2 hours ago", now), "2026-12-28T18:00:00.000Z");
  assert.equal(parseDateText("Scheduled for", now), "");
  assert.equal(parseDateText(undefined, now), "");
});

test("every channel the DVR follows has one category", () => {
  const window = {};
  new Function("window", readFileSync(new URL("../categories.js", import.meta.url), "utf8"))(window);
  const listed = window.DVR_CATEGORIES.flatMap((c) => c.channels);
  assert.equal(new Set(listed).size, listed.length);
  const followed = ["Dan Le Batard Show", ...FEED_SHOWS.map((s) => s.channel)];
  assert.deepEqual(followed.filter((c) => !listed.includes(c)), []);
  assert.deepEqual(listed.filter((c) => !followed.includes(c)), []);
});
