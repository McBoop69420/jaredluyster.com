// Tests for the UK breaks, midterms and finals on the calendar (calendar/uk-dates.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { RUNS, events } = createRequire(import.meta.url)("../calendar/uk-dates.js");

test("the dates are the Rebuild page's", () => {
  const html = readFileSync(new URL("../rebuild/index.html", import.meta.url), "utf8");
  const years = new Function(html.match(/const YEARS = \[[\s\S]*?\n\s*\];/)[0] + " return YEARS;")();
  const iso = ([y, m, d]) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const kind = (title) => /midterms|finals/.exec(title)?.[0] || "break";
  const theirs = years.flatMap((y) => [
    ...["midterms", "finals"].flatMap((k) => [y[k].fall, y[k].spring].map(([a, b]) => [iso(a), iso(b), k])),
    ...y.breaks.map((b) => [iso(b.a), iso(b.b), "break"]),
  ]).filter(([, end]) => end >= RUNS[0][0]).sort();
  assert.deepEqual(RUNS.map(([a, b, title]) => [a, b, kind(title)]).sort(), theirs);
});

test("a run has an event on every day, and one lead", () => {
  const finals = events("2027-01-01").filter((e) => e.title === "UK finals" && e.date < "2027-06-01");
  assert.deepEqual(finals.map((e) => [e.date, e.lead, e.through]), [
    ["2027-05-03", true, "2027-05-06"], ["2027-05-04", false, ""], ["2027-05-05", false, ""], ["2027-05-06", false, ""]]);
});

test("partway through, the lead is today", () => {
  const on = (today) => events(today).filter((e) => e.date < "2027-03-31").map((e) => [e.date, e.lead, e.through]);
  assert.deepEqual(on("2027-03-19"), [["2027-03-19", true, "2027-03-20"], ["2027-03-20", false, ""]]);
  assert.deepEqual(on("2027-03-20"), [["2027-03-20", true, ""]]);
  assert.deepEqual(on("2027-03-21"), []);
});
