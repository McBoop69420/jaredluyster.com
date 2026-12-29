// Tests for the wall dashboard's word and bird of the day (dashboard/js/daily.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { WORDS, BIRDS, wordOn, birdOn } = createRequire(import.meta.url)("../dashboard/js/daily.js");
const days = (count) => Array.from({ length: count }, (_, i) => new Date(2026, 11, 28 + i, 12));

test("nothing is listed twice, and it all fits its card", () => {
  for (const list of [WORDS, BIRDS]) assert.equal(new Set(list.map(([name]) => name)).size, list.length);
  for (const [word, , meaning] of WORDS) assert.ok(word.length <= 14 && meaning.length <= 46, word);
  for (const [name, months, note] of BIRDS) assert.ok(name.length <= 25 && months.length && note.length <= 34, name);
});

test("every word comes round before any repeats", () => {
  assert.equal(new Set(days(WORDS.length).map((d) => wordOn(d).word)).size, WORDS.length);
});

test("the same all day, whatever was asked before", () => {
  const morning = new Date(2027, 2, 14, 0, 1), night = new Date(2027, 2, 14, 23, 59);
  const [word, bird] = [wordOn(morning), birdOn(morning)];
  birdOn(new Date(2028, 0, 1));
  assert.deepEqual([wordOn(night), birdOn(night)], [word, bird]);
});

test("birds are in season, none is back within a month, and all get a turn", () => {
  const last = new Map();
  days(365 * 10).forEach((date, i) => {
    const { name } = birdOn(date);
    assert.ok(BIRDS.find((b) => b[0] === name)[1].includes(date.getMonth() + 1), `${name} on ${date.toDateString()}`);
    if (last.has(name)) assert.ok(i - last.get(name) > 30, `${name} again on ${date.toDateString()}`);
    last.set(name, i);
  });
  assert.equal(last.size, BIRDS.length);
});
