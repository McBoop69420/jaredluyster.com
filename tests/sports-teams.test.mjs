// Tests for the data half of Sports' team pages (sports/teams.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const T = require("../sports/teams.js");
const Brief = require("../sports/brief-core.js");

const ev = (id, date, state, mine, theirs, o = {}) => ({
  id, date, timeValid: o.timeValid, seasonType: { type: o.type || 2 }, links: [{ href: "https://www.espn.com/g/" + id, rel: ["summary"] }],
  competitions: [{ status: { type: { state, name: o.name || "" } }, competitors: [
    { homeAway: "home", team: { id: "4", displayName: "Us" }, winner: o.won, score: mine == null ? undefined : { displayValue: String(mine) } },
    { homeAway: "away", team: { id: "9", displayName: "Them" }, winner: o.lost, score: theirs == null ? undefined : String(theirs) },
  ] }],
});
const g = (...a) => T.parseGame(ev(...a), "4");

test("only a league path and a numeric id are accepted from the address", () => {
  assert.deepEqual(T.parseTeamParam("football/nfl/4"), { key: "football/nfl", id: "4" });
  assert.deepEqual(T.parseTeamParam("soccer/usa.w.usl.1/131451"), { key: "soccer/usa.w.usl.1", id: "131451" });
  for (const bad of [null, "", "4", "football/nfl/", "football/nfl/4?x=1", "../../x/4", "football/nfl/4/5", "a/b/<b>"]) assert.equal(T.parseTeamParam(bad), null, bad);
});

test("results: winner flag first (shootouts), then the score; nothing for a game called off", () => {
  assert.equal(g("1", "2026-09-13T17:00Z", "post", 33, 20).result, "W");
  assert.equal(g("2", "2026-09-13T17:00Z", "post", 2, 2).result, "D");
  assert.equal(g("3", "2026-09-13T17:00Z", "post", 2, 2, { won: true }).result, "W");
  assert.equal(g("4", "2026-09-13T17:00Z", "post", 1, 1, { lost: true }).result, "L");
  assert.equal(g("5", "2026-09-13T17:00Z", "post", 0, 0, { name: "STATUS_POSTPONED" }).result, "");
  assert.equal(T.parseGame(ev("6", "2026-09-13T17:00Z", "post", 1, 0), "77"), null);
});

test("merge and split: one of each game, next first, newest result first, preseason dropped once real games exist", () => {
  const a = g("a", "2026-08-10T17:00Z", "post", 1, 0, { type: 1 }), b = g("b", "2026-09-13T17:00Z", "post", 1, 0);
  const c = g("c", "2026-09-20T17:00Z", "post", 1, 0), d = g("d", "2026-12-26T17:00Z", "pre"), e = g("e", "2027-01-03T17:00Z", "pre");
  const games = T.mergeGames([[e, b, a], null, [c, d, b]]);
  assert.deepEqual(games.map(x => x.id), ["a", "b", "c", "d", "e"]);
  const now = Date.parse("2026-12-20T18:00Z");
  const s = T.split(games, now);
  assert.equal(s.next.id, "d");
  assert.deepEqual(s.upcoming.map(x => x.id), ["e"]);
  assert.deepEqual(s.results.map(x => x.id), ["c", "b"]);
  assert.deepEqual(T.split([a], now).results.map(x => x.id), ["a"]);
  assert.equal(T.streak(s.results), "Won 2 in a row");
  const live = g("l", "2026-12-20T17:00Z", "in", 1, 1);
  assert.equal(T.split(games, Date.parse("2026-12-28T17:00Z")).next.id, "e"); // d was never closed out
  assert.equal(T.split([...games, live], now).next.id, "l");
});

test("the team list covers every team the Brief follows, by league", () => {
  const mine = Brief.LEAGUES.filter(l => !l.intl).flatMap(l => l.mine.map(name => l.key + "|" + name));
  const listed = new Set(T.TEAMS.map(t => t.key + "|" + t.name));
  assert.deepEqual(mine.filter(x => !listed.has(x)), []);
});
