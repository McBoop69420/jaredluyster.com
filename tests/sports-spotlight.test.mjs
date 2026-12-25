// Tests for which games Sports puts in Spotlight (sports/spotlight.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const S = createRequire(import.meta.url)("../sports/spotlight.js");
const NOW = Date.parse("2026-12-25T18:00Z");

let n = 0;
function game(o = {}) {
  const g = { eventId: String(++n), leagueKey: "basketball/nba", state: "in", period: 1, isMyGame: false, isPostseason: false, stakes: null, timeTBD: false, kickoffMs: NOW, a: 50, h: 80, ...o };
  g.away = { rank: o.ar || null, score: String(g.a) };
  g.home = { rank: o.hr || null, score: String(g.h) };
  g.raw = { id: g.eventId, status: { period: g.period, clock: 60, type: { state: g.state, name: "", shortDetail: "" } }, competitions: [{ competitors: [{ score: g.away.score }, { score: g.home.score }] }] };
  return { g, label: "" };
}
const shows = (o, now = NOW) => S.pick([game(o)], now).games.length === 1;
const CFB = "football/college-football", MCBB = "basketball/mens-college-basketball";

test("an ordinary live game needs to be late and close", () => {
  assert.equal(shows({}), false);
  assert.equal(shows({ period: 4, a: 78 }), true);
  assert.equal(shows({ period: 1, a: 78 }), false);
});

test("my teams: any live game, or within an hour of the start, but not finished or a time to be decided", () => {
  const mine = o => shows({ isMyGame: true, ...o });
  assert.equal(mine({}), true);
  assert.equal(mine({ state: "pre", kickoffMs: NOW + 59 * 60000 }), true);
  assert.equal(mine({ state: "pre", kickoffMs: NOW + 61 * 60000 }), false);
  assert.equal(mine({ state: "pre", kickoffMs: NOW + 60000, timeTBD: true }), false);
  assert.equal(mine({ state: "post" }), false);
  assert.equal(shows({ state: "pre", kickoffMs: NOW + 60000 }), false);
});

test("big games count only while live; an early-season event's name isn't enough", () => {
  assert.equal(shows({ isPostseason: true }), true);
  assert.equal(shows({ isPostseason: true, state: "pre" }), false);
  assert.equal(shows({ leagueKey: CFB, stakes: "Liberty Mutual Music City Bowl" }), true);
  assert.equal(shows({ leagueKey: MCBB, stakes: "CBS Sports Classic" }), false);
  assert.equal(shows({ leagueKey: MCBB, ar: 3, hr: 20 }), true);
  assert.equal(shows({ leagueKey: MCBB, ar: 3 }), false);
});

test("upsets: unranked beating ranked, second half only", () => {
  assert.equal(shows({ leagueKey: MCBB, ar: 5, period: 2, a: 40, h: 60 }), true);
  assert.equal(shows({ leagueKey: MCBB, ar: 5, period: 1, a: 40, h: 60 }), false);
  assert.equal(shows({ leagueKey: MCBB, hr: 5, period: 2, a: 40, h: 60 }), false);
  assert.equal(shows({ leagueKey: CFB, hr: 5, period: 2, a: 30, h: 3 }), false);
  assert.equal(shows({ leagueKey: CFB, hr: 5, period: 3, a: 30, h: 3 }), true);
});

test("order, no repeats, and the limit never drops my teams", () => {
  const soon = game({ isMyGame: true, state: "pre", kickoffMs: NOW + 60000 });
  const big = game({ isPostseason: true }), close = game({ period: 4, a: 79 });
  const upset = game({ leagueKey: MCBB, ar: 5, period: 2, a: 40, h: 60 });
  const mine = game({ isMyGame: true }), mineClose = game({ isMyGame: true, period: 4, a: 78, isPostseason: true });
  assert.deepEqual(S.pick([soon, big, upset, close, mine, mineClose, close], NOW).games, [mineClose, mine, close, upset, big, soon]);
  const full = S.pick([...Array.from({ length: 12 }, () => game({ isPostseason: true })), soon], NOW);
  assert.equal(full.games.length, S.MAX);
  assert.equal(full.games.at(-1), soon);
  assert.equal(full.more, 3);
});
