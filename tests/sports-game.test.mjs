// Tests for the data half of Sports' game page (sports/game.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../sports/game.js");

const team = (id, homeAway, score, lines, o = {}) => ({ id, homeAway, score, linescores: lines.map(displayValue => ({ displayValue })),
  team: { id, displayName: "Team " + id, abbreviation: "T" + id }, ...o });
const data = (state, away, home, o = {}) => ({ format: { regulation: { periods: o.reg || 4 } }, ...o,
  header: { competitions: [{ date: "2026-12-20T18:00Z", status: { type: { state, name: o.name || "", description: o.name || "" } }, broadcasts: (o.tv || []).map(shortName => ({ media: { shortName } })), competitors: [home, away] }] } });

test("only a league path and a numeric id are accepted from the address", () => {
  assert.deepEqual(G.parseGameParam("football/nfl/401873145"), { key: "football/nfl", id: "401873145" });
  for (const bad of [null, "", "401873145", "football/nfl/", "football/nfl/4?x=1", "../../x/4", "a/b/<b>"]) assert.equal(G.parseGameParam(bad), null, bad);
});

test("line scores: overtime, a ninth not batted, shootouts, and none for soccer", () => {
  const ot = G.parseHeader(data("post", team("1", "away", "20", ["7", "0", "3", "7", "3"]), team("2", "home", "17", ["0", "7", "3", "7", "0"])));
  assert.equal(ot.away.id, "1");
  assert.deepEqual(G.lineScore(ot, "football/nfl"), { cols: ["1", "2", "3", "4", "OT", "T"], rows: [["7", "0", "3", "7", "3", "20"], ["0", "7", "3", "7", "0", "17"]], totalAt: 5 });
  const nine = Array(9).fill("0");
  const mlb = G.lineScore(G.parseHeader(data("post", team("1", "away", "0", nine, { hits: 3, errors: 1 }), team("2", "home", "2", nine.slice(1), { hits: 6, errors: 0 }), { reg: 9 })), "baseball/mlb");
  assert.deepEqual(mlb.cols.slice(-4), ["9", "R", "H", "E"]);
  assert.deepEqual(mlb.rows[1].slice(-4), ["x", "2", "6", "0"]);
  const so = G.lineScore(G.parseHeader(data("post", team("1", "away", "3", ["1", "1", "0", "0", "1"]), team("2", "home", "2", ["0", "1", "1", "0", "0"]), { reg: 3 })), "hockey/nhl");
  assert.deepEqual(so.cols, ["1", "2", "3", "OT", "SO", "T"]);
  assert.equal(G.lineScore(ot, "soccer/eng.1"), null);
});

test("soccer moments keep goals, cards and subs, and leave out shootout kicks", () => {
  const ev = (type, scoringPlay, names, o) => ({ type: { text: type }, scoringPlay, clock: { displayValue: "9'" }, team: { id: "1" }, participants: names.map(displayName => ({ athlete: { displayName } })), ...o });
  const t = G.timeline({ keyEvents: [ev("Kickoff", false, []), ev("Goal - Header", true, ["A", "B"]), ev("Own Goal", true, ["C"]), ev("Yellow Card", false, ["D"]), ev("Substitution", false, ["E", "F"]), ev("Penalty - Scored", true, ["G"], { shootout: true })] });
  assert.deepEqual(t.map(x => [x.kind, x.text, x.extra]), [["goal", "A", "Assist: B"], ["goal", "C", "Own goal"], ["yellow", "D", ""], ["sub", "E", "For F"]]);
});

test("stats line up by name, away first, and players who sat out are listed apart", () => {
  const stat = (name, displayValue) => ({ name, label: name, displayValue });
  const boxscore = { teams: [{ homeAway: "home", team: { id: "2" }, statistics: [stat("b", "4"), stat("a", "3")] }, { homeAway: "away", team: { id: "1" }, statistics: [stat("a", "1"), stat("b", "2")] }],
    players: ["2", "1"].map(id => ({ team: { id }, statistics: [{ labels: ["MIN", "PTS"], totals: ["", "9"], athletes: [{ athlete: { displayName: "P" }, stats: ["30", "9"] }, { athlete: { displayName: "Q" }, didNotPlay: true, stats: [] }] }] })) };
  assert.deepEqual(G.teamStats({ boxscore }), [{ label: "a", away: "1", home: "3" }, { label: "b", away: "2", home: "4" }]);
  const p = G.playerStats({ boxscore });
  assert.deepEqual(p.map(x => x.teamId), ["1", "2"]);
  assert.deepEqual([p[0].groups[0].rows[0].cells, p[0].groups[0].totals, p[0].groups[0].out], [["30", "9"], ["", "9"], ["Q"]]);
});

test("watch links are for football that isn't over, and never ESPN", () => {
  const g = (state, tv) => G.parseHeader(data(state, team("1", "away", "", []), team("2", "home", "", []), { tv }));
  assert.equal(G.watchOn(g("pre", ["CBS"]), "football/nfl").name, "Paramount+");
  assert.equal(G.watchOn(g("pre", ["ESPN"]), "football/nfl"), null);
  assert.equal(G.watchOn(g("post", ["CBS"]), "football/nfl"), null);
});

test("no page on Sports links to ESPN", () => {
  for (const f of ["sports.js", "brief.js", "brief-core.js", "teams.js", "game.js"]) {
    const s = readFileSync(new URL("../sports/" + f, import.meta.url), "utf8");
    assert.doesNotMatch(s, /www\.espn\.com|\.links\b/, f);
  }
});
