// Tests for the wall dashboard's tiny world (dashboard/js/tiny-world.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { W, H, scene, draw, clockMinutes, skyAt, weatherOf, lookAhead, holidayOn } = createRequire(import.meta.url)("../dashboard/js/tiny-world.js");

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
  assert.equal(weatherOf(26), "overcast");
  assert.equal(weatherOf(32), "clear");
  assert.equal(weatherOf(null), "clear");
});

// A dry 50 degrees from 4 PM on, with some hours changed.
const forecast = (changes = {}) => {
  const hours = Array.from({ length: 24 }, (_, i) => ({ icon: 32, chance: 0, type: "rain", temp: 50, ...changes[i] }));
  return {
    validTimeLocal: hours.map((_, i) => `2026-12-28T${String((16 + i) % 24).padStart(2, "0")}:00`),
    iconCode: hours.map((h) => h.icon),
    precipChance: hours.map((h) => h.chance),
    precipType: hours.map((h) => h.type),
    temperature: hours.map((h) => h.temp),
  };
};
const does = (hour, extra) => { const s = at(hour, { hourly: forecast(), ...extra }); return [s.activity, s.caption]; };

test("with nothing on the way the wizard keeps house hours", () => {
  const dry = "No rain or snow ahead";
  assert.deepEqual(does(2), ["sleep", dry]);
  assert.deepEqual(does(8), ["coffee", dry]);
  assert.deepEqual(does(13), ["garden", dry]);
  assert.deepEqual(does(13, { temp: 44 }), ["fire", dry]);
  assert.deepEqual(does(21), ["telescope", dry]);
  assert.deepEqual(does(21, { icon: 26 }), ["fire", dry]);
  assert.deepEqual(does(13, { hourly: null }), ["garden", ""]);
});

test("the wizard gets ready for what is coming", () => {
  assert.deepEqual(does(16, { hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), ["laundry", "Rain around 7 PM"]);
  assert.deepEqual(does(16, { hourly: forecast({ 5: { icon: 16, chance: 60, type: "snow" } }) }), ["wood", "Snow around 9 PM"]);
  assert.deepEqual(does(16, { hourly: forecast({ 1: { icon: 11, chance: 70 }, 4: { icon: 4, chance: 80 } }) }), ["boards", "Storms around 8 PM"]);
  assert.deepEqual(does(16, { hourly: forecast({ 0: { icon: 11, chance: 70 } }) }), ["laundry", "Rain soon"]);
  assert.deepEqual(does(16, { hourly: forecast({ 8: { temp: 33 } }) }), ["wood", "Down to 33° tonight"]);
  assert.deepEqual(does(12, { date: new Date(2026, 3, 10, 12), hourly: forecast({ 8: { temp: 33 } }) }), ["cover", "Frost tonight, 33°"]);
  assert.deepEqual(does(13, { temp: 90, hourly: forecast({ 2: { temp: 93 } }) }), ["lemonade", "Up to 93° today"]);
  assert.deepEqual(does(13, { wind: 22 }), ["kite", "Windy, 22 mph"]);
  // Asleep, but the caption still says.
  assert.deepEqual(does(2, { hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), ["sleep", "Rain around 7 PM"]);
});

test("rain that is unlikely or past 12 hours changes nothing", () => {
  assert.equal(lookAhead(forecast({ 3: { icon: 11, chance: 30 }, 14: { icon: 11, chance: 90 } })).next, null);
  assert.deepEqual(does(13, { hourly: forecast({ 3: { icon: 11, chance: 30 } }) }), ["garden", "30% chance of rain or snow"]);
});

test("in the wet, what it does next matters", () => {
  const all = (kind) => forecast(Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i, kind])));
  const rain = { icon: 11, chance: 90 }, snow = { icon: 16, chance: 90, type: "snow" };
  assert.deepEqual(does(16, { icon: 11, hourly: all(rain) }), ["spell", "Rain for hours yet"]);
  assert.deepEqual(does(16, { icon: 11, hourly: forecast({ 0: rain, 1: rain }) }), ["spell", "Rain ending around 6 PM"]);
  assert.deepEqual(does(16, { icon: 11 }), ["puddles", "Rain ending soon"]);
  assert.deepEqual(does(16, { icon: 16, hourly: all(snow) }), ["shovel", "Snow for hours yet"]);
  assert.deepEqual(does(16, { icon: 16, hourly: forecast({ 0: snow }) }), ["snowman", "Snow ending around 5 PM"]);
});

test("every look draws inside whole pixels", () => {
  const colors = [];
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { colors.push(v); } };
  for (const soon of ["rainsoon", "snowsoon", "stormsoon", "frost", "hot", "windy", "mild"]) {
    for (const frame of [0, 6, 57]) draw(ctx, at(12, { force: ["day", soon] }), frame, 0);
  }
  for (const frame of [0, 3, 8]) draw(ctx, at(12, { force: ["day", "rain", "ending"] }), frame, 0);
  for (const sky of ["dawn", "day", "dusk", "night", "sleep"]) {
    for (const weather of ["clear", "cloudy", "overcast", "rain", "snow", "fog", "storm"]) {
      for (const frame of [0, 1, 57]) draw(ctx, at(12, { force: [sky, weather, "game"] }), frame, weather === "snow" ? 3 : 0);
    }
  }
  assert.ok(colors.every(Boolean));
  assert.deepEqual([W, H], [100, 66]);
});

test("the yard never changes with the scene", () => {
  const yard = [[20, 52, 12, 2], [60, 54, 9, 2], [80, 53, 6, 4], [90, 54, 3, 3], [94, 54, 3, 3], [92, 51, 3, 3]];
  const looks = ["day rainsoon", "day snowsoon", "day stormsoon", "day frost", "day hot", "day windy", "day mild", "dawn clear", "dusk clear",
    "night clear", "sleep clear", "day rain", "day rain ending", "day snow", "day snow ending"];
  for (const look of looks) {
    const boxes = new Set();
    draw({ fillRect: (...box) => boxes.add(String(box)) }, at(12, { force: look.split(" ") }), 0, 0);
    for (const box of yard) assert.ok(boxes.has(String(box)), `${look} is missing ${box}`);
  }
});

test("the cottage and pine are dressed by the calendar", () => {
  const on = (year, month, day) => holidayOn(new Date(year, month - 1, day, 15));
  for (const [y, m, d, holiday] of [
    [2026, 12, 28, "christmas"], [2026, 12, 31, "newyear"], [2027, 1, 1, "newyear"], [2027, 1, 2, null], [2027, 1, 31, null],
    [2027, 2, 1, "valentine"], [2027, 2, 14, "valentine"], [2027, 2, 15, null], [2027, 3, 14, "stpatrick"],
    // Easter: March 28, 2027 and April 16, 2028. It takes over from St. Patrick's when they meet.
    [2027, 3, 15, "easter"], [2027, 3, 28, "easter"], [2027, 3, 29, null], [2028, 3, 17, "stpatrick"], [2028, 4, 3, "easter"], [2028, 4, 16, "easter"], [2028, 4, 17, null],
    [2027, 6, 26, null], [2027, 7, 4, "july4"], [2027, 7, 5, null], [2027, 9, 30, null], [2027, 10, 1, "halloween"], [2027, 10, 31, "halloween"],
    // Thanksgiving: November 25, 2027 and November 23, 2028.
    [2027, 11, 1, "harvest"], [2027, 11, 25, "harvest"], [2027, 11, 26, "christmas"], [2028, 11, 23, "harvest"], [2028, 11, 24, "christmas"]
  ]) assert.equal(on(y, m, d), holiday, `${y}-${m}-${d}`);
});

test("every holiday draws, day and night", () => {
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (const holiday of ["christmas", "newyear", "valentine", "stpatrick", "easter", "july4", "halloween", "harvest"]) {
    for (const sky of ["day", "night"]) {
      const s = at(12, { force: [sky, "clear", holiday] });
      assert.equal(s.holiday, holiday);
      draw(ctx, s, 9, 0);
    }
  }
});
