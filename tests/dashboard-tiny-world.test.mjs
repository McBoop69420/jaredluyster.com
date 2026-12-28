// Tests for the wall dashboard's tiny world (dashboard/js/tiny-world.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { W, H, scene, draw, clockMinutes, skyAt, weatherOf } = createRequire(import.meta.url)("../dashboard/js/tiny-world.js");

const at = (hour, extra = {}) => scene({ date: new Date(2026, 11, 28, hour), icon: 32, temp: 50, sunrise: "7:55 am", sunset: "5:25 pm", ...extra });

test("reads the almanac's clock times", () => {
  assert.equal(clockMinutes("7:55 am"), 475);
  assert.equal(clockMinutes("12:05 am"), 5);
  assert.equal(clockMinutes("5:25 pm"), 1045);
  assert.equal(clockMinutes(""), null);
});

test("the sky follows sunrise and sunset", () => {
  assert.equal(skyAt(475, 475, 1045), "dawn");
  assert.equal(skyAt(720, 475, 1045), "day");
  assert.equal(skyAt(1060, 475, 1045), "dusk");
  assert.equal(skyAt(1300, 475, 1045), "night");
});

test("weather comes from the icon code", () => {
  assert.equal(weatherOf(4), "storm");
  assert.equal(weatherOf(11), "rain");
  assert.equal(weatherOf(16), "snow");
  assert.equal(weatherOf(20), "fog");
  assert.equal(weatherOf(28), "cloudy");
  assert.equal(weatherOf(32), "clear");
  assert.equal(weatherOf(null), "clear");
});

test("the wizard keeps house hours", () => {
  assert.equal(at(2).activity, "sleep");
  assert.equal(at(8).activity, "coffee");
  assert.equal(at(13).activity, "garden");
  assert.equal(at(21).activity, "telescope");
  assert.equal(at(21, { icon: 26 }).activity, "fire");
  assert.equal(at(13, { icon: 11 }).activity, "umbrella");
  assert.equal(at(13, { icon: 16 }).activity, "snowman");
  assert.equal(at(2, { icon: 16 }).activity, "sleep");
});

test("every look draws inside whole pixels", () => {
  const colors = [];
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { colors.push(v); } };
  for (const sky of ["dawn", "day", "dusk", "night", "sleep"]) {
    for (const weather of ["clear", "cloudy", "rain", "snow", "fog", "storm"]) {
      for (const frame of [0, 1, 57]) draw(ctx, at(12, { force: [sky, weather, "game"] }), frame, weather === "snow" ? 3 : 0);
    }
  }
  assert.ok(colors.every(Boolean));
  assert.deepEqual([W, H], [100, 66]);
});
