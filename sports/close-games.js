// Which live games are worth turning on: late, and still close. Used by the
// "Turn it on" strip on the dashboard (dashboard/js/board.js) and Sports' Spotlight (sports/sports.js).
// The two sites deploy apart, so each has its own copy: dashboard/js/close-games.js and
// sports/close-games.js. Change both; tests/dashboard-close-games.test.mjs checks they match.
(function (root) {
  "use strict";

  // margin: the most the score can differ by. from: the period (quarter,
  // inning, half) it has to have reached.
  const FOOTBALL = { from: 4, margin: 8 };
  const QUARTERS = { from: 4, margin: 8 };
  const HOCKEY = { from: 3, margin: 1 };
  const BASEBALL = { from: 7, margin: 2 };
  const SOCCER = { from: 2, margin: 1, elapsed: 60 * 60 };
  const RULES = {
    NFL: FOOTBALL,
    NCAAF: FOOTBALL,
    NBA: QUARTERS,
    WNBA: QUARTERS,
    NCAAW: QUARTERS,
    // Men's college plays halves: the last ten minutes of the second.
    NCAAB: { from: 2, margin: 8, remaining: 10 * 60 },
    NHL: HOCKEY,
    PWHL: HOCKEY,
    MLB: BASEBALL,
    WBC: BASEBALL,
    "College Baseball": BASEBALL,
    "College Softball": { from: 5, margin: 2 },
    "EPL": SOCCER,
    "La Liga": SOCCER,
    "Bundesliga": SOCCER,
    "Serie A": SOCCER,
    "Ligue 1": SOCCER,
    "UEFA CL": SOCCER,
    "UEFA EL": SOCCER,
    "UEFA Conference League": SOCCER,
    "Concacaf Champions Cup": SOCCER,
    "World Cup": SOCCER,
    "FA Cup": SOCCER,
    "MLS": SOCCER,
    "NWSL": SOCCER,
    "USL": SOCCER,
    "USL Super League": SOCCER
  };

  // ESPN's league path ("football/nfl") to a name in RULES. Every soccer competition plays
  // by the same rule. Null for a league with none.
  const BY_KEY = {
    "football/nfl": "NFL",
    "football/college-football": "NCAAF",
    "basketball/nba": "NBA",
    "basketball/wnba": "WNBA",
    "basketball/mens-college-basketball": "NCAAB",
    "basketball/womens-college-basketball": "NCAAW",
    "hockey/nhl": "NHL",
    "baseball/mlb": "MLB"
  };
  function leagueFor(key) {
    return /^soccer\//.test(key || "") ? "World Cup" : BY_KEY[key] || null;
  }

  function margin(event) {
    const scores = (event?.competitions?.[0]?.competitors || []).map((c) => parseInt(c.score, 10));
    return scores.length === 2 && scores.every(Number.isFinite) ? Math.abs(scores[0] - scores[1]) : null;
  }

  function isClose(event, league) {
    const rule = RULES[league];
    const status = event?.status;
    if (!rule || status?.type?.state !== "in") return false;
    // A rain or weather delay is nothing to turn on.
    if (/delay|suspend/i.test(`${status.type.name} ${status.type.shortDetail}`)) return false;
    const diff = margin(event);
    const period = Number(status.period);
    if (diff === null || diff > rule.margin || !(period >= rule.from)) return false;
    // Overtime and extra innings count whatever the clock says.
    if (period > rule.from) return true;
    if (rule.remaining && !(Number(status.clock) <= rule.remaining)) return false;
    // Soccer's clock counts up, in seconds.
    if (rule.elapsed && !(Number(status.clock) >= rule.elapsed)) return false;
    return true;
  }

  // Followed teams first, then the tightest (as a share of the league's
  // margin), then the furthest along.
  function rank(a, b) {
    const tight = (g) => margin(g.event) / RULES[g.league].margin;
    const along = (g) => Number(g.event.status.period) - RULES[g.league].from;
    return Number(!!b.mine) - Number(!!a.mine) || tight(a) - tight(b) || along(b) - along(a);
  }

  // games: [{ event, league, mine }], possibly listing a game more than once.
  function pick(games) {
    const seen = new Set();
    return games.filter(({ event, league }) => {
      if (seen.has(event?.id) || !isClose(event, league)) return false;
      seen.add(event.id);
      return true;
    }).sort(rank);
  }

  const api = { RULES, leagueFor, isClose, pick };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CloseGames = api;
})(typeof self !== "undefined" ? self : this);
