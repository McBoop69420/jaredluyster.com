// Tests for the wall dashboard's check for rain or snow on the radar (dashboard/js/radar-frames.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { radarPixelsShowRain } = createRequire(import.meta.url)("../dashboard/js/radar-frames.js");

const W = 180, H = 120;
function frame(wet, alpha = 255) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (const [x, y] of wet) data[(y * W + x) * 4 + 3] = alpha;
  return data;
}
const block = (x0, y0, size) => Array.from({ length: size * size }, (_, i) => [x0 + (i % size), y0 + Math.floor(i / size)]);

test("an empty radar or a few stray specks are dry", () => {
  assert.equal(radarPixelsShowRain(frame([]), W, H), false);
  assert.equal(radarPixelsShowRain(frame(block(0, 40, 4)), W, H), false);
});

test("a storm anywhere on the map is not dry", () => {
  assert.equal(radarPixelsShowRain(frame(block(5, 5, 10)), W, H), true);
});

test("the smallest shower over the home city is not dry", () => {
  assert.equal(radarPixelsShowRain(frame([[W / 2, H / 2]]), W, H), true);
});

test("echoes too faint to see are dry, even overhead", () => {
  assert.equal(radarPixelsShowRain(frame(block(80, 50, 20), 60), W, H), false);
});
