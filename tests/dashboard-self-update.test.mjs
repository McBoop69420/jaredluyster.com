// Tests for the wall dashboard's self-update check (dashboard/js/self-update.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { RETRY_MS, versionOf, shouldReload } = createRequire(import.meta.url)("../dashboard/js/self-update.js");
const page = readFileSync(new URL("../dashboard/index.html", import.meta.url), "utf8");

const base = { running: "a?v=1", served: "a?v=2", seen: "a?v=2", tried: null, now: 1e12, fullscreen: false };

test("the real page: every stamped script and style, and a bump changes it", () => {
  const version = versionOf(page);
  for (const file of ["board.css", "js/board.js", "js/data.js", "js/self-update.js"]) assert.ok(version.includes(`${file}?v=`), file);
  const bumped = page.replace(/(<script[^>]*js\/board\.js\?v=)[^"]+/, "$1zzz");
  assert.notEqual(bumped, page);
  assert.notEqual(versionOf(bumped), version);
});

test("preloads, order and unstamped files don't matter", () => {
  const a = '<script src="x.js?v=1"></script><link rel="stylesheet" href="y.css?v=1" />';
  const b = '<link rel="preload" as="script" href="x.js?v=9" /><link href="y.css?v=1" rel="stylesheet"><script src="z.js"></script><script src="x.js?v=1">';
  assert.equal(versionOf(a), versionOf(b));
  assert.equal(versionOf("<h1>Bad gateway</h1>"), "");
});

test("reloads for a new version once two checks agree", () => {
  assert.equal(shouldReload(base), true);
  assert.equal(shouldReload({ ...base, seen: "" }), false);
  assert.equal(shouldReload({ ...base, seen: "a?v=1" }), false);
});

test("stays put when current, offline, on an error page, or full screen", () => {
  assert.equal(shouldReload({ ...base, served: "a?v=1", seen: "a?v=1" }), false);
  assert.equal(shouldReload({ ...base, served: "", seen: "" }), false);
  assert.equal(shouldReload({ ...base, fullscreen: true }), false);
});

test("never loops: a version already tried waits an hour, a newer one doesn't", () => {
  const tried = { version: "a?v=2", at: base.now - 60_000 };
  assert.equal(shouldReload({ ...base, tried }), false);
  assert.equal(shouldReload({ ...base, tried: { ...tried, at: base.now - RETRY_MS } }), true);
  assert.equal(shouldReload({ ...base, served: "a?v=3", seen: "a?v=3", tried }), true);
});
