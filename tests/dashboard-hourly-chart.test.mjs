// Tests for the wall dashboard's hourly chart (dashboard/js/hourly-chart.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { layout, hourlyChart } = createRequire(import.meta.url)("../dashboard/js/hourly-chart.js");

const forecast = (temps, chances = []) => ({
  validTimeLocal: temps.map((_, i) => `2026-12-26T${String((21 + i) % 24).padStart(2, "0")}:00`),
  temperature: temps,
  precipChance: temps.map((_, i) => chances[i] ?? 0),
});
const NIGHT = [38, 37, 37, 37, 37, 36, 36, 36, 35, 35, 35, 34, 37, 42, 47];
const SHAPES = {
  night: NIGHT,
  flat: Array(13).fill(40),
  heat: [84, 88, 93, 97, 100, 102, 103, 101, 98, 94, 90, 87, 85],
  cold: [2, 0, -2, -5, -8, -10, -11, -12, -12, -9, -4, 1, 5],
  drop: [70, 70, 69, 50, 41, 38, 37, 36, 36, 35, 35, 34, 34],
};

test("twelve hours ahead, labelled every four", () => {
  const { hours, labels } = layout(forecast(NIGHT));
  assert.equal(hours.length, 13);
  assert.deepEqual(labels.map((l) => l.hour.temp), [38, 37, 35, 37]);
  const svg = hourlyChart(forecast(NIGHT));
  for (const time of ["Now", "1 AM", "5 AM", "9 AM"]) assert.ok(svg.includes(`>${time}<`), time);
});

test("no temperature label touches the line or leaves the chart", () => {
  for (const [name, temps] of Object.entries(SHAPES)) {
    const { hours, labels, size } = layout(forecast(temps));
    for (const l of labels) {
      const top = l.y - size * 0.73;
      assert.ok(top > 34 && l.y <= 223, `${name} ${l.hour.temp} fits`);
      for (const h of hours.filter((h) => Math.abs(h.x - l.hour.x) < 59)) {
        assert.ok(h.y > l.y + 8 || h.y < top - 8, `${name} ${l.hour.temp} clear of the line`);
      }
    }
  }
});

test("bars show once rain is likely enough, with the highest chance named", () => {
  assert.equal(layout(forecast(NIGHT, [0, 5, 15])).wettest, null);
  assert.ok(hourlyChart(forecast(NIGHT)).includes("No rain or snow expected"));
  const wet = hourlyChart(forecast(NIGHT, [5, 25, 60, 85, 80, 100]));
  assert.ok(wet.includes(">100%<") && wet.includes("<rect"));
});

test("nothing is drawn without a forecast", () => {
  assert.equal(hourlyChart(null), "");
  assert.equal(hourlyChart(forecast([])), "");
});
