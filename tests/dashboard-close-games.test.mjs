// Tests for which live games the wall dashboard pins as close (dashboard/js/close-games.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { isClose, leagueFor, pick } = createRequire(import.meta.url)("../dashboard/js/close-games.js");

const game = (away, home, period, clock = 0, state = "in", id = "1", detail = "") => ({
  id,
  status: { period, clock, type: { state, shortDetail: detail } },
  competitions: [{ competitors: [{ score: String(away) }, { score: String(home) }] }],
});

test("a game has to be both late and close", () => {
  assert.equal(isClose(game(20, 24, 4), "NFL"), true);
  assert.equal(isClose(game(20, 24, 3), "NFL"), false);
  assert.equal(isClose(game(10, 24, 4), "NFL"), false);
  assert.equal(isClose(game(2, 3, 3), "NHL"), true);
  assert.equal(isClose(game(1, 3, 3), "NHL"), false);
  assert.equal(isClose(game(4, 5, 7), "MLB"), true);
});

test("only live games, and not delayed ones", () => {
  assert.equal(isClose(game(20, 21, 4, 0, "post"), "NFL"), false);
  assert.equal(isClose(game(4, 5, 8, 0, "in", "1", "Rain Delay"), "MLB"), false);
});

test("clocks: college halves count down, soccer counts up, overtime always counts", () => {
  assert.equal(isClose(game(60, 62, 2, 700), "NCAAB"), false);
  assert.equal(isClose(game(60, 62, 2, 500), "NCAAB"), true);
  assert.equal(isClose(game(70, 70, 3, 300), "NCAAB"), true);
  assert.equal(isClose(game(1, 1, 2, 50 * 60), "EPL"), false);
  assert.equal(isClose(game(1, 1, 2, 75 * 60), "EPL"), true);
});

test("followed teams first, then the tightest, each game once", () => {
  const wide = { event: game(20, 27, 4, 0, "in", "wide"), league: "NFL" };
  const tied = { event: game(21, 21, 4, 0, "in", "tied"), league: "NFL" };
  const mine = { event: game(14, 21, 4, 0, "in", "mine"), league: "NFL", mine: true };
  assert.deepEqual(pick([wide, tied, mine, tied]).map((g) => g.event.id), ["mine", "tied", "wide"]);
});

test("ESPN league paths find their rule", () => {
  assert.equal(leagueFor("football/nfl"), "NFL");
  assert.equal(leagueFor("basketball/mens-college-basketball"), "NCAAB");
  assert.equal(isClose(game(1, 1, 2, 75 * 60), leagueFor("soccer/mex.1")), true);
  assert.equal(leagueFor("golf/pga"), null);
  assert.equal(isClose(game(1, 1, 9), leagueFor("golf/pga")), false);
});

test("Sports and the dashboard use the same rules file", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../sports/close-games.js"), read("../dashboard/js/close-games.js"));
});
