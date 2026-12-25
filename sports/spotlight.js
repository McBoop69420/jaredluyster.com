/* Sports — which games go in Spotlight on the Games page. DOM-free; tested in
 * tests/sports-spotlight.test.mjs. Takes sports.js's parsed games ({ g, label }).
 *   1. my teams, whenever they're live
 *   2. live games that are late and close (close-games.js, shared with the dashboard)
 *   3. an unranked college team beating a ranked one in the second half
 *   4. big games while live: the postseason, bowls, finals, two ranked college teams
 *   5. my teams, from an hour before they start
 */
(function (root) {
  "use strict";
  const Close = typeof module === "object" && module.exports ? require("./close-games.js") : root.CloseGames;

  const MAX = 10;
  const SOON_MS = 60 * 60 * 1000;
  // Most notes only name an early-season event ("CBS Sports Classic"), so match the ones that matter.
  const BIG_NOTE = /champion|final|playoff|\bbowl\b|\bcup\b/i;
  // The period a second half starts in.
  const SECOND_HALF = { "football/college-football": 3, "basketball/womens-college-basketball": 3, "basketball/mens-college-basketball": 2 };

  function isUpset(g) {
    const from = SECOND_HALF[g.leagueKey];
    if (!from || g.state !== "in" || !(g.period >= from) || !g.away.rank === !g.home.rank) return false;
    const ranked = g.away.rank ? g.away : g.home, other = ranked === g.away ? g.home : g.away;
    return Number(other.score) > Number(ranked.score);
  }

  const isBig = g => g.state === "in" && (!!g.isPostseason || BIG_NOTE.test(g.stakes || "") || !!(g.away.rank && g.home.rank));

  // A late start stays up for an hour; after that ESPN has likely lost track of it.
  const isSoon = (g, now) => g.state === "pre" && !g.timeTBD && g.kickoffMs != null && Math.abs(g.kickoffMs - now) <= SOON_MS;

  // entries: [{ g, label }]. Returns { games, more }: up to MAX in order, and how many were left out.
  // My teams are never left out.
  function pick(entries, now) {
    const byId = new Map(entries.map(e => [e.g.eventId, e]));
    const all = [...byId.values()];
    const close = Close.pick(all.map(e => ({ event: e.g.raw, league: Close.leagueFor(e.g.leagueKey), mine: e.g.isMyGame })))
      .map(c => c.event.id);
    const out = new Set();
    const add = list => list.forEach(e => out.add(e));
    const closeFirst = (a, b) => (close.indexOf(b.g.eventId) >= 0) - (close.indexOf(a.g.eventId) >= 0);
    add(all.filter(e => e.g.isMyGame && e.g.state === "in").sort(closeFirst));
    add(close.map(id => byId.get(id)));
    add(all.filter(e => isUpset(e.g)));
    // Two ranked teams: best pair first. Postseason games have no pair to compare, so they lead.
    const pair = e => (e.g.isPostseason || BIG_NOTE.test(e.g.stakes || "") ? 0 : e.g.away.rank + e.g.home.rank);
    add(all.filter(e => isBig(e.g)).sort((a, b) => pair(a) - pair(b)));
    add(all.filter(e => e.g.isMyGame && isSoon(e.g, now)).sort((a, b) => a.g.kickoffMs - b.g.kickoffMs));

    const list = [...out];
    let room = Math.max(0, MAX - list.filter(e => e.g.isMyGame).length);
    const games = list.filter(e => e.g.isMyGame || room-- > 0);
    return { games, more: list.length - games.length };
  }

  const api = { MAX, isUpset, isBig, isSoon, pick };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Spotlight = api;
})(typeof self !== "undefined" ? self : this);
