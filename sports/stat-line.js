/* The one stat line on a live basketball card: whatever stands out most
 * against a normal game. A team shooting 5-for-22 from three is interesting;
 * a team shooting 45% is not.
 *
 * Works from ESPN's game summary (the same response the card already fetches
 * for its latest plays), so it costs no extra requests:
 *   1. build candidates from the box score and play-by-play,
 *   2. score each on how far it sits from a normal game,
 *   3. drop stats without enough sample to mean anything,
 *   4. boost runs and foul trouble late in a half,
 *   5. show the best, stepping aside for the runner-up if it's gone stale,
 *   6. fall back to the top performer so the line is never empty.
 * It tells the story of the game, not just the leader's: a cold-shooting or
 * surging trailing team qualifies the same as the team in front.
 *
 * Every number worth tuning is in TUNING below.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StatLine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TUNING = {
    // A stat must score at least this to beat the plain top-performer line.
    minScore: 1.5,
    // After this long on the same stat, the runner-up gets a turn (if it qualifies).
    staleMs: 60 * 1000,
    // "Late in a half": this many minutes or fewer left in a half-ending period.
    lateMinutes: 4,
    lateBonus: { run: 0.3, fouls: 0.5 },
    // Minimum samples before a stat can qualify.
    minAttempts: { fg: 20, three: 8, ft: 8 },
    minElapsed: 0.25,          // share of regulation played before counting stats qualify
    minRun: 8,                 // unanswered points before a run qualifies
    runScale: { base: 6, per: 2.5 },          // score = (run - base) / per
    trailingRunBonus: 0.4,     // a run by the trailing team is the better story
    lowTurnoverDamp: 0.7,      // "only 2 turnovers" is less of a story than 15
    scorer: { minPoints: 15, shareBonusAt: 0.4, shareBonus: 0.5, spread: 6 },
    // Fixed baselines by league. Season averages per team would be better later.
    leagues: {
      "basketball/nba": { fg: 0.47, three: 0.36, ft: 0.78, turnovers: 14, scorer: 26, foulOut: 6, periods: 4, minutes: 12 },
      "basketball/wnba": { fg: 0.44, three: 0.34, ft: 0.80, turnovers: 14, scorer: 22, foulOut: 6, periods: 4, minutes: 10 },
      "basketball/mens-college-basketball": { fg: 0.44, three: 0.34, ft: 0.71, turnovers: 12, scorer: 22, foulOut: 5, periods: 2, minutes: 20 },
      "basketball/womens-college-basketball": { fg: 0.41, three: 0.31, ft: 0.71, turnovers: 15, scorer: 20, foulOut: 5, periods: 4, minutes: 10 },
    },
  };

  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  function madeAtt(v) {
    const m = /^(\d+)-(\d+)$/.exec(String(v || ""));
    return m ? { made: Number(m[1]), att: Number(m[2]) } : null;
  }
  // Binomial z-score: how many standard errors a shooting rate sits from normal.
  function rateZ(made, att, base) {
    return (made / att - base) / Math.sqrt(base * (1 - base) / att);
  }

  // How much of regulation is gone (0..1), and whether it's late in a half.
  function gameClock(summary, cfg) {
    const comp = summary && summary.header && summary.header.competitions && summary.header.competitions[0];
    const st = comp && comp.status;
    const period = num(st && st.period) || 0;
    const m = /^(\d+):(\d+)/.exec((st && st.displayClock) || "");
    const left = m ? Number(m[1]) + Number(m[2]) / 60 : null;
    if (!period) return { elapsed: 0, late: false };
    if (period > cfg.periods) return { elapsed: 1, late: left != null && left <= TUNING.lateMinutes };
    const played = (period - 1) * cfg.minutes + (left == null ? 0 : cfg.minutes - left);
    const halfEnding = cfg.periods === 2 || period % 2 === 0;
    return {
      elapsed: Math.min(1, played / (cfg.periods * cfg.minutes)),
      late: halfEnding && left != null && left <= TUNING.lateMinutes,
    };
  }

  function teamsFrom(summary) {
    const box = summary && summary.boxscore;
    if (!box || !Array.isArray(box.teams) || box.teams.length !== 2) return null;
    const teams = box.teams.map(t => {
      const stat = {};
      (t.statistics || []).forEach(s => { stat[s.name] = s.displayValue; });
      return {
        id: String(t.team && t.team.id),
        name: (t.team && (t.team.shortDisplayName || t.team.displayName)) || "",
        stat,
        players: [],
        score: 0,
      };
    });
    (box.players || []).forEach(p => {
      const team = teams.find(t => t.id === String(p.team && p.team.id));
      const block = p.statistics && p.statistics[0];
      if (!team || !block) return;
      const names = block.names || block.labels || [];
      const at = key => names.indexOf(key);
      (block.athletes || []).forEach(a => {
        const s = a.stats || [];
        if (!s.length) return;
        team.players.push({
          name: (a.athlete && (a.athlete.shortName || a.athlete.displayName)) || "",
          starter: !!a.starter,
          pts: num(s[at("PTS")]) || 0,
          reb: num(s[at("REB")]) || 0,
          ast: num(s[at("AST")]) || 0,
          pf: num(s[at("PF")]) || 0,
        });
      });
    });
    const comp = summary.header && summary.header.competitions && summary.header.competitions[0];
    (comp && comp.competitors || []).forEach(c => {
      const team = teams.find(t => t.id === String(c.id || (c.team && c.team.id)));
      if (team) team.score = num(c.score) || 0;
    });
    return teams;
  }

  // Unanswered points by one team, counting back from the latest score.
  function currentRun(summary) {
    const plays = (summary && Array.isArray(summary.plays)) ? summary.plays : [];
    let teamId = null, points = 0;
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      if (!p || !p.scoringPlay) continue;
      const id = p.team && p.team.id != null ? String(p.team.id) : null;
      const value = num(p.scoreValue) || 0;
      if (!id || !value) continue;
      if (teamId == null) teamId = id;
      if (id !== teamId) break;
      points += value;
    }
    return teamId ? { teamId, points } : null;
  }

  function candidates(summary, leagueKey) {
    const cfg = TUNING.leagues[leagueKey];
    const teams = teamsFrom(summary);
    if (!cfg || !teams) return { list: [], teams: null };
    const clock = gameClock(summary, cfg);
    const list = [];
    const add = (key, score, text) => { if (Number.isFinite(score)) list.push({ key, score, text }); };
    const [a, b] = teams;

    teams.forEach(t => {
      const other = t === a ? b : a;
      // Shooting: binomial z against the league's normal rate.
      [["fg", "fieldGoalsMade-fieldGoalsAttempted", s => s.made + "-for-" + s.att + " (" + Math.round(100 * s.made / s.att) + "%) from the field"],
       ["three", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", s => s.made + "-for-" + s.att + " from three"],
       ["ft", "freeThrowsMade-freeThrowsAttempted", s => s.made + "-for-" + s.att + " at the line"]]
        .forEach(([kind, field, words]) => {
          const s = madeAtt(t.stat[field]);
          if (!s || s.att < TUNING.minAttempts[kind]) return;
          add(kind + ":" + t.id, Math.abs(rateZ(s.made, s.att, cfg[kind])), t.name + " " + words(s));
        });

      // Turnovers against the pace of a normal game.
      const to = num(t.stat.totalTurnovers != null ? t.stat.totalTurnovers : t.stat.turnovers);
      if (to != null && clock.elapsed >= TUNING.minElapsed) {
        const expected = cfg.turnovers * clock.elapsed;
        const z = (to - expected) / Math.sqrt(expected);
        add("to:" + t.id, z > 0 ? z : -z * TUNING.lowTurnoverDamp,
          z > 0 ? t.name + ": " + to + " turnovers" : t.name + ": just " + to + " turnover" + (to === 1 ? "" : "s"));
      }

      // Top scorer: on pace well past a big night, more so if carrying the team.
      const top = t.players.slice().sort((x, y) => y.pts - x.pts)[0];
      if (top && top.pts >= TUNING.scorer.minPoints && clock.elapsed >= TUNING.minElapsed) {
        const pace = top.pts / clock.elapsed;
        const share = t.score ? top.pts / t.score : 0;
        add("scorer:" + top.name, (pace - cfg.scorer) / TUNING.scorer.spread + (share >= TUNING.scorer.shareBonusAt ? TUNING.scorer.shareBonus : 0),
          top.name + " has " + top.pts + (t.score ? " of " + t.name + "'s " + t.score : ""));
      }

      // Foul trouble: one short of fouling out, or three in the first half.
      t.players.forEach(p => {
        const firstHalf = clock.elapsed < 0.5;
        const trouble = p.pf >= cfg.foulOut - 1 ? 1.6 : (firstHalf && p.pf >= cfg.foulOut - 2) ? 1.3 : 0;
        if (!trouble || (!p.starter && p.pts < 8)) return;
        add("fouls:" + p.name, trouble + (clock.late ? TUNING.lateBonus.fouls : 0), p.name + " has " + p.pf + " fouls");
      });

      // Head-to-head margins only need telling from the side that's ahead.
      if (t !== a) return;
      [["reb", "totalRebounds", 20, (x, y, d) => (d > 0 ? x : y).name + " +" + Math.abs(d) + " on the boards"],
       ["pot", "turnoverPoints", 10, (x, y, d) => {
         const lead = d > 0 ? x : y, trail = d > 0 ? y : x;
         return lead.name + " " + num(lead.stat.turnoverPoints) + "-" + num(trail.stat.turnoverPoints) + " in points off turnovers";
       }]].forEach(([kind, field, minTotal, words]) => {
        const x = num(a.stat[field]), y = num(b.stat[field]);
        if (x == null || y == null || x + y < minTotal) return;
        add(kind, Math.abs(x - y) / Math.sqrt(x + y), words(a, b, x - y));
      });
      const bench = team => team.players.filter(p => !p.starter).reduce((s, p) => s + p.pts, 0);
      if (a.players.some(p => p.starter) && b.players.some(p => p.starter)) {
        const x = bench(a), y = bench(b);
        if (x + y >= 15) {
          const lead = x >= y ? a : b, trail = lead === a ? b : a;
          add("bench", Math.abs(x - y) / Math.sqrt(x + y + 4),
            lead.name + " bench outscoring " + trail.name + "'s " + Math.max(x, y) + "-" + Math.min(x, y));
        }
      }
    });

    // The current run.
    const run = currentRun(summary);
    if (run && run.points >= TUNING.minRun) {
      const team = teams.find(t => t.id === run.teamId);
      const other = team === a ? b : a;
      if (team) {
        const trailing = team.score < other.score;
        add("run:" + team.id, (run.points - TUNING.runScale.base) / TUNING.runScale.per +
          (clock.late ? TUNING.lateBonus.run : 0) + (trailing ? TUNING.trailingRunBonus : 0),
          team.name + " on " + (/^(8|11|18|8\d)$/.test(String(run.points)) ? "an " : "a ") + run.points + "-0 run");
      }
    }

    list.sort((x, y) => y.score - x.score);
    return { list, teams };
  }

  // The plain line: the game's top performer.
  function fallback(teams) {
    if (!teams) return null;
    const all = teams.reduce((acc, t) => acc.concat(t.players), []);
    const top = all.sort((x, y) => (y.pts - x.pts) || (y.reb - x.reb))[0];
    if (!top || !top.pts) return null;
    const extra = top.reb >= top.ast ? (top.reb ? ", " + top.reb + " reb" : "") : ", " + top.ast + " ast";
    return { key: "top:" + top.name, score: 0, text: top.name + " leads with " + top.pts + " pts" + extra };
  }

  // previous: { key, since } of the line already showing on this card, if any.
  function pick(summary, leagueKey, previous, now) {
    const { list, teams } = candidates(summary, leagueKey);
    const qualified = list.filter(c => c.score >= TUNING.minScore);
    let chosen = qualified[0] || null;
    const stale = previous && previous.key && now - previous.since >= TUNING.staleMs;
    if (chosen && stale && chosen.key === previous.key && qualified[1]) chosen = qualified[1];
    return chosen || fallback(teams);
  }

  return { TUNING, pick, candidates, currentRun, gameClock, rateZ };
});
