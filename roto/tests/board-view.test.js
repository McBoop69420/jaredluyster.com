import test from "node:test";
import assert from "node:assert/strict";

import { isFiltered, moveUp, NO_FILTER, pruneQueue, toggleQueued, TurnWatch, viewBoard } from "../board-view.js";

const card = (name, colors, cmc, extra = {}) => ({ name, colors, cmc, isLand: false, isCreature: false, ...extra });
const BOARD = [
  card("Lim-D\u00fbl's Vault", ["U", "B"], 2),
  card("Llanowar Elves", ["G"], 1, { isCreature: true }),
  card("Sol Ring", [], 1),
  card("Forest", [], 0, { isLand: true }),
  card("Colossal Dreadmaw", ["G"], 6, { isCreature: true }),
  card("Mox Pearl", [], 0),
  card("Llanowar Elves", ["G"], 1, { isCreature: true }),
];
const find = (filter) => viewBoard(BOARD, { ...NO_FILTER, ...filter }).map((entry) => entry.index);

test("no filter leaves the board as dealt", () => {
  assert.deepEqual(find({}), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(isFiltered(NO_FILTER), false);
  assert.equal(isFiltered({ ...NO_FILTER, text: "  ", sort: "name" }), false, "an order is not a filter");
});

test("search ignores case, accents and punctuation, and takes words in any order", () => {
  assert.deepEqual(find({ text: "lim duls" }), [0]);
  assert.deepEqual(find({ text: "LIM-D\u00dbL'S" }), [0]);
  assert.deepEqual(find({ text: "ring sol" }), [2]);
  assert.deepEqual(find({ text: "nothing" }), []);
});

test("filters combine, and keep each card's place on the whole board", () => {
  assert.deepEqual(find({ groups: ["G"] }), [1, 4, 6]);
  assert.deepEqual(find({ groups: ["G", "M"] }), [0, 1, 4, 6]);
  assert.deepEqual(find({ groups: ["G"], cmc: "6+" }), [4]);
  assert.deepEqual(find({ type: "spell" }), [0, 2, 5]);
  assert.deepEqual(find({ type: "land" }), [3]);
  assert.deepEqual(find({ cmc: "0" }), [5], "a land has no cost to match");
});

test("sorting keeps the places too, two of a card included", () => {
  assert.deepEqual(find({ sort: "name" }), [4, 3, 0, 1, 6, 5, 2]);
  assert.deepEqual(find({ sort: "color" }), [1, 6, 4, 0, 5, 2, 3]);
  assert.deepEqual(find({ sort: "cmc" }), [3, 5, 1, 6, 2, 0, 4]);
});

test("a queue adds, removes and reorders without touching the old one", () => {
  const queue = [5, 2];
  assert.deepEqual(toggleQueued(queue, 9), [5, 2, 9]);
  assert.deepEqual(toggleQueued(queue, 5), [2]);
  assert.deepEqual(moveUp(queue, 2), [2, 5]);
  assert.deepEqual(moveUp(queue, 5), [5, 2]);
  assert.deepEqual(queue, [5, 2]);
});

test("a queued card goes when its last copy leaves the board", () => {
  assert.deepEqual(pruneQueue([5, 2, 9], [2, 5, 5]), { queue: [5, 2], gone: [9] });
});

test("a drafter is called once as their turn comes round", () => {
  const watch = new TurnWatch();
  assert.equal(watch.update(true), false, "not for a turn already under way on load");
  assert.equal(watch.update(false), false);
  assert.equal(watch.update(true), true);
  assert.equal(watch.update(true), false, "not again for the second card, or the back-to-back turn");
});
