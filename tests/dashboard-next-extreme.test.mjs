// Tests for the high or low shown beside the temperature (dashboard/js/next-extreme.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { nextExtreme } = createRequire(import.meta.url)("../dashboard/js/next-extreme.js");

// Hourly temperatures starting at `from` o'clock.
const hourly = (from, temps) => ({
  validTimeLocal: temps.map((_, i) => `2026-12-${26 + Math.floor((from + i) / 24)}T${String((from + i) % 24).padStart(2, "0")}:00`),
  temperature: temps,
});

test("the high shows from 5 AM until 3 PM", () => {
  for (const hour of [5, 12, 14]) {
    assert.deepEqual(nextExtreme({ hour, temp: 40, high: 50, hourly: hourly(hour, [40]) }), { label: "High", temp: 50 });
  }
  for (const hour of [15, 23, 0, 4]) {
    assert.equal(nextExtreme({ hour, temp: 40, high: 50, hourly: hourly(hour, [40]) }).label, "Low");
  }
});

test("the high is never below the temperature now", () => {
  assert.equal(nextExtreme({ hour: 14, temp: 53, high: 50 }).temp, 53);
});

test("the low is tonight's, not a colder one the next night", () => {
  const temps = [38, 37, 37, 37, 37, 36, 36, 36, 35, 35, 35, 34, 37, 42, 20];   // 34 at 8 AM
  assert.deepEqual(nextExtreme({ hour: 21, temp: 38, hourly: hourly(21, temps) }), { label: "Low", temp: 34 });
});

test("below zero and zero count as temperatures", () => {
  assert.equal(nextExtreme({ hour: 20, temp: 3, hourly: hourly(20, [3, 0, -4]) }).temp, -4);
  assert.equal(nextExtreme({ hour: 9, temp: -5, high: 0 }).temp, 0);
});

test("nothing shows until the forecast is in", () => {
  assert.equal(nextExtreme({ hour: 9, temp: 40, high: "" }), null);
  assert.equal(nextExtreme({ hour: 20, temp: 40, hourly: null }), null);
});
