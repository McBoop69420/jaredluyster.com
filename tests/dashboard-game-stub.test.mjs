// Tests for the status and note on the wall dashboard's game rows (dashboard/js/game-stub.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { stub } = createRequire(import.meta.url)("../dashboard/js/game-stub.js");

const now = new Date(2026, 11, 26, 21, 0);
const game = (state, shortDetail, date = now) => ({ date: date.toISOString(), status: { type: { state, shortDetail } } });

test("a live game shows the clock and its channel", () => {
  assert.deepEqual(stub(game("in", "8:55 - 3rd"), "ESPN+", now), { kind: "live", status: "8:55 3rd", note: "ESPN+" });
  assert.equal(stub(game("in", "Halftime"), "", now).status, "Half");
  assert.equal(stub(game("in", "End of 2nd"), "", now).status, "End 2nd");
});

test("a final says so, and says when it was yesterday's", () => {
  assert.deepEqual(stub(game("post", "Final/OT"), "ABC", now), { kind: "final", status: "Final/OT", note: "" });
  assert.equal(stub(game("post", "Final", new Date(2026, 11, 25, 20, 0)), "", now).note, "Yesterday");
});

test("an upcoming game shows its time, with the day unless it is today", () => {
  assert.deepEqual(stub(game("pre", "12/26 - 10:30 PM", new Date(2026, 11, 26, 22, 30)), "ESPN", now), { kind: "soon", status: "10:30 PM", note: "ESPN" });
  assert.equal(stub(game("pre", "", new Date(2026, 11, 27, 13, 0)), "CBS", now).note, "Sun CBS");
  assert.equal(stub(game("pre", "Postponed"), "", now).status, "Postponed");
});
