// Run: node --test fhcondos/tests/api.test.mjs
// Exercises functions/fhcondos/api/[[path]].ts and _lib/hub.ts against an in-memory R2 fake.
// Access JWT verification itself is covered by redzone/tests/api.test.mjs (same module); here the
// routes are reached through the localhost dev bypass, and the production host is checked to
// refuse without a token. Never served: the middleware 404s /tests/.
import test from "node:test";
import assert from "node:assert/strict";

import { onRequest } from "../../functions/fhcondos/api/[[path]].ts";
import { addMonths, completeUpkeep, emptyHub, nextDue, normalizeHub, safeFileName, safeUrl } from "../../functions/fhcondos/_lib/hub.ts";

function fakeR2() {
  const store = new Map();
  let n = 0;
  const meta = (key, v) => ({ key, etag: v.etag, httpEtag: `"${v.etag}"` });
  return {
    store,
    async get(key) {
      const v = store.get(key);
      if (!v) return null;
      return { ...meta(key, v), body: v.text, httpMetadata: v.httpMetadata, customMetadata: v.customMetadata, text: async () => (typeof v.text === "string" ? v.text : new TextDecoder().decode(v.text)) };
    },
    async head(key) {
      const v = store.get(key);
      return v ? meta(key, v) : null;
    },
    async delete(key) {
      store.delete(key);
    },
    async put(key, value, opts = {}) {
      const cur = store.get(key);
      if (opts.onlyIf?.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null;
      const v = { text: value, etag: `e${++n}`, httpMetadata: opts.httpMetadata, customMetadata: opts.customMetadata };
      store.set(key, v);
      return meta(key, v);
    },
  };
}

const DEV = "http://fhcondos.localhost:8794";
const PROD = "https://fhcondos.jaredluyster.com";

function call(env, path, { method = "GET", headers = {}, body, host = DEV } = {}) {
  const request = new Request(`${host}/fhcondos/api/${path}`, { method, headers, body });
  return onRequest({ request, env, params: { path: path.split("/") } });
}

const env = (extra = {}, bucket = fakeR2()) => ({
  FHCONDOS: bucket,
  FHCONDOS_EDITOR_EMAILS: "boss@example.com",
  FHCONDOS_DEV_EMAIL: "boss@example.com",
  ...extra,
});

test("date maths: month ends clamp, repeats skip past today", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
  assert.equal(addMonths("2026-12-01", 1), "2027-01-01");
  assert.equal(nextDue("2026-12-01", "monthly", "2026-12-06"), "2027-01-01");
  // a quarter ignored for a year jumps to the next future date on the original schedule
  assert.equal(nextDue("2026-01-15", "quarterly", "2026-12-06"), "2027-01-15");
  assert.equal(nextDue("2026-12-01", "none", "2026-12-06"), "");
  assert.equal(nextDue("", "monthly", "2026-12-06"), "");
});

test("completeUpkeep moves repeats on and clears one-offs", () => {
  const hub = normalizeHub({
    upkeep: [
      { id: "dues", title: "Dues", due: "2026-12-01", repeat: "monthly" },
      { id: "roof", title: "Roof walk", due: "2026-12-10", repeat: "none" },
    ],
  });
  const done = completeUpkeep(hub, "dues", "2026-12-06");
  assert.equal(done.upkeep[0].due, "2027-01-01");
  assert.equal(done.upkeep[0].lastDone, "2026-12-06");
  assert.equal(completeUpkeep(hub, "roof", "2026-12-06").upkeep[1].due, "");
  assert.equal(completeUpkeep(hub, "nope", "2026-12-06"), null);
});

test("normalizeHub drops junk, bad dates, duplicate ids and unsafe links", () => {
  assert.equal(normalizeHub(null), null);
  assert.equal(normalizeHub([]), null);
  const hub = normalizeHub({
    notices: [{ id: "a", title: "  Water off  ", date: "2026-02-30" }, { id: "a", title: "dupe" }, { id: "b", title: "" }],
    upkeep: [{ id: "u", title: "x", kind: "bogus", repeat: "weekly" }],
    docs: [
      { id: "d1", title: "Bylaws", url: "javascript:alert(1)" },
      { id: "d2", title: "Rules", url: "https://example.com/rules.pdf" },
      { id: "d3", title: "Proto-relative", url: "//evil.example" },
    ],
  });
  assert.equal(hub.notices.length, 1);
  assert.equal(hub.notices[0].title, "Water off");
  assert.equal(hub.notices[0].date, "");
  assert.equal(hub.upkeep[0].kind, "other");
  assert.equal(hub.upkeep[0].repeat, "none");
  assert.deepEqual(hub.docs.map((d) => d.id), ["d2"]);
  assert.equal(safeUrl("/files/minutes.pdf"), "/files/minutes.pdf");
});

test("fails closed: no bucket, no editors, wrong host, no token", async () => {
  assert.equal((await call({ FHCONDOS_EDITOR_EMAILS: "a@b.c" }, "hub")).status, 503);
  assert.equal((await call({ FHCONDOS: fakeR2() }, "hub")).status, 503);
  assert.equal((await call(env(), "hub", { host: "https://fhcondos.pages.dev" })).status, 404);
  assert.equal((await call(env(), "hub", { host: "https://jaredluyster.com" })).status, 404);
  assert.equal((await call(env(), "hub", { host: PROD })).status, 401);
  // dev bypass only works on localhost and only when its email is set
  assert.equal((await call({ FHCONDOS: fakeR2(), FHCONDOS_EDITOR_EMAILS: "a@b.c" }, "hub")).status, 404);
});

test("first load is empty, save needs If-Match, round trip, stale write refused", async () => {
  const e = env();
  const first = await call(e, "hub");
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.canEdit, true);
  assert.equal(body.hub.notices.length, 0);
  assert.equal(first.headers.get("ETag"), '"new"');

  const hub = { ...emptyHub(), notices: [{ id: "n1", title: "Pool closes", body: "Oct 1", date: "2026-09-20", pinned: true }] };
  assert.equal((await call(e, "hub", { method: "PUT", body: JSON.stringify(hub) })).status, 428);
  const saved = await call(e, "hub", { method: "PUT", headers: { "If-Match": '"new"' }, body: JSON.stringify(hub) });
  assert.equal(saved.status, 200);
  const etag1 = saved.headers.get("ETag");

  // a second first-save is a conflict
  assert.equal((await call(e, "hub", { method: "PUT", headers: { "If-Match": '"new"' }, body: JSON.stringify(hub) })).status, 412);

  const again = await (await call(e, "hub")).json();
  assert.equal(again.hub.notices[0].title, "Pool closes");

  const ok = await call(e, "hub", { method: "PUT", headers: { "If-Match": etag1 }, body: JSON.stringify(hub) });
  assert.equal(ok.status, 200);
  const stale = await call(e, "hub", { method: "PUT", headers: { "If-Match": etag1 }, body: JSON.stringify(hub) });
  assert.equal(stale.status, 412);
});

test("bad bodies are refused", async () => {
  const e = env();
  const put = (body) => call(e, "hub", { method: "PUT", headers: { "If-Match": '"new"' }, body });
  assert.equal((await put("not json")).status, 400);
  assert.equal((await put("[]")).status, 400);
  assert.equal((await put(JSON.stringify({ x: "y".repeat(1024 * 1024 + 1) }))).status, 413);
});

test("a reader who is not an editor can read but not write", async () => {
  const bucket = fakeR2();
  await call(env({}, bucket), "hub", {
    method: "PUT",
    headers: { "If-Match": '"new"' },
    body: JSON.stringify({ upkeep: [{ id: "dues", title: "Dues", due: "2099-01-01", repeat: "monthly" }] }),
  });
  const reader = env({ FHCONDOS_DEV_EMAIL: "owner@example.com" }, bucket);
  const res = await call(reader, "hub");
  assert.equal((await res.json()).canEdit, false);
  assert.equal((await call(reader, "hub", { method: "PUT", headers: { "If-Match": '"x"' }, body: "{}" })).status, 403);
  assert.equal((await call(reader, "complete/dues", { method: "POST" })).status, 403);
});

test("complete/<id> advances a repeating item and 404s an unknown one", async () => {
  const bucket = fakeR2();
  const e = env({}, bucket);
  await call(e, "hub", {
    method: "PUT",
    headers: { "If-Match": '"new"' },
    body: JSON.stringify({ upkeep: [{ id: "dues", title: "Dues", due: "2000-01-01", repeat: "yearly" }] }),
  });
  const res = await call(e, "complete/dues", { method: "POST" });
  assert.equal(res.status, 200);
  const { hub } = await res.json();
  assert.ok(hub.upkeep[0].due > "2026-01-01");
  assert.ok(hub.upkeep[0].lastDone);
  assert.equal((await call(e, "complete/nope", { method: "POST" })).status, 404);
  assert.equal((await call(e, "complete/dues", { method: "GET" })).status, 405);
});

test("documents: a doc needs a file or a link; file records are cleaned", () => {
  const hub = normalizeHub({
    docs: [
      { id: "a", title: "Bylaws", file: { name: "bylaws.pdf", size: 1234.7, type: "application/pdf" } },
      { id: "b", title: "Neither" },
      { id: "c", title: "Both", url: "https://example.com/x", file: { name: "x.pdf", size: 5 } },
      { id: "d", title: "Bad file", file: { size: 5 } },
    ],
  });
  assert.deepEqual(hub.docs.map((d) => d.id), ["a", "c"]);
  assert.equal(hub.docs[0].file.size, 1234);
  assert.equal(hub.docs[1].url, ""); // an uploaded file wins over a link
});

test("safeFileName strips paths, quotes and control characters", () => {
  assert.equal(safeFileName(String.raw`..\..\evil"name.pdf`), "_.._evilname.pdf");
  assert.equal(safeFileName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(safeFileName(""), "document");
  assert.equal(safeFileName("Minutes 2026.pdf"), "Minutes 2026.pdf");
});

test("files: editors upload, readers download, everything is gated and safe", async () => {
  const bucket = fakeR2();
  const editor = env({}, bucket);
  const reader = env({ FHCONDOS_DEV_EMAIL: "owner@example.com" }, bucket);
  const bytes = new TextEncoder().encode("%PDF-1.4 hello");

  const up = await call(editor, "file/bylaws", {
    method: "PUT",
    headers: { "Content-Type": "application/pdf", "X-File-Name": encodeURIComponent("By laws é.pdf") },
    body: bytes,
  });
  assert.equal(up.status, 200);
  const meta = (await up.json()).file;
  assert.equal(meta.size, bytes.byteLength);
  assert.equal(meta.type, "application/pdf");

  // a reader can fetch it, inline because it is a PDF, locked down
  const got = await call(reader, "file/bylaws");
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("Content-Type"), "application/pdf");
  assert.match(got.headers.get("Content-Disposition"), /^inline;/);
  assert.equal(got.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(got.headers.get("Content-Security-Policy"), null); // a sandbox would stop the PDF viewer
  assert.equal(got.headers.get("Cache-Control"), "private, no-store");

  // a reader cannot upload or delete
  assert.equal((await call(reader, "file/bylaws", { method: "PUT", body: bytes })).status, 403);
  assert.equal((await call(reader, "file/bylaws", { method: "DELETE" })).status, 403);

  // HTML never renders inline: it downloads as opaque bytes
  await call(editor, "file/page", { method: "PUT", headers: { "Content-Type": "text/html", "X-File-Name": "x.html" }, body: "<script>alert(1)</script>" });
  const html = await call(reader, "file/page");
  assert.equal(html.headers.get("Content-Type"), "application/octet-stream");
  assert.match(html.headers.get("Content-Disposition"), /^attachment;/);
  assert.match(html.headers.get("Content-Security-Policy"), /sandbox/);

  // empty, missing, bad ids and wrong host
  assert.equal((await call(editor, "file/empty", { method: "PUT", body: "" })).status, 400);
  assert.equal((await call(reader, "file/nothere")).status, 404);
  assert.equal((await call(reader, "file/BAD_ID")).status, 404);
  assert.equal((await call(reader, "file/bylaws", { host: PROD })).status, 401);

  // delete removes it
  assert.equal((await call(editor, "file/bylaws", { method: "DELETE" })).status, 200);
  assert.equal((await call(reader, "file/bylaws")).status, 404);
});

test("files: oversize uploads are refused by declared length", async () => {
  const e = env();
  const res = await call(e, "file/big", { method: "PUT", headers: { "Content-Length": String(51 * 1024 * 1024) }, body: "x" });
  assert.equal(res.status, 413);
});

test("a weakened first-save ETag (W/\"new\") still counts as the first save", async () => {
  const e = env();
  const res = await call(e, "hub", { method: "PUT", headers: { "If-Match": 'W/"new"' }, body: JSON.stringify(emptyHub()) });
  assert.equal(res.status, 200);
});
