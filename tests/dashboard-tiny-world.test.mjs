// Tests for the wall dashboard's tiny world (dashboard/js/tiny-world.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { W, H, WIDE, scene, draw, clockMinutes, skyAt, weatherOf, lookAhead, holidayOn } = createRequire(import.meta.url)("../dashboard/js/tiny-world.js");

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
const does = (hour, extra) => at(hour, { hourly: forecast(), ...extra }).activity;

test("with nothing on the way the wizard keeps house hours", () => {
  assert.equal(does(2), "sleep");
  assert.equal(does(8), "coffee");
  assert.equal(does(13), "garden");
  assert.equal(does(13, { temp: 44 }), "fire");
  assert.equal(does(21), "telescope");
  assert.equal(does(21, { icon: 26 }), "fire");
  assert.equal(does(13, { hourly: null }), "garden");
});

test("the wizard gets ready for what is coming", () => {
  assert.equal(does(16, { hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), "laundry");
  assert.equal(does(16, { hourly: forecast({ 5: { icon: 16, chance: 60, type: "snow" } }) }), "garden");
  assert.equal(does(16, { hourly: forecast({ 1: { icon: 11, chance: 70 }, 4: { icon: 4, chance: 80 } }) }), "laundry");
  assert.equal(does(16, { hourly: forecast({ 0: { icon: 11, chance: 70 } }) }), "laundry");
  assert.equal(does(13, { temp: 90, hourly: forecast({ 2: { temp: 93 } }) }), "lemonade");
  assert.equal(does(13, { wind: 22 }), "kite");
  assert.equal(does(2, { hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), "sleep");
});

test("in fog the wizard is out with a lantern, except in bed", () => {
  assert.equal(does(8, { icon: 20 }), "lantern");
  assert.equal(does(13, { icon: 20 }), "lantern");
  assert.equal(does(21, { icon: 20 }), "lantern");
  assert.equal(does(16, { icon: 20, hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), "lantern");
  assert.equal(does(2, { icon: 20 }), "sleep");
  // All the way there and back, looks included.
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (let frame = 0; frame < 500; frame += 3) draw(ctx, at(13, { force: ["day", "fog"] }), frame, 0, WIDE);
});

test("in a thunderstorm the wizard catches lightning, except in bed", () => {
  const rain = forecast({ 0: { icon: 11, chance: 90 }, 1: { icon: 11, chance: 90 } });
  assert.equal(does(13, { icon: 4 }), "lightning");
  assert.equal(does(21, { icon: 4, hourly: rain }), "lightning");
  assert.equal(does(2, { icon: 4 }), "sleep");
  // Every strike, from either side, ends on the staff.
  for (const size of [undefined, WIDE]) {
    for (let frame = 0; frame < 180; frame++) {
      const bolt = [], ctx = { fillRect(x, y, w, h) {
        assert.ok(Number.isInteger(x) && Number.isInteger(y));
        if (this.fillStyle === "#ffe48a" && w === 3 && h === 1) bolt.push([x + 1, y]);
      } };
      draw(ctx, at(13, { force: ["day", "storm"] }), frame, 0, size);
      assert.equal(bolt.length > 0, frame % 90 < 6 && frame % 90 !== 3, `frame ${frame}`);
      if (bolt.length) assert.deepEqual(bolt.at(-1), size ? [53 + 15, 35 - WIDE.top] : [53, 35]);
    }
  }
});

test("on fall afternoons the wizard rakes leaves", () => {
  const on = (month, hour, extra) => does(hour, { date: new Date(2027, month - 1, 20, hour), ...extra });
  assert.equal(on(10, 13), "rake");
  assert.equal(on(11, 13, { temp: 42 }), "rake");
  assert.equal(on(11, 13, { temp: 39 }), "fire");
  assert.equal(on(9, 13), "garden");
  assert.equal(on(12, 13), "garden");
  assert.equal(on(10, 8), "coffee");
  assert.equal(on(10, 18), "fire");
  assert.equal(on(10, 13, { wind: 22 }), "kite");
  assert.equal(on(10, 13, { hourly: forecast({ 3: { icon: 11, chance: 70 } }) }), "laundry");
  // The whole round: raking, the jump, sitting in the pile and hopping out.
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (let frame = 0; frame < 320; frame++) draw(ctx, at(13, { force: ["day", "mild", "fall"] }), frame, 0, WIDE);
});

test("on freezing afternoons the wizard skates", () => {
  assert.equal(does(13, { temp: 32 }), "skate");
  assert.equal(does(13, { temp: 5 }), "skate");
  assert.equal(does(13, { temp: 33 }), "fire");
  assert.equal(does(13, { temp: 20, date: new Date(2027, 10, 20, 13) }), "skate");
  assert.equal(does(8, { temp: 20 }), "coffee");
  assert.equal(does(18, { temp: 20, icon: 26 }), "fire");
  assert.equal(does(13, { temp: 20, wind: 22 }), "kite");
  assert.equal(does(13, { temp: 20, icon: 16 }), "snowman");
  // The whole round, from freezing the ice to letting it melt.
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (let frame = 0; frame < 350; frame++) draw(ctx, at(13, { force: ["day", "icy"] }), frame, 2, WIDE);
});

test("rain that is unlikely or past 12 hours changes nothing", () => {
  assert.equal(lookAhead(forecast({ 3: { icon: 11, chance: 30 }, 14: { icon: 11, chance: 90 } })).next, null);
  assert.equal(does(13, { hourly: forecast({ 3: { icon: 11, chance: 30 } }) }), "garden");
});

test("in the wet, what it does next matters", () => {
  const all = (kind) => forecast(Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i, kind])));
  const rain = { icon: 11, chance: 90 }, snow = { icon: 16, chance: 90, type: "snow" };
  assert.equal(does(16, { icon: 11, hourly: all(rain) }), "puddles");
  assert.equal(does(16, { icon: 11, hourly: forecast({ 0: rain, 1: rain }) }), "puddles");
  assert.equal(does(16, { icon: 11 }), "puddles");
  assert.equal(does(16, { icon: 16, hourly: all(snow) }), "shovel");
  assert.equal(does(16, { icon: 16, hourly: forecast({ 0: snow }) }), "snowman");
});

test("every look draws inside whole pixels", () => {
  const colors = [];
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { colors.push(v); } };
  for (const soon of ["rainsoon", "stormsoon", "hot", "windy", "mild"]) {
    for (const frame of [0, 6, 57]) draw(ctx, at(12, { force: ["day", soon] }), frame, 0);
  }
  for (const frame of [0, 3, 8]) draw(ctx, at(12, { force: ["day", "rain", "ending"] }), frame, 0);
  for (const sky of ["dawn", "day", "dusk", "night", "sleep"]) {
    for (const weather of ["clear", "cloudy", "overcast", "rain", "snow", "fog", "storm"]) {
      for (const frame of [0, 1, 57]) draw(ctx, at(12, { force: [sky, weather] }), frame, weather === "snow" ? 3 : 0);
    }
  }
  assert.ok(colors.every(Boolean));
  assert.deepEqual([W, H], [100, 66]);
});

test("the yard never changes with the scene", () => {
  const yard = [[20, 52, 12, 2], [60, 54, 9, 2], [80, 53, 6, 4], [90, 54, 3, 3], [94, 54, 3, 3], [92, 51, 3, 3]];
  const looks = ["day rainsoon", "day stormsoon", "day hot", "day windy", "day mild", "dawn clear", "dusk clear",
    "night clear", "sleep clear", "day rain", "day rain ending", "day snow", "day snow ending", "day fog", "day storm", "day mild fall", "day icy"];
  for (const look of looks) {
    const boxes = new Set();
    draw({ fillRect: (...box) => boxes.add(String(box)) }, at(12, { force: look.split(" ") }), 0, 0);
    for (const box of yard) assert.ok(boxes.has(String(box)), `${look} is missing ${box}`);
  }
});

test("the cottage and pine are dressed by the calendar", () => {
  const on = (year, month, day) => holidayOn(new Date(year, month - 1, day, 15));
  for (const [y, m, d, holiday] of [
    [2026, 12, 26, "stockings"], [2026, 12, 20, "stockings"], [2026, 12, 19, "canes"], [2026, 12, 13, "canes"], [2026, 12, 12, "garland"], [2026, 12, 6, "garland"], [2026, 12, 5, "stockings"], [2026, 12, 27, "newyear"], [2027, 1, 1, "newyear"], [2027, 1, 2, "winter"], [2027, 1, 31, "winter"],
    [2027, 2, 1, "valentine"], [2027, 2, 14, "valentine"], [2027, 2, 15, "winter"], [2028, 2, 29, "winter"], [2027, 3, 3, "winter"], [2027, 3, 14, "stpatrick"],
    [2027, 3, 17, "stpatrick"], [2027, 3, 18, "spring"], [2027, 3, 28, "spring"], [2027, 5, 1, "spring"],
    [2027, 5, 31, "spring"], [2027, 6, 1, "june"], [2027, 6, 26, "june"], [2027, 6, 27, "july4"], [2027, 7, 4, "july4"], [2027, 7, 5, "watermelon"], [2027, 7, 11, "watermelon"], [2027, 7, 12, "sailboats"],
    [2027, 7, 19, "fish"], [2027, 7, 25, "fish"], [2027, 7, 26, "watermelon"], [2028, 7, 12, "sailboats"], [2027, 8, 31, "fish"],
    [2027, 9, 1, "schoolbuses"], [2027, 9, 7, "schoolbuses"], [2027, 9, 8, "footballs"],
    [2027, 9, 15, "apples"], [2027, 9, 22, "corn"], [2027, 9, 30, "corn"], [2027, 10, 1, "leaves"], [2027, 10, 8, "pumpkins"], [2027, 10, 15, "acorns"], [2027, 10, 22, "leaves"], [2027, 10, 31, "leaves"],
    // Thanksgiving: November 25, 2027 and November 23, 2028.
    [2027, 11, 1, "mugs"], [2027, 11, 5, "plaid"], [2027, 11, 12, "pies"], [2027, 11, 18, "pies"], [2027, 11, 19, "turkeys"], [2027, 11, 25, "turkeys"], [2027, 11, 26, "stockings"], [2028, 11, 1, "mugs"], [2028, 11, 23, "turkeys"], [2028, 11, 24, "stockings"]
  ]) assert.equal(on(y, m, d), holiday, `${y}-${m}-${d}`);
});

test("every day of the year is dressed for something", () => {
  // September falls to the last line of holidayOn, so nothing else may.
  for (let day = new Date(2026, 0, 1, 12); day.getFullYear() < 2036; day.setDate(day.getDate() + 1)) {
    const holiday = holidayOn(day);
    assert.ok(holiday, day.toDateString());
    if (["schoolbuses", "footballs", "apples", "corn"].includes(holiday)) assert.equal(day.getMonth(), 8, day.toDateString());
  }
});

test("every holiday draws, day and night", () => {
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (const holiday of ["newyear", "winter", "valentine", "stpatrick", "spring", "june", "july4", "watermelon", "sailboats", "fish", "schoolbuses", "footballs", "apples", "corn", "leaves", "pumpkins", "acorns", "mugs", "plaid", "pies", "turkeys", "stockings", "canes", "garland"]) {
    for (const sky of ["day", "night"]) {
      const s = at(12, { force: [sky, "clear", holiday] });
      assert.equal(s.holiday, holiday);
      draw(ctx, s, 9, 0);
    }
  }
});

test("the New Year banner names the year that is starting", () => {
  assert.equal(at(13).newYear, 2027);
  assert.equal(at(13, { date: new Date(2027, 0, 1, 13) }).newYear, 2027);
});

test("the wide yard fills its canvas, and only the pine's end moves", () => {
  for (const look of ["day clear", "night clear", "day cloudy", "day rain", "day snow", "night storm", "dusk fog"]) {
    const boxes = [];
    draw({ fillRect: (...box) => boxes.push(box) }, at(12, { force: look.split(" ") }), 57, 0, WIDE);
    assert.ok(boxes.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)), look);
    for (let y = 0; y < WIDE.height; y++) {
      assert.ok(boxes.some(([x, top, w, h]) => x === 0 && w === WIDE.width && top <= y && top + h > y), `${look} leaves a gap at ${y}`);
    }
    const has = (...box) => assert.ok(boxes.some((b) => String(b) === String(box)), `${look} is missing ${box}`);
    has(20 + 15, 52 - WIDE.top, 12, 2);        // the flower bed
    has(80 + 15 + 12, 53 - WIDE.top, 6, 4);    // the chopping block
  }
});

test("the moon is round, all lit when full and all dark when new", () => {
  const moon = (phase) => {
    const s = { ...at(21, { force: ["night", "clear"] }), moon: phase };
    const ctx = { fillRect(x, y, w, h) { if (LIT.includes(this.fillStyle) && w === 1 && h === 1 && Math.hypot(x - 80, y - 12) < 7) lit.push(x - 80); } };
    const LIT = ["#fbf1b9", "#e0d194"], lit = [];
    draw(ctx, s, 0, 0);
    return lit;
  };
  assert.equal(moon(0).length, 0);
  assert.equal(moon(0.5).length, 141);   // rows of 5, 9, 11, seven of 13, 11, 9 and 5
  assert.ok(moon(0.25).every((x) => x >= 0) && moon(0.75).every((x) => x <= 0));
});

test("the sign on the roof complains below 32 and above 85", () => {
  const sign = (temp, day = new Date(2027, 1, 10, 13)) => at(13, { temp, date: day }).sign;
  assert.equal(sign(-5), "bitter");
  assert.equal(sign(19), "bitter");
  assert.equal(sign(20), "cold");
  assert.equal(sign(31), "cold");
  assert.equal(sign(32), null);
  assert.equal(sign(85), null);
  assert.equal(sign(86), "heat");
  assert.equal(sign(95), "heat");
  assert.equal(sign(96), "scorching");
  assert.equal(sign(null), null);
  assert.equal(sign(20, new Date(2026, 11, 28, 13)), null);   // the year stays up at New Year
  const ctx = { fillRect: (x, y) => assert.ok(Number.isInteger(x) && Number.isInteger(y)), set fillStyle(v) { assert.ok(v); } };
  for (const temp of [10, 25, 90, 100]) draw(ctx, at(13, { temp }), 9, 0);
});
