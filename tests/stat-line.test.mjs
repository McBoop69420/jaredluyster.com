// Tests for sports/stat-line.js (the stat line on live basketball cards).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const SL = require("../sports/stat-line.js");
const NCAAM = "basketball/mens-college-basketball";
const NBA = "basketball/nba";

// A summary in ESPN's shape. Team 1 = Iowa (away), team 2 = Indiana (home).
function summary(o = {}) {
  const stats = (t) => Object.entries(Object.assign({
    "fieldGoalsMade-fieldGoalsAttempted": "20-44",
    "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "6-18",
    "freeThrowsMade-freeThrowsAttempted": "6-8",
    totalRebounds: "25", totalTurnovers: "8", turnoverPoints: "8",
  }, t)).map(([name, displayValue]) => ({ name, displayValue }));
  const players = (rows) => ({
    names: ["MIN", "PTS", "FG", "3PT", "FT", "REB", "AST", "TO", "STL", "BLK", "OREB", "DREB", "PF"],
    athletes: rows.map(([name, pts, starter, pf = 1, reb = 3, ast = 2]) => ({
      athlete: { shortName: name }, starter,
      stats: ["20", String(pts), "", "", "", String(reb), String(ast), "", "", "", "", "", String(pf)],
    })),
  });
  const away = o.awayPlayers || [["A. One", 10, true], ["A. Two", 10, true], ["A. Three", 10, true], ["A. Four", 10, true], ["A. Five", 6, true], ["A. Six", 6, false]];
  const home = o.homePlayers || [["H. One", 10, true], ["H. Two", 10, true], ["H. Three", 10, true], ["H. Four", 10, true], ["H. Five", 6, true], ["H. Six", 6, false]];
  return {
    header: { competitions: [{
      status: { period: o.period ?? 2, displayClock: o.clock ?? "10:00" },
      competitors: [{ id: "1", score: String(o.awayScore ?? 52) }, { id: "2", score: String(o.homeScore ?? 52) }],
    }] },
    boxscore: {
      teams: [
        { team: { id: "1", shortDisplayName: "Iowa" }, statistics: stats(o.away || {}) },
        { team: { id: "2", shortDisplayName: "Indiana" }, statistics: stats(o.home || {}) },
      ],
      players: [{ team: { id: "1" }, statistics: [players(away)] }, { team: { id: "2" }, statistics: [players(home)] }],
    },
    plays: o.plays || [],
  };
}
const score = (team, value) => ({ scoringPlay: true, scoreValue: value, team: { id: team } });

test("an ordinary game falls back to the top performer", () => {
  const s = summary({ awayPlayers: [["A. Star", 14, true, 1, 9]] });
  const line = SL.pick(s, NCAAM, null, 0);
  assert.equal(line.text, "A. Star leads with 14 pts, 9 reb");
});

test("a cold night from three stands out", () => {
  const s = summary({ away: { "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "3-24" } });
  assert.equal(SL.pick(s, NCAAM, null, 0).text, "Iowa 3-for-24 from three");
});

test("a normal shooting line does not qualify", () => {
  const { list } = SL.candidates(summary(), NCAAM);
  assert.ok(list.filter(c => c.key.startsWith("fg:")).every(c => c.score < SL.TUNING.minScore));
});

test("shooting needs a minimum sample", () => {
  const s = summary({ away: { "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "0-6" } });
  assert.ok(!SL.candidates(s, NCAAM).list.some(c => c.key === "three:1"));
});

test("a run by the trailing team is told", () => {
  const s = summary({ awayScore: 40, homeScore: 50, plays: [score("2", 2), score("1", 3), score("1", 2), score("1", 3), score("1", 2), score("1", 2)] });
  assert.equal(SL.currentRun(s).points, 12);
  assert.equal(SL.pick(s, NCAAM, null, 0).text, "Iowa on a 12-0 run");
  const eleven = summary({ awayScore: 40, homeScore: 50, plays: [score("1", 3), score("1", 3), score("1", 3), score("1", 2)] });
  assert.equal(SL.pick(eleven, NCAAM, null, 0).text, "Iowa on an 11-0 run");
});

test("a short run does not qualify", () => {
  const s = summary({ plays: [score("1", 2), score("1", 3)] });
  assert.ok(!SL.candidates(s, NCAAM).list.some(c => c.key.startsWith("run:")));
});

test("counting stats wait until enough of the game is played", () => {
  const early = summary({ period: 1, clock: "15:00", away: { totalTurnovers: "9" } });
  assert.ok(!SL.candidates(early, NCAAM).list.some(c => c.key.startsWith("to:")));
  const later = summary({ period: 2, clock: "15:00", away: { totalTurnovers: "19" } });
  assert.equal(SL.pick(later, NCAAM, null, 0).text, "Iowa: 19 turnovers");
});

test("foul trouble late in a half gets the bonus", () => {
  const s = summary({ clock: "2:30", awayPlayers: [["A. Big", 12, true, 4], ["A. Two", 10, true]] });
  const c = SL.candidates(s, NCAAM).list.find(x => x.key === "fouls:A. Big");
  assert.equal(c.text, "A. Big has 4 fouls");
  assert.equal(c.score, 1.6 + SL.TUNING.lateBonus.fouls);
});

test("NBA quarters: Q4 with 3:00 left is late, Q3 is not", () => {
  const cfg = SL.TUNING.leagues[NBA];
  assert.equal(SL.gameClock(summary({ period: 4, clock: "3:00" }), cfg).late, true);
  assert.equal(SL.gameClock(summary({ period: 3, clock: "3:00" }), cfg).late, false);
  assert.equal(SL.gameClock(summary({ period: 3, clock: "6:00" }), cfg).elapsed, 0.625);
});

test("a stale stat steps aside for the runner-up", () => {
  const s = summary({
    away: { "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "0-24" },
    home: { "freeThrowsMade-freeThrowsAttempted": "7-16" },
  });
  const first = SL.pick(s, NCAAM, null, 0);
  assert.equal(first.key, "three:1");
  assert.equal(SL.pick(s, NCAAM, { key: first.key, since: 0 }, 30 * 1000).key, "three:1");
  assert.equal(SL.pick(s, NCAAM, { key: first.key, since: 0 }, 61 * 1000).key, "ft:2");
});

test("an unknown league or empty summary gives nothing", () => {
  assert.equal(SL.pick(summary(), "football/nfl", null, 0), null);
  assert.equal(SL.pick({}, NCAAM, null, 0), null);
});
