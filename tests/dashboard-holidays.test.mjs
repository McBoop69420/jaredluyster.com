// Tests for the holidays on the wall dashboard's 5-day forecast (dashboard/js/holidays.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { holidayName } = createRequire(import.meta.url)("../dashboard/js/holidays.js");

function year(y) {
  const found = {};
  for (const d = new Date(y, 0, 1, 12); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
    const name = holidayName(d);
    if (name) found[`${d.getMonth() + 1}-${d.getDate()}`] = name.join(" ").replace("- ", "").trim();
  }
  return found;
}

test("2027's holidays, and no others", () => {
  assert.deepEqual(year(2027), {
    "1-1": "New Year's", "1-18": "MLK Day", "2-14": "Valentine's", "2-15": "Presidents'",
    "3-17": "St. Pat's", "3-28": "Easter", "5-1": "Derby Day", "5-9": "Mom's Day",
    "5-31": "Memorial", "6-19": "Juneteenth", "6-20": "Dad's Day", "7-4": "July 4th",
    "9-6": "Labor Day", "10-11": "Columbus", "10-31": "Halloween", "11-11": "Veterans",
    "11-25": "Thanksgiving", "12-24": "Xmas Eve", "12-25": "Xmas Day", "12-31": "New Yr Eve"
  });
});

test("Easter falls on the right Sunday", () => {
  for (const [y, date] of [[2024, "3-31"], [2025, "4-20"], [2026, "4-5"], [2028, "4-16"], [2029, "4-1"], [2030, "4-21"], [2038, "4-25"]]) {
    assert.equal(year(y)[date], "Easter", `${y}`);
  }
});
