// Tests for the wall dashboard's hiragana flash cards (dashboard/js/hiragana.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { ROWS, WORDS, CARD_MS, sounds, weekOf, card } = createRequire(import.meta.url)("../dashboard/js/hiragana.js");

const sunday = (week, hour = 12) => new Date(2026, 11, 27 + week * 7, hour);
const cards = (week, count = 400) => Array.from({ length: count }, (_, i) => card(new Date(sunday(week).getTime() + i * CARD_MS)));

test("all 46 characters, once each, and words made only of them", () => {
  const all = ROWS.flat().map(([kana]) => kana);
  assert.equal(all.length, 46);
  assert.equal(new Set(all).size, 46);
  for (const [word] of WORDS) for (const c of word) assert.ok(all.includes(c), word);
  assert.equal(sounds("わたし"), "watashi");
});

test("a new row each Sunday, and the first one until then", () => {
  assert.equal(weekOf(new Date(2026, 11, 26, 22)), 0);
  assert.equal(weekOf(new Date(2027, 0, 2, 23, 59)), 0);
  assert.equal(weekOf(new Date(2027, 0, 3, 0, 0)), 1);
  assert.equal(weekOf(new Date(2027, 2, 14, 12)), 11); // the clocks change this day
  assert.equal(card(sunday(9)).label, "Week 10/10");
  assert.equal(card(sunday(10)).label, "All 46");
});

test("nothing is asked before it is taught, and the week's row comes most often", () => {
  for (let week = 0; week < 10; week++) {
    const row = ROWS[week].map(([kana]) => kana);
    const taught = ROWS.slice(0, week).flat().map(([kana]) => kana);
    const seen = cards(week);
    for (const c of seen) {
      const from = c.kind === "fresh" ? row : taught;
      assert.ok([...c.kana].every((k) => from.includes(k)), `week ${week + 1}: ${c.kana}`);
    }
    const fresh = seen.filter((c) => c.kind === "fresh");
    assert.equal(new Set(fresh.map((c) => c.kana)).size, row.length);
    assert.equal(fresh.length / seen.length, week === 0 ? 1 : 0.6);
  }
});

test("no card twice running, and every one comes round in the end", () => {
  for (const week of [0, 1, 5, 7, 9, 12]) {
    const seen = cards(week).map((c) => c.kana);
    seen.forEach((kana, i) => assert.ok(i === 0 || kana !== seen[i - 1], `week ${week + 1}: ${kana} twice`));
  }
  assert.equal(new Set(cards(12).filter((c) => c.kind === "fresh").map((c) => c.kana)).size, 46);
});

test("the question comes first, then the answer to the same card", () => {
  const start = Math.ceil(sunday(3).getTime() / CARD_MS) * CARD_MS;
  const ask = card(new Date(start)), answer = card(new Date(start + CARD_MS - 1));
  assert.equal(ask.asking, true);
  assert.equal(answer.asking, false);
  assert.equal(ask.kana, answer.kana);
});
