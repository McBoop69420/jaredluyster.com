/* Sports — live scoreboards + standings
 * Fetches ESPN's public JSON (CORS-enabled) directly from the browser.
 * No backend; no redeploy needed to update data. Scoreboard comes from
 * site.api.espn.com; standings are loaded separately (non-blocking) with a
 * fallback between the CDN and the main host so a slow/hung endpoint can
 * never freeze the page.
 */
(function () {
  "use strict";

  // ---- Leagues I follow -------------------------------------------------
  // key = ESPN sport/league path. standings = preferred block type
  // (division for baseball/football, overall for soccer). null = skip.
  // playoffPoolMode + implicationZones drive the Spotlight "playoff/qualification
  // implications" boost (see playoffImplicationDistance below):
  //   confFromDiv = MLB/NFL/NHL: wild-card races span every division in a
  //     conference, so the pool is AL/NL or AFC/NFC, not each division alone.
  //   confDirect  = MLS/USL: conference is the top level already (no division
  //     layer beneath it).
  //   whole       = single league-wide table (WNBA/NWSL/Liga MX, and every
  //     top-flight soccer league here).
  // implicationZones: { count, fromTop } — fromTop:true counts down from 1st
  // (playoff/continental-qualification cutoff), fromTop:false counts up from
  // last place (relegation cutoff). Liga MX suspended promotion/relegation
  // through the 2026-27 season, so it uses a playoff cutoff like the US
  // leagues, not a relegation zone. Verified 2026-27 season formats; the
  // continental-qualification zones below are rounded to a stable whole-zone
  // count (covers UCL+UEL+UECL together) rather than tracking the exact
  // competition split, which shifts most seasons on UEFA coefficient swing
  // spots.
  // spotlightRankBoost: a Top-25 team playing (see `ranked` on the parsed
  // game) rates a college game higher in Spotlight, but rank is never
  // required — an unranked live game qualifies the same as any other
  // league's. Ranked games win ties in the sort and are kept first when the
  // live-only sub-caps overflow (college sports have far more teams playing
  // at once than any pro league — 100+ FBS/D-I games some Saturdays). A
  // ranked team also qualifies a game pre-game (within the window) and once
  // it's final, the way a marquee club does for soccer.
  // spotlightRank: how a league is ordered against every other league in
  // Spotlight when more than one qualifies at the same tier (live, or
  // followed-team, etc. — see SPOTLIGHT_RANK and the entries.sort() call in
  // renderSpotlight). Lower sorts first. Left off a league (undefined) falls
  // back to SPOTLIGHT_RANK.SOCCER.
  // scoreboardQuery: query string for this league's ESPN scoreboard fetch
  // (default "limit=1000"). Without `groups`, ESPN's college football
  // scoreboard returns only a ~16-25 game "featured" subset for the week —
  // weeknight games and most unranked ones never appear at all. groups=80
  // is all of FBS; it needs limit=500, because limit=1000 silently truncates
  // to 25 (both verified against the live endpoint). College basketball has
  // the same trap (17 of 132 D-I men's games on a February Saturday);
  // groups=50 is all of Division I there.
  // slowLiveRefresh: leave this league out of the 5s live-score loop; it
  // still updates every SCORE_DISCOVERY_REFRESH_MS (30s) with the full
  // refresh. For college basketball's full D-I feeds, which run ~2.5 MB of
  // JSON each (~190 KB gzipped) on a busy Saturday — re-downloading and
  // parsing both every 5s was ~4 MB/min per open tab.
  // spotlightExempt: this league's games are never cut by a Spotlight sub-cap
  // or by MAX_SPOTLIGHT_GAMES — see the `mine` exemption in renderSpotlight.
  // Only NFL has this today: a full Sunday slate should always show in full,
  // never lose a slot to a tighter soccer scoreline or a crowded budget.
  // spotlightPregame: every game in this league counts once it's within
  // PREGAME_SPOTLIGHT_WINDOW_MS of kickoff, no other reason needed. Other
  // leagues' plain games only count once live; NFL has so few games (and
  // early-season standings too thin for implications) that a primetime
  // kickoff an hour out is worth the slot on its own.
  // bracket: once this league's scoreboard is showing postseason games, the
  // standings table is swapped for a playoff bracket (see loadBracket). Only
  // set on leagues whose playoffs decide the champion — the European leagues'
  // relegation/conference-league playoffs are a footnote to a table that
  // still matters, so they keep their standings. After the final, through
  // the offseason, the finished bracket and the standings show together.
  // season: the league's typical season, first game through the final
  // (playoffs included), as ["MM-DD", "MM-DD"] pairs reused every year — a
  // pair that ends earlier in the year than it starts runs into the next
  // year. Liga MX has two (Apertura, Clausura). The "All" board orders
  // leagues by how far along they are (see seasonProgress): ESPN's own season
  // dates are placeholders (every European league reads Jun 1 → Jun 1) and
  // its game calendars stop short of the playoffs for several leagues, so
  // these are set by hand. Approximate is fine — this only drives ordering.
  // competitions: this "league" is really several ESPN leagues merged into
  // one board section/filter chip (see fetchCompetitionGames) — its `key` is
  // then a synthetic id, never fetched. Only International uses it: national
  // teams play across a dozen ESPN competitions that each run a few weeks a
  // year, and a chip per competition would mostly be empty.
  // Labels go on each game card, so they have to stand on their own.
  // standings "conference": one table per conference (NBA), no division
  // layer — seeding and the play-in run on the conference table alone.
  // standingsCurrentSeason: ask ESPN for its current season (no `season`
  // param) before falling back to SEASON. The NBA names a season by the year
  // it ends (2026-27 is 2027), so `season=<this year>` would show last
  // season's final table all autumn. The NHL does the same.
  const SPOTLIGHT_RANK = { NFL: 10, COLLEGE: 20, SOCCER: 30, NBA: 40, WNBA: 40, NHL: 40, MLB: 50 };
  // Order below is deliberate, not declaration-convenience: leagues with a
  // followed team come first (roughly by prominence — MLB/NFL, then
  // international/domestic pro, then college, then the smaller domestic
  // leagues), then every other league grouped by sport. The filter button
  // row and the "All" board are both ordered by what's on right now (see
  // relevanceScore); this order only breaks ties.
  const LEAGUES = [
    { key: "baseball/mlb",    label: "MLB",              myTeams: ["Cincinnati Reds"],          standings: "division",
      playoffPoolMode: "confFromDiv", implicationZones: [{ count: 6, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.MLB, bracket: true, season: [["03-26", "11-01"]] },
    { key: "football/nfl",    label: "NFL",              myTeams: ["Cincinnati Bengals"],       standings: "division",
      playoffPoolMode: "confFromDiv", implicationZones: [{ count: 7, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.NFL, spotlightExempt: true, spotlightPregame: true, bracket: true, season: [["09-05", "02-10"]] },
    { key: "soccer/eng.1",    label: "Premier League",   myTeams: ["Liverpool", "Arsenal"],    standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 6, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-15", "05-25"]] },
    { key: "soccer/usa.1",    label: "MLS",              myTeams: ["FC Cincinnati"],            standings: "overall",
      playoffPoolMode: "confDirect", implicationZones: [{ count: 9, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.SOCCER, bracket: true, season: [["02-21", "12-07"]] },
    { key: "football/college-football", label: "NCAAF",  myTeams: ["Kentucky Wildcats", "Louisville Cardinals"], standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRankBoost: true, spotlightRank: SPOTLIGHT_RANK.COLLEGE,
      scoreboardQuery: "groups=80&limit=500", season: [["08-23", "01-20"]] },
    { key: "basketball/mens-college-basketball", label: "NCAAM", myTeams: ["Kentucky Wildcats", "Louisville Cardinals"], standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRankBoost: true, spotlightRank: SPOTLIGHT_RANK.COLLEGE,
      scoreboardQuery: "groups=50&limit=500", slowLiveRefresh: true, season: [["11-03", "04-07"]] },
    { key: "basketball/womens-college-basketball", label: "NCAAW", myTeams: ["Kentucky Wildcats", "Louisville Cardinals"], standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRankBoost: true, spotlightRank: SPOTLIGHT_RANK.COLLEGE,
      scoreboardQuery: "groups=50&limit=500", slowLiveRefresh: true, season: [["11-03", "04-06"]] },
    { key: "soccer/usa.nwsl", label: "NWSL",             myTeams: ["Racing Louisville FC"],     standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 8, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.SOCCER, bracket: true, season: [["03-13", "11-22"]] },
    { key: "soccer/usa.usl.1", label: "USL Championship", myTeams: ["Lexington SC"],             standings: "overall",
      playoffPoolMode: "confDirect", implicationZones: [{ count: 8, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.SOCCER, bracket: true, season: [["03-07", "11-22"]] },
    // Women's side of Lexington SC. Playoff format isn't wired up, so no
    // playoff-implication zones (playoffPoolMode null) — just scores + table.
    { key: "soccer/usa.w.usl.1", label: "USL Super League", myTeams: ["Lexington SC"],         standings: "overall",
      playoffPoolMode: null, implicationZones: [], spotlightRank: SPOTLIGHT_RANK.SOCCER, bracket: true, season: [["08-15", "05-31"]] },
    { key: "soccer/esp.1",    label: "La Liga",          myTeams: ["Athletic Club"],            standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 6, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-15", "05-25"]] },
    // National teams, men's and women's (ESPN names both "United States").
    // Listed in the order their games appear on the board. Keys verified
    // against the live endpoint 2026-10-03; a dormant tournament still
    // answers with its last match, which the window in
    // fetchCompetitionGames drops.
    { key: "soccer/international", label: "International", myTeams: ["United States"],      standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRank: SPOTLIGHT_RANK.SOCCER,
      competitions: [
        { key: "soccer/fifa.world",              label: "World Cup" },
        { key: "soccer/fifa.wwc",                label: "Women's World Cup" },
        { key: "soccer/fifa.olympics",           label: "Olympics" },
        { key: "soccer/fifa.w.olympics",         label: "Women's Olympics" },
        { key: "soccer/fifa.worldq.concacaf",    label: "WC Qualifying · Concacaf" },
        { key: "soccer/fifa.worldq.uefa",        label: "WC Qualifying · UEFA" },
        { key: "soccer/fifa.worldq.conmebol",    label: "WC Qualifying · CONMEBOL" },
        { key: "soccer/fifa.wworldq.uefa",       label: "Women's WC Qualifying · UEFA" },
        { key: "soccer/concacaf.gold",           label: "Gold Cup" },
        { key: "soccer/concacaf.w.gold",         label: "W Gold Cup" },
        { key: "soccer/concacaf.womens.championship", label: "Concacaf W Championship" },
        { key: "soccer/concacaf.nations.league", label: "Concacaf Nations League" },
        { key: "soccer/conmebol.america",        label: "Copa América" },
        { key: "soccer/uefa.euro",               label: "Euro" },
        { key: "soccer/uefa.weuro",              label: "Women's Euro" },
        { key: "soccer/uefa.euroq",              label: "Euro Qualifying" },
        { key: "soccer/uefa.nations",            label: "UEFA Nations League" },
        { key: "soccer/uefa.w.nations",          label: "Women's Nations League" },
        { key: "soccer/fifa.friendly",           label: "Int'l Friendly" },
        { key: "soccer/fifa.friendly.w",         label: "Women's Int'l Friendly" },
      ] },
    { key: "soccer/mex.1",    label: "Liga MX",          myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 8, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.SOCCER, bracket: true, season: [["07-10", "12-15"], ["01-09", "05-25"]] },
    { key: "soccer/ger.1",    label: "Bundesliga",       myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 6, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-22", "05-27"]] },
    { key: "soccer/ita.1",    label: "Serie A",          myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 6, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-22", "05-31"]] },
    { key: "soccer/fra.1",    label: "Ligue 1",          myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 5, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-15", "05-27"]] },
    { key: "soccer/uefa.champions", label: "UCL",         myTeams: [],                           standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["09-15", "05-31"]] },
    { key: "soccer/uefa.europa",    label: "UEL",         myTeams: [],                           standings: null,
      playoffPoolMode: null, implicationZones: [], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["09-22", "05-21"]] },
    { key: "soccer/ned.1",    label: "Eredivisie",       myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 4, fromTop: true }, { count: 3, fromTop: false }], spotlightRank: SPOTLIGHT_RANK.SOCCER, season: [["08-08", "05-25"]] },
    // Two cutoffs per conference: 6th (straight into the playoffs) and 10th
    // (into the play-in).
    { key: "basketball/nba",  label: "NBA",              myTeams: ["San Antonio Spurs"],                          standings: "conference", standingsCurrentSeason: true,
      playoffPoolMode: "confDirect", implicationZones: [{ count: 6, fromTop: true }, { count: 10, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.NBA, bracket: true, season: [["10-20", "06-20"]] },
    { key: "basketball/wnba", label: "WNBA",             myTeams: [],                           standings: "overall",
      playoffPoolMode: "whole", implicationZones: [{ count: 8, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.WNBA, bracket: true, season: [["05-15", "10-25"]] },
    // Eight per conference make it: the top three in each division plus two
    // wild cards, pooled by conference the way MLB's are.
    { key: "hockey/nhl",      label: "NHL",              myTeams: [],                           standings: "division", standingsCurrentSeason: true,
      playoffPoolMode: "confFromDiv", implicationZones: [{ count: 8, fromTop: true }], spotlightRank: SPOTLIGHT_RANK.NHL, bracket: true, season: [["10-07", "06-20"]] },
  ];

  // Substring patterns (lowercased) marking "my" teams, so we catch
  // display-name variants (e.g. "Lexington SC" vs "Lexington Sporting Club").
  const MY_PATTERNS = [
    "cincinnati reds", "fc cincinnati", "racing louisville", "lexington",
    "liverpool", "arsenal", "cincinnati bengals", "kentucky wildcats", "louisville cardinals",
    "san antonio spurs",
    "athletic club", // Athletic Bilbao — ESPN's displayName is "Athletic Club", not "Bilbao"
    "united states", // USMNT/USWNT — no club or youth side fetched here contains it
  ].map(s => s.toLowerCase());

  const LIVE_SCORE_REFRESH_MS = 5 * 1000;       // current live games: near pitch-by-pitch
  const SCORE_DISCOVERY_REFRESH_MS = 30 * 1000; // discover newly started games
  const STANDINGS_REFRESH_MS = 5 * 60 * 1000;   // standings do not need pitch-level polling
  const STANDINGS_TIMEOUT = 6000;               // give up on a hung standings host
  const MAX_SPOTLIGHT_GAMES = 10;               // cap Spotlight so a big slate doesn't flood it
  // Standings-implication games (rule 3) are the volatile one — how many
  // qualify swings with how bunched the standings happen to be that week, not
  // with how much is actually happening today. Sub-cap them separately so a
  // tight-race week can't crowd out everything else in the overall budget;
  // when there's overflow, keep the tightest races (see
  // playoffImplicationDistance) rather than whichever came first in league order.
  const MAX_IMPLICATION_SPOTLIGHT_GAMES = 4;
  // Ranked-team-only games (a Top-25 college team playing, not live/stakes/
  // implication) can also flood a busy Saturday — sub-cap and keep the
  // marquee-est matchups by combined rank (see rankScore).
  const MAX_RANKED_SPOTLIGHT_GAMES = 4;
  // Marquee-club-only soccer games (see MARQUEE_CLUBS) — sub-cap the same
  // way; when there's overflow, keep the games with the most marquee clubs
  // involved (two > one), then the closest scores among equal marquee counts.
  const MAX_MARQUEE_SPOTLIGHT_GAMES = 4;
  // Plain live games (in progress, no other qualifying reason — not a
  // followed team, not stakes, not a ranked/implication matchup) rank ahead
  // of followed teams' non-live games, but a busy live slate — several
  // soccer leagues all kicking off around the same time — can otherwise fill
  // the entire overall budget with games from leagues nobody follows and push
  // every followed team off Spotlight outright. Sub-cap them the same way,
  // keeping the closest scores (most competitive right now) when there's
  // overflow (ranked college games first — see spotlightRankBoost). NFL and
  // NCAAF each have their own separate budget below.
  const MAX_LIVE_ONLY_SPOTLIGHT_GAMES = 4;
  // Live college football gets its own budget instead of sharing the one
  // above: Saturdays run a full slate of simultaneous games, and a shared
  // cap with soccer's own Saturday slate meant close soccer scorelines could
  // crowd every CFB game out of Spotlight entirely. Overflow keeps ranked
  // matchups first (by combined rank), then the closest scores.
  const MAX_NCAAF_LIVE_ONLY_SPOTLIGHT_GAMES = 4;
  // NFL games are exempt from every sub-cap and from MAX_SPOTLIGHT_GAMES
  // itself (see the isMyGame-style exemption below) — the NFL is the one
  // league that should never lose a Spotlight slot to a soccer scoreline or
  // a crowded budget, so a full Sunday slate always shows in full.
  // How far ahead of kickoff a not-yet-started game starts counting as
  // Spotlight-worthy at all — regardless of which reason (followed team,
  // stakes, ranked, implication) it would otherwise qualify under. A game
  // still hours out is just schedule noise, no matter how marquee it is.
  const PREGAME_SPOTLIGHT_WINDOW_MS = 60 * 60 * 1000;
  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
  const ESPN_CDN = "https://cdn.site.api.espn.com/apis/site/v2/sports/";
  // Standings live on the /apis/v2/ path (NOT /apis/site/v2/) and need a season.
  // Structure: top-level `children[]` are league/conference nodes, each with a
  // `standings.entries` list. Verified working against baseball/mlb + soccer.
  const ESPN_STAND = "https://site.api.espn.com/apis/v2/sports/";
  const SEASON = new Date().getFullYear();
  // The league filter is shared across the separate Games (/) and Betting
  // (/betting/) pages via localStorage, so picking MLB on one carries over
  // to the other on the next page load — each is its own static page/full
  // navigation, so there's no in-memory state to share directly.
  const FILTER_STORAGE_KEY = "sportsActiveFilter";

  let activeFilter = "all";
  let liveTimer = null;
  let discoveryTimer = null;
  let standingsTimer = null;
  let valueTimer = null;
  let scoresRefreshInFlight = false;
  // A full refresh that arrives while another refresh holds the lock runs
  // when that one finishes rather than being dropped. The 5s live timer and
  // the 30s discovery timer fire on the same tick every 30s, the live one
  // first, so without this discovery never ran while any game was live.
  let fullRefreshPending = false;
  let valueScreen = null;          // { games: [...], fetchedAt } for today (ET)
  let valueScreenLoading = false;
  let nflOdds = null;               // { games: [...], fetchedAt } — market only, no model
  let nflOddsLoading = false;
  let nflOddsPicks = null;          // Map "AWAY@HOME" (ESPN abbrs) -> Expert Picks summary for that game
  const nflOddsOpen = new Set();    // NFL Odds rows whose expert list is expanded
  let teamCtx = null;               // { date, rows, nextDate } — soft-factor tracker, no model
  let teamCtxLoading = false;
  // The Spotlight "more from your teams" cycling card: followed-team games
  // that don't hold their own Spotlight slot (finished today, or still more
  // than an hour from kickoff) rotate through this one slot instead of
  // disappearing entirely. Index/timer live at module scope because
  // renderSpotlight() rebuilds the whole grid on every data refresh — the
  // rotation has to survive that, not reset to the first game each time.
  let spotlightCycleGames = [];
  let spotlightCycleIndex = 0;
  let spotlightCycleTimer = null;
  const SPOTLIGHT_CYCLE_INTERVAL_MS = 5000;
  const SPOTLIGHT_CYCLE_FADE_MS = 220; // must match .spotlight-cycle's transition-duration in sports.css
  const gamesByLeague = new Map();
  // league key -> when its games were last fetched. A league the board isn't
  // showing stops refreshing, so its games soon say nothing about right now.
  const gamesFetchedAt = new Map();
  function storeGames(key, games) {
    gamesByLeague.set(key, games);
    gamesFetchedAt.set(key, Date.now());
  }
  // Raw ESPN events from each league's latest scoreboard fetch — the bracket
  // overlays these on its (slower-refreshing) month-by-month postseason
  // fetch so a game that just went final updates its series right away.
  const rawEventsByLeague = new Map();
  const postseasonEventsByLeague = new Map();
  // "leagueKey|YYYYMM" or "leagueKey|YYYYMMDD" -> events, only for periods
  // entirely in the past (those games can't change any more).
  const postseasonPeriodCache = new Map();
  const detailedBoxScoreCache = new Map();
  const openDetailedBoxScores = new Set();

  // ---- Small DOM helpers ------------------------------------------------
  const $ = (sel, root) => (root || document).querySelector(sel);
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function isMyTeam(name) {
    if (!name) return false;
    const n = name.toLowerCase();
    return MY_PATTERNS.some(p => n.indexOf(p) !== -1);
  }
  // Traditional big clubs across the soccer leagues above — ESPN has no
  // rivalry/marquee signal to draw on (no curatedRank for soccer, and
  // broadcast/notes data is too inconsistent — e.g. a real Manchester derby
  // and an ordinary midtable fixture can carry the same or even opposite
  // broadcast prominence). This is a hand-curated stand-in for "this game
  // draws a crowd regardless of the table," the soccer equivalent of
  // spotlightRankBoost's Top-25 check for college sports. Exact ESPN
  // displayName spellings verified against each league's /teams endpoint
  // (e.g. Internazionale, not "Inter Milan"; Ajax Amsterdam, not "Ajax").
  const MARQUEE_CLUBS = [
    "manchester united", "manchester city", "liverpool", "arsenal", "chelsea", "tottenham hotspur",
    "real madrid", "barcelona", "atlético madrid",
    "bayern munich", "borussia dortmund",
    "juventus", "internazionale", "ac milan", "napoli",
    "paris saint-germain", "marseille",
    "ajax amsterdam", "psv eindhoven", "feyenoord rotterdam",
  ].map(s => s.toLowerCase());
  // The national-team equivalent, matched exactly rather than as a substring
  // like the clubs above — "england" would otherwise catch New England
  // Revolution.
  const MARQUEE_NATIONS = new Set([
    "argentina", "brazil", "france", "england", "spain", "germany",
    "portugal", "netherlands", "italy", "mexico",
  ]);
  function isMarqueeClub(name) {
    if (!name) return false;
    const n = name.toLowerCase();
    return MARQUEE_NATIONS.has(n) || MARQUEE_CLUBS.some(p => n.indexOf(p) !== -1);
  }

  // ---- Team identification ---------------------------------------------
  function teamLogo(c) { return (c && c.team && c.team.logo) || null; }
  function standingsTeamLogo(team) {
    if (!team) return null;
    const logos = Array.isArray(team.logos) ? team.logos : [];
    const preferred = logos.find(logo => Array.isArray(logo.rel) && logo.rel.includes("default"));
    return (preferred && preferred.href) || (logos[0] && logos[0].href) || team.logo || null;
  }
  function teamAbbr(c) {
    const t = c && c.team;
    if (!t) return "?";
    return t.abbreviation || t.shortDisplayName || (t.displayName || "?").slice(0, 3).toUpperCase();
  }
  function monogram(abbr) { return String(abbr || "?").slice(0, 3).toUpperCase(); }

  function inningOrdinal(period) {
    const n = Number(period) || 0;
    const mod100 = n % 100;
    const suffix = mod100 >= 11 && mod100 <= 13
      ? "th"
      : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
    return n + suffix;
  }

  function formatGameStatus(status, state, startTime, leagueKey) {
    const type = (status && status.type) || {};
    if (state === "pre") {
      const exceptional = /POSTPONED|DELAYED|SUSPENDED|CANCELED|CANCELLED/.test(type.name || "");
      return exceptional ? (type.shortDetail || type.description || startTime) : startTime;
    }
    if (state === "post") return type.shortDetail || type.description || "Final";

    if (leagueKey === "baseball/mlb") {
      return type.shortDetail || type.detail
        || (status.period ? inningOrdinal(status.period) + " Inning" : "In Progress");
    }
    // Hockey: ESPN's own detail names intermissions, OT and the shootout,
    // which a bare "0:00 • P2" or "P4" can't.
    if (leagueKey === "hockey/nhl" && type.shortDetail) return type.shortDetail;

    const clock = status.displayClock || "";
    const period = status.period || 0;
    return (clock + (period ? " • P" + period : "")).trim()
      || type.shortDetail || type.detail || "In Progress";
  }

  // The line under a live football score. ESPN clears possession (and the
  // down and distance with it) whenever nobody has a snap coming — after a
  // score, on a kickoff, during a timeout, between quarters — but always keeps
  // the last play, so those gaps say what just happened instead of going
  // blank. Never guesses who has the ball: the marker on the team name only
  // appears when ESPN names a team.
  // Where the ball is, as yards from the away team's goal line (0) to the home
  // team's (100): the away side is drawn on the left, like on the card. possessionText
  // is the spot as ESPN words it ("MIA 40", "50"). `fd` is the first-down marker,
  // or null when it isn't a down-and-distance snap (kickoff, PAT).
  function fieldPosition(situation, possId, competitors) {
    const spot = String(situation.possessionText || "").trim();
    const away = competitors.find(c => c.homeAway === "away");
    const home = competitors.find(c => c.homeAway === "home");
    const poss = competitors.find(c => String((c.team && c.team.id) || c.id) === String(possId));
    if (!away || !home || !poss) return null;
    let pos = null;
    const m = /^([A-Za-z0-9&.\-]+)\s+(\d{1,2})$/.exec(spot);
    if (m) {
      const n = Number(m[2]);
      if (n >= 1 && n <= 50) {
        if (m[1] === away.team.abbreviation) pos = n;
        else if (m[1] === home.team.abbreviation) pos = 100 - n;
      }
    } else if (/^(50|midfield)$/i.test(spot)) pos = 50;
    if (pos == null) return null;
    const dir = poss === away ? 1 : -1;
    const dist = Number(situation.distance);
    const fd = Number.isFinite(dist) && dist > 0 && situation.down > 0
      ? Math.max(0, Math.min(100, pos + dir * dist)) : null;
    return { pos, dir, fd, away: teamAbbr(away), home: teamAbbr(home), logo: teamLogo(poss), offense: teamAbbr(poss) };
  }

  function fieldHtml(f) {
    // 120-yard scale: 10-yard end zones either side of the 100-yard field.
    const x = yd => ((yd + 10) / 120 * 100).toFixed(2) + "%";
    const ticks = [];
    for (let yd = 0; yd <= 100; yd += 10) {
      const label = yd === 0 || yd === 100 ? "G" : String(yd <= 50 ? yd : 100 - yd);
      ticks.push('<span class="field-tick" style="left:' + x(yd) + '">' + label + '</span>');
    }
    return '<div class="field-wrap"><div class="field" role="img" aria-label="Ball on the ' + (f.pos === 50 ? "50" : f.pos < 50 ? f.away + " " + f.pos : f.home + " " + (100 - f.pos)) + '">' +
      '<span class="field-ez field-ez--l">' + esc(f.away) + '</span><span class="field-ez field-ez--r">' + esc(f.home) + '</span>' +
      // The yards still to gain, shaded.
      (f.fd != null ? '<span class="field-gain" style="left:' + x(Math.min(f.pos, f.fd)) + ';width:' + (Math.abs(f.fd - f.pos) / 120 * 100).toFixed(2) + '%"></span>' : '') +
      (f.fd != null ? '<span class="field-fd" style="left:' + x(f.fd) + '"></span>' : '') +
      '<span class="field-los" style="left:' + x(f.pos) + '"></span>' +
      '<span class="field-spot" style="left:' + x(f.pos) + '"></span>' +
      '<span class="field-ball field-ball--' + (f.dir > 0 ? "r" : "l") + (f.logo ? " field-ball--logo" : "") + '" style="left:' + x(f.pos) + '">' +
        (f.logo ? '<img src="' + esc(f.logo) + '" alt="' + esc(f.offense) + ' has the ball">' : "") + '</span></div>' +
      '<div class="field-ticks">' + ticks.join("") + '</div></div>';
  }

  function parseFootballSituation(situation, possId, status, competitors) {
    const typeName = ((status && status.type) || {}).name || "";
    if (!situation || typeName === "STATUS_HALFTIME" || typeName === "STATUS_END_PERIOD") return null;
    const abbrById = id => {
      const c = competitors.find(x => String((x.team && x.team.id) || x.id) === String(id));
      return c ? teamAbbr(c) : null;
    };
    if (possId) {
      const spot = situation.possessionText;
      const text = situation.shortDownDistanceText
        ? situation.shortDownDistanceText + (spot ? " · " + spot : "")
        : situation.downDistanceText;
      // The card's blue strip: who has it, down and distance, and the spot.
      const who = abbrById(possId);
      const strip = situation.downDistanceText ? (who ? who + " ball · " : "") + situation.downDistanceText : text;
      return text ? {
        text, strip, redZone: !!situation.isRedZone, field: fieldPosition(situation, possId, competitors),
      } : null;
    }
    const play = situation.lastPlay;
    const type = play && play.type && play.type.text;
    if (!type) return null;
    if (/^End (Period|of Half)/i.test(type)) {
      return { text: String(play.text || type).replace(/\.$/, "") };
    }
    // A score: say who scored, what kind, and who kicks off next (the scorer, except
    // after a safety, where the team scored on kicks). A touchdown is followed by the
    // extra point or two-point try, so it says that instead.
    const scorer = play.team && play.team.id != null ? abbrById(play.team.id) : null;
    if (scorer) {
      const other = competitors.map(teamAbbr).find(a => a !== scorer) || null;
      const yds = /(\d+)\s*(?:-|\s)?yards?/i.exec(String(play.text || ""));
      let what = null, next = scorer + " kicking off";
      if (/touchdown/i.test(type)) {
        const kind = type.replace(/touchdown/i, "").replace(/\s+/g, " ").trim().toLowerCase();
        what = (kind ? kind + " " : "") + "touchdown";
        next = "extra point next";
      } else if (/field goal good/i.test(type)) {
        what = (yds ? yds[1] + "-yd " : "") + "field goal";
      } else if (/(extra point|point after).*good/i.test(type)) {
        what = "extra point good";
      } else if (/two.?point/i.test(type) && Number(play.scoreValue) > 0) {
        what = "two-point conversion good";
      } else if (/safety/i.test(type)) {
        what = "safety";
        next = other ? other + " kicking off" : "free kick next";
      }
      if (what) return { text: scorer + " " + what + " · " + next };
    }
    const label = type.charAt(0) + type.slice(1).toLowerCase();
    // A kickoff's team is ambiguous (kicking or receiving side), so it gets
    // the receiving team's spot instead, when ESPN already has one.
    if (/kickoff/i.test(type)) {
      return { text: situation.downDistanceText ? label + " · " + situation.downDistanceText : label };
    }
    const abbr = play.team && play.team.id != null ? abbrById(play.team.id) : null;
    return { text: abbr ? abbr + " · " + label : label };
  }

  function parseBaseballSituation(comp, state, leagueKey) {
    if (leagueKey !== "baseball/mlb" || state !== "in" || !comp || !comp.situation) return null;
    const situation = comp.situation;
    const athleteName = role => {
      const athlete = role && role.athlete;
      return athlete ? (athlete.shortName || athlete.displayName || athlete.fullName || "") : "";
    };
    const occupied = [];
    if (situation.onFirst) occupied.push("1st");
    if (situation.onSecond) occupied.push("2nd");
    if (situation.onThird) occupied.push("3rd");
    const numberOrZero = value => Number.isFinite(Number(value)) ? Number(value) : 0;

    return {
      batter: athleteName(situation.batter),
      pitcher: athleteName(situation.pitcher),
      balls: numberOrZero(situation.balls),
      strikes: numberOrZero(situation.strikes),
      outs: numberOrZero(situation.outs),
      onFirst: !!situation.onFirst,
      onSecond: !!situation.onSecond,
      onThird: !!situation.onThird,
      basesText: occupied.length === 3 ? "Bases loaded" : occupied.length ? occupied.join(" & ") : "Bases empty",
      countText: numberOrZero(situation.balls) + "–" + numberOrZero(situation.strikes),
    };
  }

  function parseBaseballLineScore(comp, state, leagueKey) {
    if (leagueKey !== "baseball/mlb" || state !== "post" || !comp) return null;
    const competitors = comp.competitors || [];
    const away = competitors.find(c => c.homeAway === "away");
    const home = competitors.find(c => c.homeAway === "home");
    if (!away || !home) return null;

    const innings = [...new Set([...(away.linescores || []), ...(home.linescores || [])]
      .map(line => Number(line.period)).filter(Number.isFinite))].sort((a, b) => a - b);
    if (!innings.length) return null;

    const statValue = (competitor, abbreviation) => {
      const stat = (competitor.statistics || []).find(item =>
        String(item.abbreviation || "").toUpperCase() === abbreviation);
      return stat && stat.displayValue != null ? String(stat.displayValue) : "—";
    };
    const row = competitor => {
      const byInning = new Map((competitor.linescores || []).map(line => [Number(line.period), line]));
      return {
        abbreviation: (competitor.team && competitor.team.abbreviation) || "TEAM",
        inningRuns: innings.map(inning => {
          const line = byInning.get(inning);
          if (!line) return "—";
          if (line.displayValue != null) return String(line.displayValue);
          return line.value != null ? String(line.value) : "—";
        }),
        runs: competitor.score != null ? String(competitor.score) : statValue(competitor, "R"),
        hits: statValue(competitor, "H"),
        errors: statValue(competitor, "E"),
      };
    };

    return { innings, away: row(away), home: row(home) };
  }

  function parseDetailedBoxScore(summary) {
    const teamPlayers = summary && summary.boxscore && summary.boxscore.players;
    if (!Array.isArray(teamPlayers) || !teamPlayers.length) return null;
    const fields = {
      batting: [
        ["atBats", "AB"], ["runs", "R"], ["hits", "H"],
        ["RBIs", "RBI"], ["walks", "BB"], ["strikeouts", "K"],
      ],
      pitching: [
        ["fullInnings.partInnings", "IP"], ["hits", "H"], ["runs", "R"],
        ["earnedRuns", "ER"], ["walks", "BB"], ["strikeouts", "K"],
      ],
    };
    const statTable = (groups, type) => {
      const fieldList = fields[type];
      const group = (groups || []).find(item => item.type === type);
      if (!group) return { columns: fieldList.map(field => field[1]), rows: [], totals: fieldList.map(() => "—") };
      const keys = group.keys || [];
      const valuesFor = stats => fieldList.map(([key]) => {
        const index = keys.indexOf(key);
        const value = index >= 0 && stats ? stats[index] : null;
        return value == null || value === "" ? "—" : String(value);
      });
      return {
        columns: fieldList.map(field => field[1]),
        rows: (group.athletes || []).filter(row => Array.isArray(row.stats)).map(row => {
          const athlete = row.athlete || {};
          return {
            name: athlete.shortName || athlete.displayName || athlete.fullName || "Player",
            position: (row.position && row.position.abbreviation) || "",
            values: valuesFor(row.stats),
          };
        }),
        totals: valuesFor(group.totals || []),
      };
    };
    const teams = teamPlayers.map(item => {
      const team = item.team || {};
      return {
        abbreviation: team.abbreviation || "TEAM",
        name: team.displayName || team.shortDisplayName || team.abbreviation || "Team",
        batting: statTable(item.statistics, "batting"),
        pitching: statTable(item.statistics, "pitching"),
      };
    });
    return teams.length ? { teams } : null;
  }

  async function fetchDetailedBoxScore(eventId) {
    if (!eventId) return null;
    if (detailedBoxScoreCache.has(eventId)) return detailedBoxScoreCache.get(eventId);
    const pending = (async () => {
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8000);
        const url = ESPN + "baseball/mlb/summary?event=" + encodeURIComponent(eventId);
        const response = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        clearTimeout(timeout);
        if (!response.ok) return null;
        return parseDetailedBoxScore(await response.json());
      } catch (e) {
        return null;
      }
    })();
    detailedBoxScoreCache.set(eventId, pending);
    const result = await pending;
    if (!result) detailedBoxScoreCache.delete(eventId);
    return result;
  }

  // ---- Where to watch (mirrors the calendar subdomain's same logic) -----
  // ESPN's own Gamecast page for this event — an official, legal source for
  // where/how to watch (broadcast network, streaming partner) rather than us
  // guessing or linking to any particular streaming service ourselves. ESPN
  // tags this same page differently depending on state, verified directly
  // against the API: "summary" for pre/post games, "live" (sometimes also
  // "gamecast") for in-progress ones — missing "live" would silently drop
  // the link for exactly the games where watching it matters most.
  function gameLinkUrl(ev) {
    const links = Array.isArray(ev.links) ? ev.links : [];
    const l = links.find(x => x && typeof x.href === "string" && /^https?:\/\//.test(x.href) &&
      Array.isArray(x.rel) && !x.rel.includes("app") &&
      (x.rel.includes("summary") || x.rel.includes("live") || x.rel.includes("gamecast")));
    return l ? l.href : null;
  }

  function broadcastNetworks(comp) {
    const bc = Array.isArray(comp.broadcasts) ? comp.broadcasts : [];
    const names = [];
    bc.forEach(b => {
      if (Array.isArray(b.names)) names.push(...b.names);
      else if (b.media && b.media.shortName) names.push(b.media.shortName);
    });
    return names.map(n => String(n || "").trim().toUpperCase()).filter(Boolean);
  }

  // Where a given broadcast network's own live stream actually lives —
  // verified directly (not guessed) against each site: FOX/FS1/FS2/BTN are
  // all bundled into the FOX One app, CBS/CBSSN into Paramount+, the ESPN
  // family (incl. conference networks ESPN produces) into ESPN's watch hub.
  const WATCH_LINK_BY_NETWORK = {
    FOX: "https://www.foxone.com/", FS1: "https://www.foxone.com/",
    FS2: "https://www.foxone.com/", BTN: "https://www.foxone.com/",
    CBS: "https://www.paramountplus.com/live-tv/", CBSSN: "https://www.paramountplus.com/live-tv/",
    ABC: "https://abc.com/watch-live",
    ESPN: "https://www.espn.com/watch/", ESPN2: "https://www.espn.com/watch/",
    ESPNU: "https://www.espn.com/watch/", ESPNEWS: "https://www.espn.com/watch/",
    "ESPN+": "https://www.espn.com/watch/",
    SECN: "https://www.espn.com/watch/", "SECN+": "https://www.espn.com/watch/",
    "SEC NETWORK": "https://www.espn.com/watch/",
    ACCN: "https://www.espn.com/watch/", ACCNX: "https://www.espn.com/watch/",
    "ACC NETWORK": "https://www.espn.com/watch/",
    "LONGHORN NETWORK": "https://www.espn.com/watch/",
    NBC: "https://www.peacocktv.com/channels/nbc-local",
    PEACOCK: "https://www.peacocktv.com/channels/nbc-local",
  };

  // Only for the leagues asked for so far: NFL sticks to exactly the two
  // services actually named (FOX One / Paramount+) rather than assuming
  // every NFL broadcaster should get mapped; NCAAF is fully general since
  // it airs across far more networks. Everything else keeps falling back
  // to gameLinkUrl()'s ESPN Gamecast page.
  function watchLinkFor(label, comp) {
    const networks = broadcastNetworks(comp);
    if (label === "NFL") {
      if (networks.includes("FOX")) return WATCH_LINK_BY_NETWORK.FOX;
      if (networks.includes("CBS")) return WATCH_LINK_BY_NETWORK.CBS;
      return null;
    }
    if (label === "NCAAF") {
      const hit = networks.find(n => WATCH_LINK_BY_NETWORK[n]);
      return hit ? WATCH_LINK_BY_NETWORK[hit] : null;
    }
    return null;
  }

  const MLB_STATS_TEAM_ID = 113; // Cincinnati Reds — MLB Stats API's own id, distinct from ESPN's "17"
  // date (YYYY-MM-DD, ET) -> gamePk. Cached indefinitely (a date's gamePk
  // never changes) so the 5s live-score poll doesn't re-hit MLB's API.
  const mlbGamePkCache = new Map();

  // MLB.tv is the actual place to watch regardless of the (often regional/
  // blacked-out) network ESPN reports, but linking straight to a specific
  // game's web player needs MLB's own gamePk, which ESPN doesn't carry —
  // hence this separate lookup against MLB's public Stats API, same as the
  // calendar subdomain.
  async function fetchMlbGamePks(dates) {
    const missing = dates.filter(d => !mlbGamePkCache.has(d));
    if (!missing.length) return;
    const minDate = missing.reduce((a, b) => (a < b ? a : b));
    const maxDate = missing.reduce((a, b) => (a > b ? a : b));
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      const url = "https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=" + MLB_STATS_TEAM_ID +
        "&startDate=" + minDate + "&endDate=" + maxDate;
      const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timeout);
      if (!res.ok) return;
      const data = await res.json();
      (data.dates || []).forEach(d => {
        (d.games || []).forEach(g => { if (g.gamePk) mlbGamePkCache.set(d.date, g.gamePk); });
      });
    } catch (e) { /* ESPN Gamecast fallback still applies */ }
  }

  // ---- Basketball: the last few plays on a live card -------------------
  // The scoreboard only carries the single latest play, so these come from
  // each game's own summary feed. That's a request per game (and a full D-I
  // slate can have dozens live), so only cards on or near the screen are
  // fetched. Substitutions are skipped: they arrive in bunches and would
  // push every real event off the card.
  const RECENT_PLAYS_SHOWN = 3;
  const RECENT_PLAYS_REFRESH_MS = 10 * 1000;
  const RECENT_PLAYS_TICK_MS = 2 * 1000;
  const recentPlaysCache = new Map(); // eventId -> { plays, fetchedAt, pending }

  function parseRecentPlays(summary) {
    const plays = (summary && Array.isArray(summary.plays)) ? summary.plays : [];
    const recent = [];
    for (let i = plays.length - 1; i >= 0 && recent.length < RECENT_PLAYS_SHOWN; i--) {
      const p = plays[i];
      if (!p || !p.text || /substitution/i.test((p.type && p.type.text) || "")) continue;
      recent.push({
        clock: (p.clock && p.clock.displayValue) || "",
        teamId: p.team && p.team.id != null ? String(p.team.id) : null,
        text: String(p.text).replace(/\.$/, ""),
        scoring: !!p.scoringPlay,
      });
    }
    return recent; // newest first
  }

  // Always RECENT_PLAYS_SHOWN rows, blank until filled, so the card doesn't
  // change height as plays come in.
  function paintRecentPlays(list, plays) {
    const teams = JSON.parse(list.dataset.teams);
    const rows = [];
    for (let i = 0; i < RECENT_PLAYS_SHOWN; i++) {
      const p = plays[i];
      if (!p) { rows.push('<li class="play">&nbsp;</li>'); continue; }
      const team = teams[p.teamId];
      const mark = !team ? "" : team.logo
        ? '<img src="' + esc(team.logo) + '" alt="' + esc(team.abbr) + '">'
        : esc(team.abbr);
      rows.push('<li class="play' + (p.scoring ? " play--score" : "") + '">' +
        '<span class="play-clock">' + esc(p.clock) + '</span>' +
        '<span class="play-team">' + mark + '</span>' +
        '<span class="play-text" title="' + esc(p.text) + '">' + esc(p.text) + '</span></li>');
    }
    const html = rows.join("");
    if (list.paintedHtml !== html) { list.innerHTML = html; list.paintedHtml = html; }
  }

  function recentPlaysList(g) {
    const list = el("ol", "recent-plays");
    list.setAttribute("aria-label", "Latest plays");
    list.dataset.eventId = g.eventId;
    list.dataset.league = g.leagueKey;
    list.dataset.teams = JSON.stringify(g.playTeams);
    const cached = recentPlaysCache.get(g.eventId);
    paintRecentPlays(list, (cached && cached.plays) || []);
    return list;
  }

  async function fetchRecentPlays(leagueKey, eventId) {
    const entry = recentPlaysCache.get(eventId) || { plays: null, fetchedAt: 0, pending: false };
    if (entry.pending || Date.now() - entry.fetchedAt < RECENT_PLAYS_REFRESH_MS) return;
    entry.pending = true;
    recentPlaysCache.set(eventId, entry);
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      const url = ESPN + leagueKey + "/summary?event=" + encodeURIComponent(eventId) + "&_=" + Date.now();
      const response = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timeout);
      if (response.ok) {
        const summary = await response.json();
        entry.plays = parseRecentPlays(summary);
        updateStatLine(entry, summary, leagueKey);
      }
    } catch (e) { /* keep the last good plays */ }
    entry.pending = false;
    entry.fetchedAt = Date.now();
    if (!entry.plays) return;
    // The same game can be on screen twice (Spotlight and its league board),
    // and either card may have been rebuilt while this was in flight.
    document.querySelectorAll(".recent-plays").forEach(list => {
      if (list.dataset.eventId === String(eventId)) paintRecentPlays(list, entry.plays);
    });
    if (entry.stat) {
      document.querySelectorAll(".sb-result[data-stat-event]").forEach(line => {
        if (line.dataset.statEvent === String(eventId) && line.textContent !== entry.stat.text) line.textContent = entry.stat.text;
      });
    }
  }

  // The blue strip on a live basketball card shows the stat that stands out
  // most (stat-line.js), from the same summary as the plays. Remembers when
  // the line last changed, so a stat that has sat there a minute can give
  // way to the runner-up.
  function updateStatLine(entry, summary, leagueKey) {
    if (typeof StatLine === "undefined") return;
    const now = Date.now();
    const line = StatLine.pick(summary, leagueKey, entry.stat, now);
    if (!line) return;
    if (!entry.stat || entry.stat.key !== line.key) entry.stat = { key: line.key, text: line.text, since: now };
    else entry.stat.text = line.text;
  }

  function refreshRecentPlays() {
    if (document.hidden) return;
    document.querySelectorAll(".recent-plays").forEach(list => {
      const box = list.getBoundingClientRect();
      if (!box.height || box.bottom < -200 || box.top > window.innerHeight + 200) return;
      fetchRecentPlays(list.dataset.league, list.dataset.eventId);
    });
  }

  // ---- Parse a single scoreboard event ---------------------------------
  function parseEvent(ev, leagueKey, label) {
    const comp = (ev.competitions && ev.competitions[0]) || {};
    const cs = comp.competitors || [];
    if (cs.length < 2) return null;
    const away = cs.find(c => c.homeAway === "away") || cs[0];
    const home = cs.find(c => c.homeAway === "home") || cs[1];
    const status = (ev.status || comp.status || {});
    const state = (status.type || {}).state || "pre"; // pre | in | post
    const dt = ev.date ? new Date(ev.date) : null;
    // ESPN's scoreboard reaches well past this week (bowls, the offseason's
    // next opener) and keeps old finals around. A weekday alone only means
    // something within a week, so anything further out carries its date.
    const etDay = d => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const far = !!dt && Math.abs(Date.parse(etDay(dt)) - Date.parse(etDay(new Date()))) >= 7 * 86400000;
    const shortDate = far ? dt.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : "";
    // Unannounced kickoffs come with a placeholder time (often midnight ET).
    const timeTBD = ev.timeValid === false || comp.timeValid === false;
    const startTime = !dt ? "Time TBA" : dt.toLocaleString("en-US", Object.assign(
      { timeZone: "America/New_York", weekday: "short" },
      far ? { month: "short", day: "numeric" } : {},
      timeTBD ? {} : { hour: "numeric", minute: "2-digit", timeZoneName: "short" }
    )) + (timeTBD ? " · TBD" : "");

    // Soccer standings run on points (3 per win, 1 per draw), not win-loss
    // record, and ESPN's own competitor record doesn't include the total —
    // only the W-D-L summary points are derived from. Other sports here
    // (MLB, NFL, NCAAF, ...) don't use points at all, so this only fires for
    // a 3-part record on a soccer league.
    const isSoccer = leagueKey.indexOf("soccer/") === 0;
    const recOf = c => {
      const rec = (c.records && c.records[0] && c.records[0].summary);
      if (!rec) return "";
      if (isSoccer) {
        const parts = rec.split("-").map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) {
          const points = parts[0] * 3 + parts[1];
          return "Record " + rec + " (" + points + (points === 1 ? " pt)" : " pts)");
        }
      }
      return "Record " + rec;
    };
    const rankOf = c => {
      const r = c.curatedRank && c.curatedRank.current;
      return (typeof r === "number" && r <= 25) ? r : null;
    };
    const isRanked = c => rankOf(c) != null;
    // ESPN tags championship/bowl/tournament-final games with a notes headline
    // (e.g. "MAC Championship", "Big Ten Tournament - Final", "College Football
    // Playoff Quarterfinal at the Rose Bowl") and leaves it empty for every
    // ordinary game, even marquee rivalries — a ranking-independent "this game
    // has real stakes" signal Spotlight can use alongside isMyGame/isRanked.
    // The exception is the NBA Cup's group stage ("NBA Cup - Group Play"):
    // a full slate of ordinary regular-season games two nights a week, so its
    // note tags the card but isn't stakes. The knockout rounds still are.
    const note = (comp.notes && comp.notes[0] && comp.notes[0].headline) || null;
    const stakes = note && !/\bgroup play\b/i.test(note) ? note : null;
    // ESPN lists one broadcasts[] entry per market (national/home/away), each
    // with a names[] (TV network or streaming service, indistinguishable in
    // this field — e.g. "FOX" vs "Peacock" vs "MLB.TV"). National is what's
    // actually watchable by anyone, so prefer it; local-only entries (a
    // regional RSN) are the fallback when there's no national broadcast.
    const broadcastList = Array.isArray(comp.broadcasts) ? comp.broadcasts : [];
    const broadcastEntry = broadcastList.find(b => b.market === "national") || broadcastList[0];
    const broadcast = (broadcastEntry && Array.isArray(broadcastEntry.names) && broadcastEntry.names.length)
      ? broadcastEntry.names.join("/") : null;
    // ESPN marks postseason events with season.type 3 ("post-season") at the
    // event level, regardless of sport — the one reliable signal that a game
    // is an actual playoff game, as opposed to a regular-season game that
    // merely has playoff *implications* (see playoffImplicationDistance).
    const isPlayoff = !!(ev.season && ev.season.type === 3);
    // Football only: ESPN's live situation names the team with the ball by
    // team id, plus a down-and-distance line ("2nd & 10 at OSU 44").
    const situation = (state === "in" && leagueKey.indexOf("football/") === 0 && comp.situation) || {};
    const possId = situation.possession != null ? String(situation.possession) : null;
    const possOf = c => (possId && String((c.team && c.team.id) || c.id) === possId)
      ? (situation.downDistanceText || "Has the ball") : null;
    const footballSituation = parseFootballSituation(situation, possId, status, cs);
    // Live basketball only: who's who, for marking each play with its team.
    const playTeams = state === "in" && leagueKey.indexOf("basketball/") === 0 && comp.playByPlayAvailable !== false
      ? Object.fromEntries([away, home].map(c => [String((c.team && c.team.id) || c.id), { abbr: teamAbbr(c), logo: teamLogo(c) }]))
      : null;

    // Card extras: the short name for the scoreboard plates, the team color
    // for its bar.
    const sideOf = c => ({
      name: c.team.displayName, short: c.team.shortDisplayName || c.team.displayName,
      abbr: teamAbbr(c), logo: teamLogo(c), rec: recOf(c), score: c.score, winner: !!c.winner,
      rank: rankOf(c), poss: possOf(c), color: teamColor(c.team),
    });

    return {
      eventId: ev.id,
      raw: ev,   // ESPN's own event, for CloseGames
      leagueKey,
      leagueLabel: label || null,
      boxScoreEventId: leagueKey === "baseball/mlb" && state === "post" ? ev.id : null,
      state,
      period: status.period || 0,
      isPlayoff,
      isPostseason: isPostseasonEvent(ev),
      away: sideOf(away),
      home: sideOf(home),
      dateET: dt ? dt.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : null, // YYYY-MM-DD
      kickoffMs: dt ? dt.getTime() : null,
      startTime,
      timeTBD,
      statusText: formatGameStatus(status, state, startTime, leagueKey) +
        (state === "post" && far ? " · " + shortDate : ""),
      baseballSituation: parseBaseballSituation(comp, state, leagueKey),
      footballSituation,
      playTeams,
      lineScore: parseBaseballLineScore(comp, state, leagueKey),
      isMyGame: isMyTeam(away.team.displayName) || isMyTeam(home.team.displayName),
      ranked: isRanked(away) || isRanked(home),
      marqueeCount: (isMarqueeClub(away.team.displayName) ? 1 : 0) + (isMarqueeClub(home.team.displayName) ? 1 : 0),
      stakes,
      note,
      broadcast,
      gameLink: watchLinkFor(label, comp) || gameLinkUrl(ev),
    };
  }

  // ---- Scoreboard cards --------------------------------------------------
  // The dot-matrix score and team colors live in scoreboard.js, shared with Brief.
  const { ledSvg, colorLum, teamColor } = window.Scoreboard;

  // Regulation periods: when a game is in its last one.
  function regulationPeriods(k) {
    if (k.indexOf("soccer/") === 0 || k === "basketball/mens-college-basketball") return 2;
    if (k.indexOf("hockey/") === 0) return 3;
    if (k.indexOf("baseball/") === 0) return 9;
    return 4;
  }

  // "11:05 • P1" becomes "1ST 11:05" for the status banner. Anything that isn't
  // a plain clock (innings, "Halftime", "End of 2nd") is shown as ESPN words it.
  function periodName(k, n) {
    if (k === "basketball/mens-college-basketball") return n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "OT" : (n - 2) + "OT";
    if (k.indexOf("football/") === 0 || k.indexOf("basketball/") === 0) return n <= 4 ? "Q" + n : n === 5 ? "OT" : (n - 4) + "OT";
    return "P" + n;
  }
  function statusLabel(g) {
    if (g.state !== "in") return g.statusText;
    const m = /^(\d{1,2}:\d{2}|\d{1,2}\.\d|\d{1,3}['’]?(?:\s*\+\s*\d{1,2}['’]?)?)\s*•\s*P(\d+)$/.exec(g.statusText || "");
    if (!m) return g.statusText;
    // Soccer's minute already says which half (and extra time): "35'", "45'+2'".
    // Only a shootout gets a word.
    if ((g.leagueKey || "").indexOf("soccer/") === 0) return Number(m[2]) >= 5 ? "Pens" : m[1];
    return periodName(g.leagueKey || "", Number(m[2])) + " " + m[1];
  }

  // The line along the bottom of a card: who leads, or when it starts.
  function resultLine(g) {
    // Live football says where the ball is instead of repeating the score.
    if (g.state === "in" && g.footballSituation) return g.footballSituation.strip || g.footballSituation.text;
    if (g.state === "pre") {
      const mins = g.kickoffMs && !g.timeTBD ? Math.round((g.kickoffMs - Date.now()) / 60000) : null;
      if (mins == null || mins < 0 || mins >= 24 * 60) return g.broadcast ? "On " + g.broadcast : "";
      if (mins < 60) return "Starts in " + mins + " min";
      return "Starts in " + Math.floor(mins / 60) + " hr" + (mins % 60 ? " " + (mins % 60) + " min" : "");
    }
    const a = Number(g.away.score), h = Number(g.home.score);
    if (!Number.isFinite(a) || !Number.isFinite(h)) return "";
    const done = g.state === "post";
    if (a === h) return done ? (g.leagueKey.indexOf("soccer/") === 0 ? "Draw" : "Tied") : "All square";
    const lead = a > h ? g.away : g.home;
    return lead.short + (done ? " win by " : " lead by ") + Math.abs(a - h);
  }

  // One sticker per card at most, so they stay worth reading.
  function cardSticker(g) {
    if (g.isMyGame) return { text: "My team", tone: "red" };
    if (g.stakes && g.state !== "post") return { text: g.stakes, tone: "" };
    if (g.state === "in" && g.period >= regulationPeriods(g.leagueKey) && g.leagueKey.indexOf("baseball/") !== 0) {
      const gap = Math.abs(Number(g.away.score) - Number(g.home.score));
      const tight = /^(hockey|soccer)\//.test(g.leagueKey) ? 1 : 3;
      if (Number.isFinite(gap) && gap <= tight) return { text: "Down to the wire", tone: "red" };
    }
    return null;
  }

  function teamCell(t) {
    const wrap = el("div", "team-cell");
    if (t.logo) {
      const img = el("img", "team-logo");
      img.src = t.logo; img.alt = t.name; img.loading = "lazy";
      img.onerror = () => { img.replaceWith(badge(t.abbr)); };
      wrap.appendChild(img);
    } else {
      wrap.appendChild(badge(t.abbr));
    }
    const txt = el("div", "team-text");
    const nameRow = el("div", "team-name-row");
    if (t.rank) nameRow.appendChild(el("span", "team-rank", "#" + t.rank));
    const nameEl = el("span", "team-name", esc(t.name));
    nameRow.appendChild(nameEl);
    if (t.poss) {
      const poss = el("span", "team-poss");
      poss.setAttribute("role", "img");
      poss.setAttribute("aria-label", "Possession: " + t.poss);
      nameEl.appendChild(poss);   // inside the name, so it stays with the last word when the name wraps
    }
    txt.appendChild(nameRow);
    if (t.rec) txt.appendChild(el("div", "team-rec", esc(t.rec)));
    wrap.appendChild(txt);
    return wrap;
  }
  function badge(abbr) { return el("span", "team-badge", monogram(abbr)); }

  function baseballSituationPanel(situation) {
    const panel = el("div", "baseball-situation");
    const players = el("div", "baseball-players");
    if (situation.batter || situation.pitcher) {
      players.appendChild(el("span", "baseball-label", "At bat "));
      players.appendChild(el("strong", "", esc(situation.batter || "—")));
      players.appendChild(el("span", "baseball-separator", " · "));
      players.appendChild(el("span", "baseball-label", "Pitching "));
      players.appendChild(el("strong", "", esc(situation.pitcher || "—")));
    } else {
      players.appendChild(el("span", "baseball-between", "Between batters"));
    }
    panel.appendChild(players);

    const stateRow = el("div", "baseball-state-row");
    const diamond = el("span", "base-diamond");
    diamond.setAttribute("role", "img");
    diamond.setAttribute("aria-label", situation.basesText);
    [
      ["second", situation.onSecond],
      ["third", situation.onThird],
      ["first", situation.onFirst],
    ].forEach(([base, occupied]) => {
      diamond.appendChild(el("span", "base base--" + base + (occupied ? " base--occupied" : "")));
    });
    stateRow.appendChild(diamond);
    const outLabel = situation.outs + " out" + (situation.outs === 1 ? "" : "s");
    stateRow.appendChild(el("span", "baseball-state-text",
      esc(outLabel + " · " + situation.countText)));
    panel.appendChild(stateRow);
    return panel;
  }

  function finalLineScoreTable(lineScore) {
    const wrap = el("div", "final-line-score");
    wrap.appendChild(el("div", "final-line-title", "LINE SCORE"));
    const scroll = el("div", "final-line-scroll");
    const table = el("table", "final-line-table");
    table.setAttribute("aria-label", "Final line score");

    const head = el("thead");
    const headRow = el("tr");
    headRow.appendChild(el("th", "box-team-col", ""));
    lineScore.innings.forEach(inning => headRow.appendChild(el("th", "", esc(inning))));
    ["R", "H", "E"].forEach((label, index) =>
      headRow.appendChild(el("th", index === 0 ? "box-total-start" : "", label)));
    head.appendChild(headRow);
    table.appendChild(head);

    const body = el("tbody");
    [lineScore.away, lineScore.home].forEach(row => {
      const tr = el("tr");
      const teamHead = el("th", "box-team-col", esc(row.abbreviation));
      teamHead.setAttribute("scope", "row");
      tr.appendChild(teamHead);
      row.inningRuns.forEach(value => tr.appendChild(el("td", "", esc(value))));
      [row.runs, row.hits, row.errors].forEach((value, index) =>
        tr.appendChild(el("td", index === 0 ? "box-total-start box-runs" : "", esc(value))));
      body.appendChild(tr);
    });
    table.appendChild(body);
    scroll.appendChild(table);
    wrap.appendChild(scroll);
    return wrap;
  }

  function playerStatTable(title, stats) {
    const section = el("section", "player-stat-section");
    section.appendChild(el("div", "player-stat-title", esc(title)));
    const scroll = el("div", "player-stat-scroll");
    const table = el("table", "player-stat-table");
    table.setAttribute("aria-label", title);
    const head = el("thead");
    const headRow = el("tr");
    headRow.appendChild(el("th", "player-name-col", "Player"));
    stats.columns.forEach(column => headRow.appendChild(el("th", "", esc(column))));
    head.appendChild(headRow);
    table.appendChild(head);

    const body = el("tbody");
    stats.rows.forEach(row => {
      const tr = el("tr");
      const name = el("th", "player-name-col");
      name.setAttribute("scope", "row");
      name.appendChild(el("span", "player-name", esc(row.name)));
      if (row.position) name.appendChild(el("span", "player-position", esc(row.position)));
      tr.appendChild(name);
      row.values.forEach(value => tr.appendChild(el("td", "", esc(value))));
      body.appendChild(tr);
    });
    table.appendChild(body);

    const foot = el("tfoot");
    const totalRow = el("tr");
    totalRow.appendChild(el("th", "player-name-col", "TOTALS"));
    stats.totals.forEach(value => totalRow.appendChild(el("td", "", esc(value))));
    foot.appendChild(totalRow);
    table.appendChild(foot);
    scroll.appendChild(table);
    section.appendChild(scroll);
    return section;
  }

  function detailedBoxScoreContent(boxScore) {
    const wrap = el("div", "player-box-grid");
    boxScore.teams.forEach(team => {
      const teamSection = el("section", "player-box-team");
      teamSection.appendChild(el("h4", "player-box-team-name", esc(team.name)));
      teamSection.appendChild(playerStatTable(team.abbreviation + " BATTING", team.batting));
      teamSection.appendChild(playerStatTable(team.abbreviation + " PITCHING", team.pitching));
      wrap.appendChild(teamSection);
    });
    return wrap;
  }

  async function hydrateDetailedBoxScore(eventId, content) {
    if (content.dataset.state === "loading" || content.dataset.state === "loaded") return;
    content.dataset.state = "loading";
    content.textContent = "Loading player box score…";
    const boxScore = await fetchDetailedBoxScore(eventId);
    content.innerHTML = "";
    content.textContent = "";
    if (!boxScore) {
      content.dataset.state = "error";
      content.appendChild(el("div", "player-box-message", "Player box score unavailable."));
      return;
    }
    content.dataset.state = "loaded";
    content.appendChild(detailedBoxScoreContent(boxScore));
  }

  function detailedBoxScoreDetails(eventId) {
    const details = el("details", "player-box-details");
    details.dataset.eventId = eventId;
    details.appendChild(el("summary", "player-box-summary", "BOX SCORE"));
    const content = el("div", "player-box-content", "Open to load player batting and pitching stats.");
    details.appendChild(content);
    details.addEventListener("toggle", () => {
      if (details.open) {
        openDetailedBoxScores.add(eventId);
        hydrateDetailedBoxScore(eventId, content);
      } else {
        openDetailedBoxScores.delete(eventId);
      }
    });
    if (openDetailedBoxScores.has(eventId)) {
      details.open = true;
      hydrateDetailedBoxScore(eventId, content);
    }
    return details;
  }

  // A game as a compact scoreboard card: one row per team with a dot-matrix
  // score, a blue strip with the story of the game, and a paper strip for
  // details.
  function gameCard(g, leagueLabel) {
    // Where to watch only matters before/during a game — once it's final,
    // nobody's tuning in, and the box score below needs its own clickable
    // <details> (which can't nest inside an <a>).
    const linkable = !!g.gameLink && g.state !== "post";
    const stateCls = g.state === "in" ? " game--live" : g.state === "post" ? " game--final" : " game--pre";
    const card = el(linkable ? "a" : "div", "game sb" + stateCls + (g.isMyGame ? " game--me" : ""));
    if (linkable) {
      card.href = g.gameLink;
      card.target = "_blank";
      card.rel = "noopener";
    }
    // Game details kept on the card for scripts and styles that need them.
    card.dataset.eventId = g.eventId;
    card.dataset.league = g.competitionKey || g.leagueKey; // International: the real ESPN competition
    card.dataset.state = g.state;
    if (g.competition || g.leagueLabel) card.dataset.leagueLabel = g.competition || g.leagueLabel;

    // Top strip: status banner on the left, league and channel on the right.
    const top = el("div", "sb-top");
    const status = el("div", "sb-status");
    if (g.state === "in") status.appendChild(el("span", "sb-dot"));
    status.appendChild(document.createTextNode(statusLabel(g)));
    top.appendChild(status);
    const meta = el("div", "sb-meta");
    if (leagueLabel) meta.appendChild(el("span", "sb-league", esc(leagueLabel)));
    if (g.broadcast && g.state !== "post") meta.appendChild(el("span", "sb-tv", esc(g.broadcast)));
    top.appendChild(meta);
    card.appendChild(top);

    const noScore = t => g.state === "pre" || t.score == null || t.score === "";
    const slots = Math.max(2, ...[g.away, g.home].map(t => noScore(t) ? 2 : String(t.score).length));
    const lost = t => g.state === "post" && !t.winner && (g.away.winner || g.home.winner);
    const well = t => {
      const w = el("div", "sb-well");
      w.setAttribute("role", "img");
      w.setAttribute("aria-label", t.name + ": " + (noScore(t) ? "no score yet" : t.score));
      w.innerHTML = ledSvg(noScore(t) ? "--" : t.score, slots);
      return w;
    };
    const logo = t => {
      const wrap = el("span", "sb-logo");
      const abbr = () => el("span", "sb-abbr", esc(monogram(t.abbr)));
      if (t.logo) {
        const img = el("img");
        img.src = t.logo; img.alt = ""; img.loading = "lazy";
        img.onerror = () => { img.replaceWith(abbr()); };
        wrap.appendChild(img);
      } else {
        wrap.appendChild(abbr());
      }
      return wrap;
    };
    // The team's name on a bar in its own color.
    const bar = t => {
      const b = el("span", "sb-bar");
      b.style.setProperty("--tc", t.color);
      b.style.setProperty("--tk", colorLum(t.color) > 150 ? "#131113" : "#fff");
      if (t.rank) b.appendChild(el("span", "sb-rank", "#" + t.rank));
      b.appendChild(el("span", "sb-name", esc(t.short)));
      if (t.poss) {
        const poss = el("span", "sb-poss");
        poss.setAttribute("role", "img");
        poss.setAttribute("aria-label", "Possession: " + t.poss);
        b.appendChild(poss);
      }
      return b;
    };
    const rec = t => t.rec ? el("div", "sb-rec", esc(t.rec.replace(/^Record /, ""))) : null;

    [g.away, g.home].forEach(t => {
      const row = el("div", "sb-row" + (lost(t) ? " sb-lost" : ""));
      const who = el("div", "sb-who");
      who.appendChild(bar(t));
      const r = rec(t);
      if (r) who.appendChild(r);
      row.append(logo(t), who, well(t));
      card.appendChild(row);
    });

    // Blue strip: the story of the game.
    const blue = el("div", "sb-blue");
    const sticker = cardSticker(g);
    const foot = el("div", "sb-foot" + (g.state === "in" && g.footballSituation && g.footballSituation.redZone ? " sb-foot--redzone" : ""));
    const result = el("span", "sb-result", esc(resultLine(g)));
    if (g.playTeams) {
      // Live basketball: the standout stat replaces the lead (already on the scoreboard).
      result.dataset.statEvent = g.eventId;
      const cached = recentPlaysCache.get(g.eventId);
      if (cached && cached.stat) result.textContent = cached.stat.text;
    }
    foot.appendChild(result);
    if (g.note && !(sticker && sticker.text === g.note)) foot.appendChild(el("span", "sb-note", esc(g.note)));
    blue.appendChild(foot);
    card.appendChild(blue);
    if (sticker) card.appendChild(el("span", "sb-sticker" + (sticker.tone ? " sb-sticker--" + sticker.tone : ""), esc(sticker.text)));

    // Paper strip for the game's details: field, plays, bases, box score.
    const extra = el("div", "sb-extra");
    // Live football: down, distance and the spot are in the blue strip
    // (resultLine), the field drawn here. The field's slot stays, empty
    // between plays, so the card doesn't shrink and grow as ESPN's feed
    // comes and goes.
    if (g.footballSituation || (g.state === "in" && g.leagueKey.indexOf("football/") === 0)) {
      const fs = g.footballSituation;
      const fw = el("div", "field-holder" + (fs && fs.field ? "" : " field-holder--empty"));
      if (fs && fs.field) fw.innerHTML = fieldHtml(fs.field);
      extra.appendChild(fw);
    }
    if (g.baseballSituation) extra.appendChild(baseballSituationPanel(g.baseballSituation));
    if (g.playTeams) extra.appendChild(recentPlaysList(g));
    if (g.lineScore) extra.appendChild(finalLineScoreTable(g.lineScore));
    if (g.boxScoreEventId) extra.appendChild(detailedBoxScoreDetails(g.boxScoreEventId));
    if (extra.childNodes.length) card.appendChild(extra);
    return card;
  }

  // ---- Turn it on: live games that are late and close -------------------
  // Rules shared with the dashboard's strip (close-games.js). Follows the league
  // filter, and hides itself when nothing qualifies.
  const MAX_TURN_ON_GAMES = 6;
  const TURN_ON_STALE_MS = 2 * 60 * 1000;   // a league that stopped answering says nothing about right now
  function renderTurnItOn() {
    const section = $("#turnOn");
    if (!section || !window.CloseGames) return;
    if (viewDate) { section.hidden = true; return; }
    const byId = new Map();
    const candidates = [];
    filteredLeagues().forEach(league => {
      if (Date.now() - (gamesFetchedAt.get(league.key) || 0) > TURN_ON_STALE_MS) return;
      (gamesByLeague.get(league.key) || []).forEach(g => {
        byId.set(g.eventId, { g, label: g.competition || league.label });
        candidates.push({ event: g.raw, league: window.CloseGames.leagueFor(g.leagueKey), mine: g.isMyGame });
      });
    });
    const close = window.CloseGames.pick(candidates).map(c => byId.get(c.event.id));
    section.hidden = !close.length;
    const more = close.length - MAX_TURN_ON_GAMES;
    $("#turnOnMore").textContent = more > 0 ? "+" + more + " more below" : "";
    $("#turnOnGames").replaceChildren(...close.slice(0, MAX_TURN_ON_GAMES).map(({ g, label }) => turnOnRow(g, label)));
  }

  function turnOnRow(g, label) {
    const row = el(g.gameLink ? "a" : "div", "turnon-game" + (g.isMyGame ? " turnon-game--me" : ""));
    if (g.gameLink) { row.href = g.gameLink; row.target = "_blank"; row.rel = "noopener"; }
    row.dataset.eventId = g.eventId;
    const team = side => {
      const t = el("span", "turnon-team", esc(side.abbr));
      t.title = side.name;
      t.style.background = side.color;
      t.style.color = window.Scoreboard.inkOn(side.color);
      return t;
    };
    const teams = el("span", "turnon-teams");
    teams.append(team(g.away), el("b", "turnon-score", esc(g.away.score)), el("b", "turnon-score", esc(g.home.score)), team(g.home));
    const meta = el("span", "turnon-meta");
    meta.append(el("b", "turnon-tv", esc(g.broadcast || label)), el("span", "turnon-when", esc(statusLabel(g) + (g.broadcast ? " · " + label : ""))));
    row.append(teams, meta);
    return row;
  }

  // ---- Spotlight: live games + my-team games, across every league -------
  function renderSpotlight() {
    const section = $("#spotlight");
    const grid = $("#spotlightGrid");
    if (!section || !grid) return;
    if (activeFilter !== "all" || viewDate) {
      section.hidden = true;
      if (spotlightCycleTimer) { clearInterval(spotlightCycleTimer); spotlightCycleTimer = null; }
      return;
    }
    section.hidden = false;
    // Some leagues' scoreboard endpoints return more than just today's slate
    // (e.g. NFL returns the full week) — Spotlight is "what's happening
    // today," so scope every entry to today's date in Eastern regardless of
    // league, live state, or followed-team status.
    const todayET = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    // Playoff/qualification pools are rebuilt once per league per render
    // (not per game) — cheap, and standings may not have loaded yet for a
    // given league, in which case playoffImplicationDistance() just returns
    // null for it until renderSpotlight() re-runs after that league's
    // standings arrive.
    const poolsCache = new Map();
    const poolsFor = league => {
      if (!poolsCache.has(league.key)) {
        poolsCache.set(league.key, buildPlayoffPools(league, standingsRawByLeague.get(league.key)));
      }
      return poolsCache.get(league.key);
    };
    let entries = [];
    const cycleGames = [];
    gamesByLeague.forEach((games, key) => {
      const league = LEAGUES.find(l => l.key === key);
      games.forEach(g => {
        if (g.dateET !== todayET) return;
        const liveCounts = g.state === "in";
        const stakesCounts = g.stakes && g.state !== "post";
        const implicationDistance = league ? playoffImplicationDistance(league, g, poolsFor(league)) : null;
        // A ranked college team playing boosts the game everywhere below (sort
        // order, live sub-cap overflow), and is also its own reason to be
        // "big" for a game that isn't live — surfacing ranked pre-game and
        // final matchups too, not just live ones.
        const rankBoosted = !!(g.ranked && league && league.spotlightRankBoost);
        const rankedCounts = !liveCounts && rankBoosted;
        const rankScore = (g.away.rank || 26) + (g.home.rank || 26);
        // A marquee club playing is soccer's equivalent of rankedCounts for
        // college — a reason to show the game whether or not it's live, since
        // a traditional big club drawing a crowd isn't conditional on being
        // in progress the way a plain live game is.
        const marqueeCounts = g.marqueeCount > 0;
        const kickoffSoon = g.kickoffMs != null && g.kickoffMs - Date.now() <= PREGAME_SPOTLIGHT_WINDOW_MS;
        // A followed team's game that's already over, or still more than an
        // hour from kickoff, doesn't hold its own Spotlight slot — it rotates
        // through the cycling card at the end instead. Live and imminent
        // (within the hour) followed-team games are unaffected and fall
        // through to the normal handling below.
        if (g.isMyGame && g.state !== "in" && !(g.state === "pre" && kickoffSoon)) {
          cycleGames.push({ g, label: g.competition || (league ? league.label : "") });
          return;
        }
        // None of the non-live reasons (followed team, stakes, ranked team,
        // playoff implications) justify a slot before the game is imminent —
        // a game hours from kickoff is just noise on a busy slate, whichever
        // reason it qualifies under. Once it's live, or already over, or
        // within the window, it counts normally.
        const pregameImminent = g.state !== "pre" || kickoffSoon;
        const pregameCounts = g.state === "pre" && kickoffSoon && !!(league && league.spotlightPregame);
        const big = liveCounts || pregameCounts || (pregameImminent && (g.isMyGame || stakesCounts || rankedCounts || marqueeCounts || implicationDistance != null));
        if (!big) return;
        // "Implication-only" / "ranked-only" / "marquee-only" / "live-only" =
        // the sole reason this game qualified is standings implications / a
        // ranked team / a big club / just being in progress — not a followed
        // team, not a championship/bowl game. Those other reasons already
        // guarantee a slot, so only these entries are subject to a sub-cap (a
        // ranked Saturday, a Saturday stacked with marquee kickoffs, or a
        // Saturday with a lot of live games nobody follows, can otherwise
        // flood Spotlight). A live marquee game routes into marqueeOnly, not
        // liveOnly, so it isn't bumped by the closest-score tiebreak the way
        // an ordinary live game is — a marquee blowout still holds its slot.
        const implicationOnly = !liveCounts && !g.isMyGame && !stakesCounts && !rankedCounts && !marqueeCounts && implicationDistance != null;
        const rankedOnly = rankedCounts && !g.isMyGame && !stakesCounts && implicationDistance == null;
        const marqueeOnly = marqueeCounts && !g.isMyGame && !stakesCounts && implicationDistance == null;
        const liveOnly = liveCounts && !g.isMyGame && !stakesCounts && !marqueeCounts && implicationDistance == null;
        const scoreMargin = Math.abs((Number(g.away.score) || 0) - (Number(g.home.score) || 0));
        // A real MLB playoff game is exempt from MLB's normal (lowest)
        // ranking — it ties with soccer instead of sitting below it, the
        // same exception the old hardcoded isNonPlayoffBaseball check made.
        const spotlightRank = key === "baseball/mlb" && g.isPlayoff
          ? SPOTLIGHT_RANK.SOCCER
          : (league && league.spotlightRank != null ? league.spotlightRank : SPOTLIGHT_RANK.SOCCER);
        const spotlightExempt = !!(league && league.spotlightExempt);
        entries.push({ g, label: g.competition || (league ? league.label : ""), leagueKey: key, stakesCounts, rankedCounts, rankBoosted, rankedOnly, marqueeOnly, marqueeCount: g.marqueeCount, liveOnly, rankScore, scoreMargin, implicationDistance, implicationOnly, spotlightRank, spotlightExempt });
      });
    });

    // A league flagged spotlightExempt (NFL today) is exempt from every
    // sub-cap below and from MAX_SPOTLIGHT_GAMES itself (see the
    // isMyGame-style exemption further down) — it should never lose a
    // Spotlight slot to a tighter soccer scoreline or a crowded budget.
    const implicationOnly = entries.filter(e => e.implicationOnly && !e.spotlightExempt);
    if (implicationOnly.length > MAX_IMPLICATION_SPOTLIGHT_GAMES) {
      implicationOnly.sort((a, b) => a.implicationDistance - b.implicationDistance);
      const keep = new Set(implicationOnly.slice(0, MAX_IMPLICATION_SPOTLIGHT_GAMES));
      entries = entries.filter(e => !e.implicationOnly || e.spotlightExempt || keep.has(e));
    }
    const rankedOnly = entries.filter(e => e.rankedOnly);
    if (rankedOnly.length > MAX_RANKED_SPOTLIGHT_GAMES) {
      rankedOnly.sort((a, b) => a.rankScore - b.rankScore);
      const keep = new Set(rankedOnly.slice(0, MAX_RANKED_SPOTLIGHT_GAMES));
      entries = entries.filter(e => !e.rankedOnly || keep.has(e));
    }
    const marqueeOnly = entries.filter(e => e.marqueeOnly);
    if (marqueeOnly.length > MAX_MARQUEE_SPOTLIGHT_GAMES) {
      marqueeOnly.sort((a, b) => b.marqueeCount - a.marqueeCount || a.scoreMargin - b.scoreMargin);
      const keep = new Set(marqueeOnly.slice(0, MAX_MARQUEE_SPOTLIGHT_GAMES));
      entries = entries.filter(e => !e.marqueeOnly || keep.has(e));
    }
    // NCAAF gets its own live-only budget, separate from every other live
    // sport's shared one — Saturday college football runs a full slate of
    // simultaneous ranked matchups, and sharing one small closest-score cap
    // with soccer (also often live in bulk on Saturdays, and decided by much
    // narrower margins) meant close soccer scorelines could crowd every CFB
    // game out of Spotlight. Exempt leagues (NFL) skip this sub-cap step
    // entirely. Both budgets keep ranked college matchups first (lowest
    // combined rank — an unranked game scores 52, so it never beats one with
    // a ranked team), then the closest scores.
    const byRankThenMargin = (a, b) => a.rankScore - b.rankScore || a.scoreMargin - b.scoreMargin;
    const liveOnly = entries.filter(e => e.liveOnly && !e.spotlightExempt);
    const ncaafLiveOnly = liveOnly.filter(e => e.leagueKey === "football/college-football");
    const otherLiveOnly = liveOnly.filter(e => e.leagueKey !== "football/college-football");
    if (ncaafLiveOnly.length > MAX_NCAAF_LIVE_ONLY_SPOTLIGHT_GAMES) {
      ncaafLiveOnly.sort(byRankThenMargin);
      const keep = new Set(ncaafLiveOnly.slice(0, MAX_NCAAF_LIVE_ONLY_SPOTLIGHT_GAMES));
      entries = entries.filter(e => !(e.liveOnly && e.leagueKey === "football/college-football") || keep.has(e));
    }
    if (otherLiveOnly.length > MAX_LIVE_ONLY_SPOTLIGHT_GAMES) {
      otherLiveOnly.sort(byRankThenMargin);
      const keep = new Set(otherLiveOnly.slice(0, MAX_LIVE_ONLY_SPOTLIGHT_GAMES));
      entries = entries.filter(e => !(e.liveOnly && !e.spotlightExempt && e.leagueKey !== "football/college-football") || keep.has(e));
    }

    // Live games first — regardless of followed-team status — then followed
    // teams, then by state (upcoming < final). Within the same tier, leagues
    // are ordered by spotlightRank (see SPOTLIGHT_RANK / the LEAGUES config
    // above) — lower ranks first, so e.g. NFL/college beat soccer, which
    // beats an ordinary regular-season MLB game (a real MLB playoff game is
    // exempt from that last demotion — see the spotlightRank computed above).
    // Beyond that: a stakes game (championship/bowl/tournament final)
    // outranks a ranked-team matchup, which outranks a plain implication
    // game. Ranked matchups are ordered by combined rank (lowest = most
    // marquee, e.g. a Top-5 game beats an unranked-vs-#24 game), and
    // implication games by how tight the race actually is — tightest first —
    // so whichever entries survive the sub-caps above are also shown in a
    // sensible order rather than league/game insertion order.
    const stateOrder = s => s === "in" ? 0 : s === "pre" ? 1 : 2;
    entries.sort((a, b) => {
      // A spotlightExempt league (NFL) supersedes literally everything
      // else — checked before live state, followed-team status, or anything
      // below, so any of its games (live, upcoming, or final) sort ahead of
      // every non-exempt game.
      const exA = a.spotlightExempt ? 0 : 1, exB = b.spotlightExempt ? 0 : 1;
      if (exA !== exB) return exA - exB;
      const liveA = a.g.state === "in" ? 0 : 1, liveB = b.g.state === "in" ? 0 : 1;
      if (liveA !== liveB) return liveA - liveB;
      const myA = a.g.isMyGame ? 0 : 1, myB = b.g.isMyGame ? 0 : 1;
      if (myA !== myB) return myA - myB;
      const sa = stateOrder(a.g.state), sb = stateOrder(b.g.state);
      if (sa !== sb) return sa - sb;
      if (a.spotlightRank !== b.spotlightRank) return a.spotlightRank - b.spotlightRank;
      // Rank-boosted (college, live or not) and marqueeOnly (soccer) never
      // compete directly here — they only ever tie at this step against
      // another entry with the same spotlightRank, and the two belong to
      // different tiers (20 vs 30) — so tier 1 can safely pick whichever
      // comparator applies.
      const reasonRank = e => e.stakesCounts ? 0 : (e.rankBoosted || e.marqueeOnly) ? 1 : e.implicationDistance != null ? 2 : 3;
      const ra = reasonRank(a), rb = reasonRank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 1) return a.rankBoosted ? a.rankScore - b.rankScore : b.marqueeCount - a.marqueeCount;
      if (ra === 2) return a.implicationDistance - b.implicationDistance;
      return 0;
    });

    grid.innerHTML = "";
    spotlightCycleGames = cycleGames;
    if (!entries.length && !spotlightCycleGames.length) {
      grid.appendChild(el("div", "spotlight-empty", "Nothing live and no games today for the teams you follow."));
      if (spotlightCycleTimer) { clearInterval(spotlightCycleTimer); spotlightCycleTimer = null; }
      return;
    }
    // The cycling card counts against MAX_SPOTLIGHT_GAMES too — it's still
    // one grid slot, so showing it shouldn't push the total to 10.
    const cycleCardSlot = spotlightCycleGames.length ? 1 : 0;
    if (entries.length) {
      // Followed-team games and spotlightExempt leagues (NFL) are both
      // exempt from MAX_SPOTLIGHT_GAMES: it exists to stop a busy slate of
      // *other* games from flooding the section, not to bump a followed
      // team — or a full Sunday NFL slate — off Spotlight once enough games
      // elsewhere fill the budget. Everything else fills whatever room is left.
      const mine = entries.filter(e => e.g.isMyGame || e.spotlightExempt);
      const others = entries.filter(e => !e.g.isMyGame && !e.spotlightExempt)
        .slice(0, Math.max(0, MAX_SPOTLIGHT_GAMES - mine.length - cycleCardSlot));
      mine.concat(others).sort((a, b) => entries.indexOf(a) - entries.indexOf(b))
        .forEach(({ g, label }) => grid.appendChild(gameCard(g, label)));
    }
    // The cycling card always renders last, so it lands in the final grid
    // slot (bottom-right in the normal 2-column layout).
    if (!spotlightCycleGames.length) {
      if (spotlightCycleTimer) { clearInterval(spotlightCycleTimer); spotlightCycleTimer = null; }
      return;
    }
    grid.appendChild(spotlightCycleCard());
    if (!spotlightCycleTimer) {
      spotlightCycleTimer = setInterval(() => {
        if (!spotlightCycleGames.length) return;
        const existing = document.getElementById("spotlightCycleCard");
        if (!existing) return;
        // Fade the current card out, then swap content and fade the next one
        // in — a hard replaceWith() was an instant cut between two unrelated
        // games, which read as a glitch rather than a deliberate rotation.
        existing.style.opacity = "0";
        setTimeout(() => {
          if (!spotlightCycleGames.length) return;
          // The 5s live-score refresh can rebuild the whole grid while this
          // fade is in flight; re-check rather than trust the closed-over node.
          const stillThere = document.getElementById("spotlightCycleCard");
          if (!stillThere) return;
          spotlightCycleIndex = (spotlightCycleIndex + 1) % spotlightCycleGames.length;
          const next = spotlightCycleCard();
          next.style.opacity = "0";
          stillThere.replaceWith(next);
          // Setting opacity 0 then 1 back-to-back gets batched into one style
          // recalc with no paint in between, so the transition has nothing to
          // animate from — force layout to commit the 0 state first.
          void next.offsetWidth;
          next.style.opacity = "1";
        }, SPOTLIGHT_CYCLE_FADE_MS);
      }, SPOTLIGHT_CYCLE_INTERVAL_MS);
    }
  }

  // Builds the one card shown for the current position in spotlightCycleGames
  // — a normal game card with a small kicker/counter header spliced in front,
  // reusing gameCard() so a cycled game looks like any other Spotlight entry.
  function spotlightCycleCard() {
    spotlightCycleIndex = spotlightCycleIndex % spotlightCycleGames.length;
    const { g, label } = spotlightCycleGames[spotlightCycleIndex];
    const card = gameCard(g, label);
    card.id = "spotlightCycleCard";
    card.classList.add("spotlight-cycle");
    const head = el("div", "spotlight-cycle-head");
    head.appendChild(el("span", "spotlight-cycle-kicker", "MORE FROM YOUR TEAMS"));
    if (spotlightCycleGames.length > 1) {
      head.appendChild(el("span", "spotlight-cycle-counter", (spotlightCycleIndex + 1) + " / " + spotlightCycleGames.length));
    }
    card.insertBefore(head, card.firstChild);
    return card;
  }

  // ---- Standings -------------------------------------------------------
  function findStandingsBlock(league, data) {
    // Collect every named node that has standings entries. With `level=3`,
    // ESPN nests division tables under their conference (AL/NL, AFC/NFC).
    const found = [];
    (function walk(node, depth, parentName) {
      if (!node || depth > 5) return;
      if (Array.isArray(node)) {
        node.forEach(n => walk(n, depth + 1, parentName));
        return;
      }
      if (typeof node !== "object") return;
      if (node.standings && Array.isArray(node.standings.entries) && node.standings.entries.length) {
        found.push({
          name: node.name || node.standings.name || "",
          parentName: parentName || "",
          depth,
          entries: node.standings.entries,
        });
      }
      if (Array.isArray(node.entries) && node.entries.length && node.name) {
        found.push({ name: node.name, parentName: parentName || "", depth, entries: node.entries });
      }
      const nextParent = node.name || parentName || "";
      if (Array.isArray(node.children)) node.children.forEach(c => walk(c, depth + 1, nextParent));
      if (Array.isArray(node.standings)) node.standings.forEach(s => walk(s, depth + 1, nextParent));
    })(data, 0, "");

    const blocks = found.filter(b => b.entries.length);
    if (!blocks.length) return [];

    if (league.standings === "division" && blocks.length > 1) {
      // If ESPN returns both conference and division rows, keep only the most
      // specific level. The API currently yields six MLB and eight NFL groups.
      const deepest = Math.max(...blocks.map(b => b.depth));
      return blocks.filter(b => b.depth === deepest);
    }

    if (league.standings === "conference" && blocks.length > 1) return blocks;

    // Soccer and other overall tables remain one deduplicated league table.
    const seen = new Set();
    const merged = [];
    blocks.forEach(b => b.entries.forEach(e => {
      const id = e.team && (e.team.id || e.team.displayName);
      if (id && seen.has(id)) return;
      if (id) seen.add(id);
      merged.push(e);
    }));
    return [{ name: "", parentName: "", entries: merged }];
  }

  function statGetter(block) {
    const sample = block.entries[0];
    const pools = {
      wins: ["wins", "win"],
      losses: ["losses", "loss", "defeats"],
      ties: ["ties", "tie", "draws", "draw"],
      otl: ["otLosses"],
      points: ["points", "pts"],
      pct: ["winPercent", "winpct", "pct", "winningPercentage"],
    };
    const get = namePool => entry => {
      const stats = entry.stats || [];
      for (const n of namePool) {
        const s = stats.find(x => (x.name || "").toLowerCase() === n.toLowerCase()
          || (x.type || "").toLowerCase() === n.toLowerCase());
        if (s && s.displayValue != null && s.displayValue !== "") return s.displayValue;
      }
      return "";
    };
    const g = {};
    for (const k in pools) g[k] = get(pools[k]);
    return g;
  }

  // Some non-soccer leagues (confirmed on WNBA) carry their own internal
  // stat literally named "points" that has nothing to do with a standings
  // points table — it's a wins/losses-derived value ESPN uses for seeding
  // math, and showing or sorting by it produces a nonsense "Pts" column
  // (including negative values for teams under .500). Real points tables
  // only exist for soccer and hockey (2 per win, 1 per overtime/shootout
  // loss), so gate on that rather than trusting the name.
  function isPointsTable(league) {
    return !!league && (league.key.indexOf("soccer/") === 0 || league.key.indexOf("hockey/") === 0);
  }

  function standingsRowsTable(block, league) {
    const g = statGetter(block);
    const sample = block.entries[0];
    const has = k => g[k](sample) !== "";
    const usePts = isPointsTable(league) && has("points");
    const useTies = has("ties");
    const useOtl = has("otl");
    // Games behind means nothing in a table ranked by points.
    const hasWL = has("wins") && has("losses") && !usePts;

    const entries = block.entries.slice().sort((a, b) => {
      const pa = parseInt(g.points(a) || "0", 10), pb = parseInt(g.points(b) || "0", 10);
      const wa = parseInt(g.wins(a) || "0", 10), wb = parseInt(g.wins(b) || "0", 10);
      const pcta = parseFloat(g.pct(a) || "0"), pctb = parseFloat(g.pct(b) || "0");
      if (usePts && pa !== pb) return pb - pa;
      if (pcta !== pctb) return pctb - pcta;
      return wb - wa;
    });

    // Games behind, computed ourselves against the leader of THIS table
    // rather than trusted from the API: ESPN's own gamesBehind is relative to
    // each team's conference/division, which reads as nonsense (multiple
    // teams showing "-", or numbers that don't reconcile) once several of
    // those groups get merged into one flat table for display.
    const leader = hasWL ? entries[0] : null;
    const leaderWins = leader ? parseInt(g.wins(leader) || "0", 10) : 0;
    const leaderLosses = leader ? parseInt(g.losses(leader) || "0", 10) : 0;
    const gb = e => {
      const w = parseInt(g.wins(e) || "0", 10), l = parseInt(g.losses(e) || "0", 10);
      const val = ((leaderWins - w) + (l - leaderLosses)) / 2;
      return val <= 0 ? "-" : (Number.isInteger(val) ? String(val) : val.toFixed(1));
    };

    const tbl = el("table", "stand");
    const head = el("tr");
    const headCols = ["#", "Team"];
    if (has("wins")) headCols.push("W");
    if (has("losses")) headCols.push("L");
    if (useTies) headCols.push("T");
    if (useOtl) headCols.push("OTL");
    if (usePts) headCols.push("Pts");
    if (has("pct")) headCols.push("Pct");
    if (hasWL) headCols.push("GB");
    headCols.forEach((h, i) => head.appendChild(el("th", i === 1 ? "col-team" : "", h)));
    tbl.appendChild(head);

    entries.forEach((e, i) => {
      const tr = el("tr", isMyTeam(e.team.displayName) ? "me" : "");
      tr.appendChild(el("td", "col-rank", String(i + 1)));
      const td = el("td", "col-team");
      const cell = teamCell({ name: e.team.displayName, abbr: e.team.abbreviation, logo: standingsTeamLogo(e.team) });
      if (/^\d+$/.test(e.team.id || "")) {
        const link = el("a", "team-link");
        link.href = "/teams/?team=" + league.key + "/" + e.team.id;
        link.appendChild(cell);
        td.appendChild(link);
      } else td.appendChild(cell);
      tr.appendChild(td);
      if (has("wins")) tr.appendChild(el("td", "", g.wins(e)));
      if (has("losses")) tr.appendChild(el("td", "", g.losses(e)));
      if (useTies) tr.appendChild(el("td", "", g.ties(e)));
      if (useOtl) tr.appendChild(el("td", "", g.otl(e)));
      if (usePts) tr.appendChild(el("td", "", g.points(e)));
      if (has("pct")) tr.appendChild(el("td", "", g.pct(e)));
      if (hasWL) tr.appendChild(el("td", "", gb(e)));
      tbl.appendChild(tr);
    });
    return tbl;
  }

  function standingsTable(league, data) {
    const blocks = findStandingsBlock(league, data);
    if (!blocks.length) return null;

    if (league.standings === "division" && blocks.some(b => b.name)) {
      const wrap = el("div", "standings-conferences");
      const conferences = new Map();
      blocks.forEach(block => {
        const conference = block.parentName || "Standings";
        if (!conferences.has(conference)) conferences.set(conference, []);
        conferences.get(conference).push(block);
      });
      conferences.forEach((groups, conference) => {
        const conferenceBox = el("section", "standings-conference");
        conferenceBox.appendChild(el("div", "conference-head", esc(conference)));
        groups.forEach(block => {
          const divisionBox = el("div", "standings-division");
          const shortName = block.name.indexOf(conference) === 0
            ? block.name.slice(conference.length).trim() + " Division"
            : block.name;
          divisionBox.appendChild(el("div", "division-head", esc(shortName)));
          divisionBox.appendChild(standingsRowsTable(block, league));
          conferenceBox.appendChild(divisionBox);
        });
        wrap.appendChild(conferenceBox);
      });
      return wrap;
    }

    if (league.standings === "conference" && blocks.length > 1) {
      const wrap = el("div", "standings-conferences");
      blocks.forEach(block => {
        const conferenceBox = el("section", "standings-conference");
        conferenceBox.appendChild(el("div", "conference-head", esc(block.name)));
        const tableBox = el("div", "standings-division");
        tableBox.appendChild(standingsRowsTable(block, league));
        conferenceBox.appendChild(tableBox);
        wrap.appendChild(conferenceBox);
      });
      return wrap;
    }

    // Single-table leagues (every soccer league, WNBA, NWSL...) still need the
    // .standings-division wrapper, not just the division path above: that class
    // is what carries overflow-x:auto, and table.stand has a min-width at the
    // narrow breakpoints. Returned bare, the table pushed the whole document
    // wider than the viewport on phones instead of scrolling within itself.
    const soloBox = el("div", "standings-division");
    soloBox.appendChild(standingsRowsTable(blocks[0], league));
    return soloBox;
  }

  // ---- Playoff / qualification implications (Spotlight "biggest games") --
  // "In the mix" = within IMPLICATION_THRESHOLD rank positions of a cutoff
  // line (playoff/continental-qualification from the top, relegation from
  // the bottom) — a rank-distance proxy for games/points back that works
  // identically whether the league sorts by win-pct or by points, so one
  // formula covers every league. Standings load non-blocking and separately
  // from the scoreboard (see loadStandings), so this only has an answer once
  // a league's standings have actually arrived; renderSpotlight() re-runs
  // each time a league's standings resolve so it can pick that up.
  const IMPLICATION_THRESHOLD = 3;
  const standingsRawByLeague = new Map();

  function sortedPool(entries, league) {
    if (!entries.length) return [];
    const g = statGetter({ entries });
    // Same "points" caveat as standingsRowsTable (see isPointsTable).
    const usePts = isPointsTable(league) && g.points(entries[0]) !== "";
    return entries.slice().sort((a, b) => {
      if (usePts) {
        const pa = parseInt(g.points(a) || "0", 10), pb = parseInt(g.points(b) || "0", 10);
        if (pa !== pb) return pb - pa;
      }
      const pcta = parseFloat(g.pct(a) || "0"), pctb = parseFloat(g.pct(b) || "0");
      if (pcta !== pctb) return pctb - pcta;
      return parseInt(g.wins(b) || "0", 10) - parseInt(g.wins(a) || "0", 10);
    });
  }

  // Builds the pool(s) a league's playoff/qualification cutoff is actually
  // drawn against — independent of how the standings TABLE renders. E.g. MLB's
  // wild card race spans all three divisions in a league, so the pool is
  // AL/NL, not each division's own table.
  function buildPlayoffPools(league, rawData) {
    if (!league.playoffPoolMode || !rawData) return null;
    const pools = new Map(); // groupKey -> deduped raw entries
    const addTo = (key, entries) => {
      if (!pools.has(key)) pools.set(key, []);
      const list = pools.get(key);
      const seen = new Set(list.map(e => e.team && (e.team.id || e.team.displayName)));
      entries.forEach(e => {
        const id = e.team && (e.team.id || e.team.displayName);
        if (id && seen.has(id)) return;
        if (id) seen.add(id);
        list.push(e);
      });
    };

    if (league.playoffPoolMode === "whole") {
      findStandingsBlock({ standings: "overall" }, rawData).forEach(b => addTo("", b.entries));
    } else if (league.playoffPoolMode === "confDirect") {
      // MLS/USL: the conference is the top level already (no division layer
      // beneath it). findStandingsBlock() would merge these into one table
      // for an "overall" league, so walk manually and keep them separate —
      // and skip the many "...Playoffs - ..." bracket nodes ESPN also
      // returns alongside the real regular-season conference tables.
      const found = [];
      (function walk(node, depth) {
        if (!node || depth > 5) return;
        if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
        if (typeof node !== "object") return;
        if (node.standings && Array.isArray(node.standings.entries) && node.standings.entries.length && node.name) {
          found.push({ name: node.name, entries: node.standings.entries });
        }
        if (Array.isArray(node.children)) node.children.forEach(c => walk(c, depth + 1));
        if (Array.isArray(node.standings)) node.standings.forEach(s => walk(s, depth + 1));
      })(rawData, 0);
      found.filter(b => /^(Eastern|Western) Conference$/.test(b.name))
        .forEach(b => addTo(b.name, b.entries));
    } else if (league.playoffPoolMode === "confFromDiv") {
      // MLB/NFL: pool by conference (division blocks' parentName), not by division.
      findStandingsBlock({ standings: "division" }, rawData).forEach(b => addTo(b.parentName || "", b.entries));
    }

    const result = new Map();
    pools.forEach((entries, key) => result.set(key, sortedPool(entries, league)));
    return result;
  }

  // Early in a season, 1-2 games played bunches every team near the top of
  // the table by sheer small-sample noise — that's not a real "close to the
  // cutoff" signal, just an artifact of how little data exists yet. Require
  // a team to have played at least this many games before its rank distance
  // means anything.
  const MIN_GAMES_FOR_IMPLICATIONS = 5;

  function teamRank(pools, teamName) {
    if (!pools) return null;
    for (const list of pools.values()) {
      const idx = list.findIndex(e => e.team && e.team.displayName === teamName);
      if (idx < 0) continue;
      const g = statGetter({ entries: list });
      const e = list[idx];
      const gamesPlayed = ["wins", "losses", "ties", "otl"].reduce((n, k) => n + (parseInt(g[k](e) || "0", 10)), 0);
      return { rank: idx + 1, poolSize: list.length, gamesPlayed };
    }
    return null;
  }

  // Returns the closest rank-distance to a cutoff line across both teams and
  // every implication zone (0 = sitting exactly on the cutoff), or null if
  // neither team is implicated at all. The distance lets Spotlight rank
  // implicated games by how tight the race actually is, rather than treating
  // every implicated game as equally "big" — see MAX_IMPLICATION_SPOTLIGHT_GAMES.
  function playoffImplicationDistance(league, game, pools) {
    if (!pools || !league.implicationZones || !league.implicationZones.length) return null;
    // "Upcoming" implies not-yet-decided; live games are already covered by
    // the state === "in" check in renderSpotlight, so this only needs to add
    // scheduled games — a game that's already final has no more implications
    // left to play out today.
    if (game.state === "post") return null;
    let best = null;
    [game.away.name, game.home.name].forEach(name => {
      const info = teamRank(pools, name);
      if (!info || info.gamesPlayed < MIN_GAMES_FOR_IMPLICATIONS) return;
      league.implicationZones.forEach(z => {
        const cutoffRank = z.fromTop ? z.count : (info.poolSize - z.count + 1);
        const distance = Math.abs(info.rank - cutoffRank);
        if (distance <= IMPLICATION_THRESHOLD && (best == null || distance < best)) best = distance;
      });
    });
    return best;
  }

  async function loadStandings(league) {
    // Best-effort league standings via the /apis/v2/ standings endpoint
    // (needs ?season). Each call is timeout-wrapped so a hung/blocked host can
    // never freeze the page; if nothing comes back the scoreboard (with
    // per-team records) still shows. Try current season, then previous.
    const detailLevel = league.standings === "division" ? "&level=3" : "";
    const paths = [
      ...(league.standingsCurrentSeason ? [ESPN_STAND + league.key + "/standings" + detailLevel.replace("&", "?")] : []),
      ESPN_STAND + league.key + "/standings?season=" + SEASON + detailLevel,
      ESPN_STAND + league.key + "/standings?season=" + (SEASON - 1) + detailLevel,
    ];
    for (const url of paths) {
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), STANDINGS_TIMEOUT);
        const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        clearTimeout(to);
        if (!r.ok) continue;
        const d = await r.json();
        standingsRawByLeague.set(league.key, d);
        const tbl = standingsTable(league, d);
        if (tbl) return tbl;
      } catch (e) { /* try next */ }
    }
    return null;
  }

  // ---- Postseason bracket -----------------------------------------------
  // ESPN has no public bracket endpoint, so the bracket is assembled from the
  // postseason games themselves. US leagues mark them with season type 3 and
  // name the round in the notes headline ("ALDS - Game 1", "AFC Divisional
  // Playoffs", "WNBA Semifinals - Game 2"). Soccer leagues instead give every
  // playoff stage its own season type, readable only from the slug
  // ("eastern-conference-playoffs---round-one", "apertura---finals",
  // "mls-cup") — regular-season slugs vary too ("regular-season",
  // "torneo-apertura"), so this matches the playoff words rather than
  // excluding the regular-season ones.
  const POSTSEASON_SLUG = /playoff|final|mls-cup|seed-game|place-vs|play-?in|liguilla/;
  function eventHeadline(ev) {
    const comp = (ev.competitions && ev.competitions[0]) || {};
    return (comp.notes && comp.notes[0] && comp.notes[0].headline) || "";
  }
  // The Pro Bowl is filed under the NFL postseason (type 3), but it's an
  // exhibition — neither a playoff game nor a regular-season one.
  const isExhibitionEvent = ev => /pro bowl|all-star/i.test(eventHeadline(ev));
  function isPostseasonEvent(ev) {
    const season = ev.season || {};
    if (isExhibitionEvent(ev)) return false;
    return season.type === 3 || POSTSEASON_SLUG.test(season.slug || "");
  }

  const SLUG_ACRONYMS = { mls: "MLS", usl: "USL", nwsl: "NWSL", wnba: "WNBA" };
  function slugTitle(slug) {
    return slug.split("-").filter(Boolean)
      .map(w => SLUG_ACRONYMS[w] || w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  const MLB_ROUNDS = { WC: "Wild Card", DS: "Division Series", CS: "Championship Series" };
  // { conf, round } for a postseason game. conf is the bracket half it
  // belongs to (AL/NL, AFC/NFC, East/West, Eastern/Western; null for the final and for
  // single-table leagues) and round is its name with the conference
  // stripped, so both halves' games share one bracket column.
  // The NBA play-in is its own season type (5, "play-in-season"), with the
  // conference in the headline: "NBA Play-In - East - 7th Place vs 8th
  // Place", "NBA Play-In - West - 8th Seed Game".
  const NBA_PLAY_IN = /^NBA Play-In\s+-\s+(East|West)\b/i;
  function postseasonRound(ev) {
    const season = ev.season || {};
    const playIn = eventHeadline(ev).match(NBA_PLAY_IN);
    if (playIn) return { conf: playIn[1], round: "Play-In" };
    if (season.type === 3) {
      const label = eventHeadline(ev).replace(/\s+-\s+Game\s+\d+.*$/i, "").trim() || "Playoffs";
      const mlb = label.match(/^(AL|NL)(WC|DS|CS)$/i);
      if (mlb) return { conf: mlb[1].toUpperCase(), round: MLB_ROUNDS[mlb[2].toUpperCase()] };
      const nfl = label.match(/^(AFC|NFC)\s+(.+?)(\s+Playoffs)?$/i);
      if (nfl) return { conf: nfl[1].toUpperCase(), round: nfl[2] };
      // NBA: "East 1st Round", "West Semifinals", "East Finals"; the last
      // round is "NBA Finals".
      const nba = label.match(/^(East|West)\s+(.+)$/i);
      if (nba) return { conf: nba[1], round: nba[2] };
      return { conf: null, round: label };
    }
    const [stage, round] = (season.slug || "").split("---");
    if (round == null) return { conf: null, round: slugTitle(stage) };
    const conf = stage.match(/^([a-z]+)-conference-/);
    return {
      conf: conf ? slugTitle(conf[1]) : null,
      // Liga MX's play-in is three separately named games ("7th place vs 8th
      // place", "9th place vs 10th place", "8th seed game") — one round here.
      round: /place-vs|seed-game|play-?in/.test(round) ? "Play-In" : slugTitle(round),
    };
  }

  // Placeholder sides ("TBD", "Phillies/Braves" before a wild-card series
  // ends) carry negative ids that aren't even stable across one series'
  // games, so they're keyed by name instead.
  function bracketTeam(c) {
    const t = (c && c.team) || {};
    const id = Number(t.id) > 0 ? String(t.id) : null;
    return {
      key: id || "tbd:" + (t.displayName || "TBD"),
      id,
      name: (t.shortDisplayName || t.displayName || "TBD").trim(), // ESPN has "Tulsa " etc.
      abbr: id ? teamAbbr(c) : "TBD",
      logo: id ? teamLogo(c) : null,
      mine: isMyTeam(t.displayName),
    };
  }

  // Rounds (bracket columns) in the order they're played, each holding its
  // matchups — a matchup being every game between the same two sides in that
  // round: a series, a two-legged tie, or a single game.
  function buildBracket(events) {
    const rounds = new Map();
    events
      .slice()
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
      .forEach(ev => {
        const comp = (ev.competitions && ev.competitions[0]) || {};
        const cs = comp.competitors || [];
        if (cs.length < 2) return;
        const { conf, round } = postseasonRound(ev);
        const roundKey = (conf ? "conf:" : "") + round.toLowerCase();
        if (!rounds.has(roundKey)) {
          rounds.set(roundKey, {
            name: conf && /^(finals?|championship)$/i.test(round) ? "Conference " + round : round,
            matchups: new Map(),
            bestOf: 0,
            legs: false,
          });
        }
        const home = cs.find(c => c.homeAway === "home") || cs[0];
        const away = cs.find(c => c !== home);
        // Home side of the first game listed on top — the higher seed, in
        // every league here that hosts game 1 / the single game by seed.
        const teams = [bracketTeam(home), bracketTeam(away)];
        // Two TBD sides can't be told apart, so only a numbered series ("ALCS
        // - Game 3") merges them; one-off TBD games (NFL Divisional) stay
        // separate matchups.
        const sides = teams.every(t => !t.id) && !/\bGame\s+\d/i.test(eventHeadline(ev))
          ? "ev:" + ev.id
          : teams.map(t => t.key).sort().join("|");
        const matchups = rounds.get(roundKey).matchups;
        const key = (conf || "") + "|" + sides;
        if (!matchups.has(key)) matchups.set(key, { conf, teams, games: [], scheduled: 0 });
        const m = matchups.get(key);
        // Series length: ESPN's own count where it has one (MLB/WNBA), else
        // the highest game number scheduled ("ALCS - Game 7 If Necessary" —
        // TBD rounds have no series object yet), else (MLS best-of-three) how
        // many games the matchup was given. Unneeded games still count
        // toward the length before they're dropped below.
        const r = rounds.get(roundKey);
        const gameNo = eventHeadline(ev).match(/\bGame\s+(\d+)/i);
        r.bestOf = Math.max(r.bestOf, Number(comp.series && comp.series.totalCompetitions) || 0,
          gameNo ? Number(gameNo[1]) : 0, ++m.scheduled);
        if (comp.leg) r.legs = true;
        // Unneeded "if necessary" games are canceled once a series is decided.
        if ((((ev.status || {}).type) || {}).name === "STATUS_CANCELED") return;
        m.games.push({ ev, comp });
      });
    return [...rounds.values()].map(r => ({
      name: r.name,
      // Two-legged ties (Liga MX) are decided on aggregate, not "best of 2".
      format: r.legs ? "Two legs" : r.bestOf > 1 ? "Best of " + r.bestOf : "",
      // Conference halves stay together (AL above NL, AFC above NFC, Eastern
      // above Western); insertion order is already by first game.
      matchups: [...r.matchups.values()].filter(m => m.games.length)
        .sort((a, b) => (a.conf || "").localeCompare(b.conf || "")),
    }));
  }

  // Games ESPN hasn't set a start time for yet (later rounds, "if
  // necessary" games) carry timeValid:false and a midnight-ET placeholder
  // time — show just the date for those.
  function bracketWhen(g) {
    const timeKnown = g.comp.timeValid !== false;
    return new Date(g.ev.date).toLocaleString("en-US", Object.assign(
      { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" },
      timeKnown ? { hour: "numeric", minute: "2-digit" } : {})) + (timeKnown ? " ET" : "");
  }

  // Per-side score (series wins, aggregate goals, or the one game's score),
  // the winning side once decided, and a one-line status.
  function summarizeMatchup(m) {
    const stateOf = g => (((g.ev.status || {}).type) || {}).state || "pre";
    const started = m.games.filter(g => stateOf(g) !== "pre");
    const live = m.games.find(g => stateOf(g) === "in");
    const next = m.games.find(g => stateOf(g) === "pre");
    const latest = started[started.length - 1];
    const sideIn = (g, team) => (g.comp.competitors || []).find(c => bracketTeam(c).key === team.key) || {};
    const playIn = m.games.some(g => NBA_PLAY_IN.test(eventHeadline(g.ev)));
    const isSoccer = !playIn && m.games.some(g => (g.ev.season || {}).type !== 3);
    let scores = ["", ""];
    let winner = -1;
    let summary = "";
    const series = latest && latest.comp.series;
    if (!latest) {
      // Not started — nothing to score yet.
    } else if (series && series.type === "playoff" && Array.isArray(series.competitors)) {
      // MLB/WNBA: ESPN tracks the series itself, on every game in it.
      scores = m.teams.map(t => {
        const s = series.competitors.find(c => String(c.id) === t.id);
        return s ? s.wins : 0;
      });
      if (series.completed) winner = scores[0] > scores[1] ? 0 : 1;
      summary = series.summary || "";
    } else if (m.games.some(g => g.comp.leg)) {
      // Liga MX two-legged ties: aggregate goals across the legs played.
      scores = m.teams.map(t => started.reduce((sum, g) => sum + (Number(sideIn(g, t).score) || 0), 0));
      if (!live && !next) {
        winner = scores[0] !== scores[1]
          ? (scores[0] > scores[1] ? 0 : 1)
          : m.teams.findIndex(t => sideIn(latest, t).winner); // level on aggregate: penalties / higher seed
      }
      summary = eventHeadline(latest.ev).replace(/^\w+ Leg(\s+-\s+)?/i, "");
    } else if (m.games.length > 1) {
      // MLS round one: best-of-three, penalty shootouts count as wins.
      scores = m.teams.map(t => started.filter(g => sideIn(g, t).winner).length);
      winner = scores.findIndex(s => s > m.games.length / 2);
      summary = eventHeadline(latest.ev);
    } else {
      const shown = c => c.score == null ? "" : c.score + (c.shootoutScore != null ? " (" + c.shootoutScore + ")" : "");
      scores = m.teams.map(t => shown(sideIn(latest, t)));
      if (stateOf(latest) === "post") winner = m.teams.findIndex(t => sideIn(latest, t).winner);
      // US headlines here are just the round name; soccer's say who advanced
      // and how ("… advance 4-3 on penalties").
      if (isSoccer) summary = eventHeadline(latest.ev);
      // Which play-in game this is ("7th Place vs 8th Place", "8th Seed Game").
      if (playIn) summary = eventHeadline(latest.ev).replace(/^.*?-\s+(East|West)\s+-\s+/i, "");
    }

    let status;
    if (live) {
      status = [((live.ev.status || {}).type || {}).shortDetail, summary].filter(Boolean).join(" · ");
    } else if (winner < 0 && next) {
      status = [summary, (latest ? "Next " : "") + bracketWhen(next)].filter(Boolean).join(" · ");
    } else {
      status = summary || (latest ? ((latest.ev.status || {}).type || {}).shortDetail || "Final" : "");
    }
    return { scores, winner, live: !!live, status };
  }

  function bracketTeamRow(t, score, outcome) {
    const row = el("div", "bracket-team" + (outcome ? " bracket-team--" + outcome : ""));
    if (t.logo) {
      const img = el("img", "team-logo");
      img.src = t.logo; img.alt = ""; img.loading = "lazy";
      img.onerror = () => { img.replaceWith(badge(t.abbr)); };
      row.appendChild(img);
    } else {
      row.appendChild(badge(t.abbr));
    }
    const name = el("span", "bracket-team-name", esc(t.name));
    row.appendChild(name);
    row.appendChild(el("span", "bracket-team-score", esc(score)));
    return row;
  }

  function bracketMatchCard(m) {
    const s = summarizeMatchup(m);
    const card = el("div", "bracket-match"
      + (s.live ? " bracket-match--live" : s.winner >= 0 ? " bracket-match--final" : "")
      + (m.teams.some(t => t.mine) ? " bracket-match--me" : ""));
    if (m.conf) card.appendChild(el("div", "bracket-conf", esc(m.conf)));
    m.teams.forEach((t, i) => card.appendChild(bracketTeamRow(t, s.scores[i],
      s.winner < 0 ? "" : s.winner === i ? "win" : "out")));
    if (s.status) {
      const st = el("div", "bracket-status" + (s.live ? " bracket-status--live" : ""));
      if (s.live) st.innerHTML = '<span class="live-dot"></span>' + esc(s.status);
      else st.textContent = s.status;
      card.appendChild(st);
    }
    return card;
  }

  function bracketView(league, events) {
    const wrap = el("div", "bracket");
    wrap.setAttribute("aria-label", league.label + " playoff bracket");
    buildBracket(events).forEach(r => {
      const col = el("section", "bracket-round");
      const head = el("div", "bracket-round-head", esc(r.name));
      if (r.format) head.appendChild(el("span", "bracket-round-format", esc(r.format)));
      col.appendChild(head);
      const body = el("div", "bracket-round-body");
      r.matchups.forEach(m => body.appendChild(bracketMatchCard(m)));
      col.appendChild(body);
      wrap.appendChild(col);
    });
    return wrap;
  }

  // ---- Postseason data: a whole month per request ----------------------
  // The scoreboard rejects date ranges (400) but takes a whole month
  // (dates=YYYYMM) or a single day (dates=YYYYMMDD) — verified 2026-10-01.
  const etToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const compactDate = d => d.toISOString().slice(0, 10).replace(/-/g, "");
  function shiftMonth(ym, n) {
    return compactDate(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(4, 6) - 1 + n, 1))).slice(0, 6);
  }

  async function fetchScoreboardPeriod(league, period) {
    const cacheKey = league.key + "|" + period;
    if (postseasonPeriodCache.has(cacheKey)) return postseasonPeriodCache.get(cacheKey);
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      const response = await fetch(ESPN + league.key + "/scoreboard?limit=1000&dates=" + period,
        { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timeout);
      if (!response.ok) return null;
      const events = (await response.json()).events || [];
      const today = etToday().replace(/-/g, "");
      if (period < today.slice(0, period.length)) postseasonPeriodCache.set(cacheKey, events);
      return events;
    } catch (e) {
      return null;
    }
  }

  // True once the fetched window reaches back past the first playoff game
  // (a regular-season game dated before it), i.e. nothing earlier is needed.
  function reachesRegularSeason(events) {
    const post = events.filter(isPostseasonEvent);
    if (!post.length) return true;
    const first = Math.min(...post.map(ev => Date.parse(ev.date)));
    return events.some(ev => !isPostseasonEvent(ev) && !isExhibitionEvent(ev) && Date.parse(ev.date) < first);
  }

  // Every postseason game: the month of the current slate plus the next one
  // (later rounds ESPN has already scheduled, even as TBD), walking back
  // month by month until the playoffs' first game is covered. Each step back
  // probes the month's last week a day at a time first — MLB's postseason
  // starts in the final days of September, and the whole month is ~370
  // regular-season games (7MB of JSON) for those two playoff days.
  async function loadPostseasonEvents(league, games) {
    const postDates = games.filter(g => g.isPostseason && g.dateET).map(g => g.dateET).sort();
    const anchor = (postDates[postDates.length - 1] || etToday()).slice(0, 7).replace("-", "");
    const [current, next] = await Promise.all([anchor, shiftMonth(anchor, 1)].map(p => fetchScoreboardPeriod(league, p)));
    if (current == null) return null;
    let events = current.concat(next || []);
    let month = shiftMonth(anchor, -1);
    for (let i = 0; i < 3 && !reachesRegularSeason(events); i++) {
      const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(4, 6), 0));
      const days = [0, 1, 2, 3, 4, 5, 6].map(k => compactDate(new Date(lastDay.getTime() - k * 86400000)));
      (await Promise.all(days.map(d => fetchScoreboardPeriod(league, d))))
        .forEach(evs => { if (evs) events = events.concat(evs); });
      if (reachesRegularSeason(events)) break;
      const whole = await fetchScoreboardPeriod(league, month);
      if (whole) events = events.concat(whole);
      month = shiftMonth(month, -1);
    }
    const byId = new Map();
    events.forEach(ev => { if (isPostseasonEvent(ev)) byId.set(ev.id, ev); });
    return [...byId.values()];
  }

  // The month fetch overlaid with the latest scoreboard poll, which is fresher.
  function mergedPostseasonEvents(league) {
    const byId = new Map();
    (postseasonEventsByLeague.get(league.key) || []).forEach(ev => byId.set(ev.id, ev));
    (rawEventsByLeague.get(league.key) || []).forEach(ev => { if (isPostseasonEvent(ev)) byId.set(ev.id, ev); });
    return [...byId.values()];
  }

  // The playoffs are over once the last round is a single, decided matchup
  // between the two halves (World Series, MLS Cup, Super Bowl, ...) and
  // nothing is left to play. Checking the final itself — not just "no games
  // left" — keeps a gap between rounds (soccer's next round not yet on
  // ESPN's schedule) from reading as the end of the season.
  function postseasonComplete(events) {
    const rounds = buildBracket(events);
    const last = rounds[rounds.length - 1];
    if (!last || last.matchups.length !== 1 || last.matchups[0].conf) return false;
    const final = summarizeMatchup(last.matchups[0]);
    return final.winner >= 0 && !rounds.some(r => r.matchups.some(m =>
      m.games.some(g => ((((g.ev.status || {}).type) || {}).state || "pre") !== "post")));
  }

  // { node, complete } — complete once the final has been played (see
  // postseasonComplete), when the standings come back alongside it.
  async function loadBracket(league, games) {
    const events = await loadPostseasonEvents(league, games);
    if (!events) return null;
    postseasonEventsByLeague.set(league.key, events);
    const merged = mergedPostseasonEvents(league);
    return merged.length ? { node: bracketView(league, merged), complete: postseasonComplete(merged) } : null;
  }

  // ---- Fetch + render scoreboards ---------------------------------------
  const gameRank =game => (game.isMyGame ? 0 : 1)
    + (game.state === "in" ? 0 : game.state === "pre" ? 1 : 2) * 0.01;

  // A merged league's competitions, fetched one ESPN scoreboard each.
  // Without a `dates` param ESPN returns the competition's current day, else
  // its next matchday, else — for a tournament that's over — its final, even
  // years later. The window keeps "next matchday" and drops the stale finals.
  // A competition with nothing in the window is dormant: re-checked at the
  // standings cadence instead of every 30s, since most of the list is
  // between tournaments at any given time. liveOnly (the 5s poll) refetches
  // only competitions with a game in progress.
  const COMPETITION_WINDOW_BACK_MS = 2 * 24 * 60 * 60 * 1000;
  const COMPETITION_WINDOW_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;
  const competitionCache = new Map(); // competition key -> { games, fetchedAt, dormant }
  async function fetchCompetitionGames(league, liveOnly) {
    const now = Date.now();
    const lists = await Promise.all(league.competitions.map(async comp => {
      const cached = competitionCache.get(comp.key);
      if (cached && (liveOnly
        ? !cached.games.some(g => g.state === "in")
        : cached.dormant && now - cached.fetchedAt < STANDINGS_REFRESH_MS)) {
        return cached.games;
      }
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8000);
        const response = await fetch(ESPN + comp.key + "/scoreboard?limit=1000&_=" + now,
          { cache: "no-store", signal: ctrl.signal });
        clearTimeout(timeout);
        if (!response.ok) return cached ? cached.games : null;
        const events = ((await response.json()).events || []).filter(ev => {
          const t = Date.parse(ev.date);
          return t > now - COMPETITION_WINDOW_BACK_MS && t < now + COMPETITION_WINDOW_AHEAD_MS;
        });
        const games = events.map(ev => {
          const g = parseEvent(ev, league.key, league.label);
          if (g) { g.competition = comp.label; g.competitionKey = comp.key; }
          return g;
        }).filter(Boolean);
        competitionCache.set(comp.key, { games, fetchedAt: now, dormant: !games.length });
        return games;
      } catch (e) {
        return cached ? cached.games : null;
      }
    }));
    if (lists.every(list => list == null)) return null;
    // Chronological across competitions — fillGameGrid's sort is stable, so
    // this is the order within each live/upcoming/final tier.
    return [].concat(...lists.filter(Boolean)).sort((a, b) => (a.kickoffMs || 0) - (b.kickoffMs || 0));
  }

  async function fetchGames(league, liveOnly) {
    if (league.competitions) return fetchCompetitionGames(league, liveOnly);
    const url = ESPN + league.key + "/scoreboard?" + (league.scoreboardQuery || "limit=1000") + "&_=" + Date.now();
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      const response = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timeout);
      if (!response.ok) return null;
      const data = await response.json();
      rawEventsByLeague.set(league.key, data.events || []);
      const games = (data.events || []).map(event => parseEvent(event, league.key, league.label)).filter(Boolean);
      if (league.key === "baseball/mlb") {
        const myDates = games.filter(g => g.isMyGame && g.dateET).map(g => g.dateET);
        if (myDates.length) {
          await fetchMlbGamePks(myDates);
          games.forEach(g => {
            if (g.isMyGame && mlbGamePkCache.has(g.dateET)) {
              g.gameLink = "https://www.mlb.com/tv/g" + mlbGamePkCache.get(g.dateET) + "/";
            }
          });
        }
      }
      return games;
    } catch (e) {
      return null;
    }
  }

  function fillGameGrid(grid, games) {
    grid.innerHTML = "";
    if (games.length) {
      games.sort((a, b) => gameRank(a) - gameRank(b));
      // A merged league (International) tags each card with its competition.
      games.forEach(game => grid.appendChild(gameCard(game, game.competition)));
    } else {
      grid.appendChild(el("div", "empty", "No games scheduled right now (offseason or between fixtures)."));
    }
  }

  // ---- Fetch + render one league ---------------------------------------
  async function loadLeague(league) {
    const section = el("section", "league");
    section.dataset.leagueKey = league.key;
    const head = el("div", "league-head");
    head.appendChild(el("div", "league-name", esc(league.label)));
    section.appendChild(head);

    // Scoreboard (the priority — never blocked by standings)
    const fetchedGames = await fetchGames(league);
    // A failed fetch falls back to the last good slate rather than blanking the
    // league to "No games scheduled" until the next refresh.
    const games = fetchedGames == null ? (gamesByLeague.get(league.key) || []) : fetchedGames;
    if (fetchedGames != null) storeGames(league.key, fetchedGames);

    const grid = el("div", "games-grid");
    grid.dataset.leagueKey = league.key;
    fillGameGrid(grid, games);
    section.appendChild(grid);

    // Bracket and standings slots — each filled asynchronously, non-blocking.
    // On a periodic re-render, seed each with its previous content so nothing
    // vanishes for the duration of the refetch; the fresh copy replaces it.
    // During the playoffs the bracket stands in for the standings (see
    // `bracket` on LEAGUES): the regular-season table stops changing the
    // moment they start. Once the final is played, through the offseason,
    // the finished bracket and the standings show together.
    const inPostseason = !!league.bracket && games.some(g => g.isPostseason);
    const prevSection = document.querySelector('.league[data-league-key="' + league.key + '"]');
    const seededSlot = (cls, keep) => {
      const s = el("div", cls);
      const prev = keep && prevSection && prevSection.querySelector("." + cls);
      if (prev) prev.childNodes.forEach(n => s.appendChild(n.cloneNode(true)));
      section.appendChild(s);
      return s;
    };
    const bracketSlot = seededSlot("bracket-slot", inPostseason);
    // Mid-playoffs the previous render left this empty, so it stays empty
    // until the bracket says the final is done.
    const slot = seededSlot("standings-slot", true);
    const fillStandings = () => loadStandings(league).then(tbl => {
        if (tbl) {
          slot.replaceChildren(
            el("div", "standings-head", esc(league.label + " Standings")),
            tbl);
        }
        // Standings for this league just became available (or were attempted) —
        // re-check Spotlight's playoff-implications boost, which depends on them.
        renderSpotlight();
      }).catch(() => {});
    if (inPostseason) {
      loadBracket(league, games).then(bracket => {
        if (!bracket) return;
        bracketSlot.replaceChildren(
          el("div", "standings-head", esc(league.label + " Postseason")),
          bracket.node);
        if (bracket.complete && league.standings) fillStandings();
        else slot.replaceChildren();
      }).catch(() => {});
    } else if (league.standings) {
      fillStandings();
    }
    return section;
  }

  // On pages with no #board (the Betting page), NFL Odds still needs
  // gamesByLeague("football/nfl") populated, without fetching or building
  // every other league's board section.
  async function refreshNflGamesForOdds() {
    const nfl = LEAGUES.find(l => l.key === "football/nfl");
    const games = await fetchGames(nfl);
    if (games != null) storeGames(nfl.key, games);
  }

  // ---- Board order: how far along each league's season is ---------------
  const DAY_MS = 86400000;
  // After its final, a league fades from the top to below every in-season
  // league over this long, then stays down there until its next season.
  const OFFSEASON_FADE_MS = 14 * 86400000;
  // 0 at a season's first game rising to 1 at its final. After the final it
  // fades from 1 to 0 over OFFSEASON_FADE_MS, then goes negative — below
  // every league still playing — sinking further the longer it's been off
  // (see `season` on LEAGUES).
  function seasonSpans(league, todayMs) {
    const year = new Date(todayMs).getUTCFullYear();
    const at = (y, md) => Date.UTC(y, +md.slice(0, 2) - 1, +md.slice(3, 5));
    // Every occurrence of every window from last year through next year.
    const spans = [];
    league.season.forEach(([start, end]) => {
      [year - 1, year, year + 1].forEach(y => {
        const s = at(y, start);
        let e = at(y, end);
        if (e < s) e = at(y + 1, end); // runs over New Year (Aug → May)
        spans.push([s, e]);
      });
    });
    return spans;
  }
  function inSeason(league, todayMs) {
    return !league.season || seasonSpans(league, todayMs).some(([s, e]) => s <= todayMs && todayMs <= e);
  }
  function seasonProgress(league, todayMs) {
    if (!league.season) return 0;
    const spans = seasonSpans(league, todayMs);
    const current = spans.find(([s, e]) => s <= todayMs && todayMs <= e);
    if (current) return (todayMs - current[0]) / Math.max(DAY_MS, current[1] - current[0]);
    const lastEnd = Math.max(...spans.map(([, e]) => e).filter(e => e < todayMs));
    const nextStart = Math.min(...spans.map(([s]) => s).filter(s => s > todayMs));
    const sinceFinal = todayMs - lastEnd;
    if (sinceFinal < OFFSEASON_FADE_MS) return 1 - sinceFinal / OFFSEASON_FADE_MS;
    return -sinceFinal / Math.max(DAY_MS, nextStart - lastEnd);
  }

  // FIFA's current top 20 (men's and women's), by three-letter code — ESPN
  // uses FIFA's own codes for national teams (verified 2026-10-03). Fetched
  // once per page load; FIFA republishes the ranking about monthly.
  const FIFA_TOP_N = 20;
  let fifaTop = null; // { men: Set, women: Set }
  let fifaTopLoading = null;
  function loadFifaTop() {
    if (fifaTop || fifaTopLoading) return fifaTopLoading;
    const top = gender => fetch("https://api.fifa.com/api/v3/rankings?gender=" + gender + "&count=" + FIFA_TOP_N,
      { cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => new Set((d.Results || []).map(t => t.IdCountry)));
    fifaTopLoading = Promise.all([top(1), top(2)])
      .then(([men, women]) => { fifaTop = { men, women }; })
      .catch(() => {}) // friendlies just don't count until it loads
      .finally(() => { fifaTopLoading = null; });
    return fifaTopLoading;
  }

  // International rises to the top when anything on its slate has stakes:
  // every competition except friendlies, plus friendlies between two FIFA
  // top-20 sides (by the matching men's or women's ranking).
  function internationalHasStakes(games) {
    return games.some(g => {
      const key = g.competitionKey || "";
      if (!/\.friendly/.test(key)) return true;
      if (!fifaTop) return false;
      const ranked = /\.friendly\.w$/.test(key) ? fifaTop.women : fifaTop.men;
      return ranked.has(g.away.abbr) && ranked.has(g.home.abbr);
    });
  }

  // Weekend viewing slots (Eastern): during one, its leagues go above
  // everything else — International included — but only a league with games
  // on today's slate. Hours are [from, to). Several leagues in one slot keep
  // their season-progress order among themselves.
  const EUROPEAN_SOCCER = ["soccer/eng.1", "soccer/esp.1", "soccer/ger.1", "soccer/ita.1",
    "soccer/fra.1", "soccer/ned.1", "soccer/uefa.champions", "soccer/uefa.europa"];
  const WEEKEND_SLOTS = [
    { days: ["Sat", "Sun"], from: 7, to: 12, leagues: EUROPEAN_SOCCER },
    { days: ["Sat"], from: 12, to: 24, leagues: ["football/college-football"] },
    { days: ["Sun"], from: 12, to: 18, leagues: ["football/nfl"] },
  ];
  function etWeekdayHour() {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23",
    }).formatToParts(new Date());
    const part = type => (parts.find(p => p.type === type) || {}).value;
    return { day: part("weekday"), hour: Number(part("hour")) };
  }
  function inWeekendSlot(league, now) {
    const slot = WEEKEND_SLOTS.find(s => s.days.includes(now.day) && now.hour >= s.from && now.hour < s.to);
    if (!slot || !slot.leagues.includes(league.key)) return false;
    const today = etToday();
    return (gamesByLeague.get(league.key) || []).some(g => g.dateET === today);
  }

  function boardScore(league, todayMs, now) {
    if (inWeekendSlot(league, now)) return 10 + seasonProgress(league, todayMs);
    if (league.competitions) {
      return internationalHasStakes(gamesByLeague.get(league.key) || []) ? 2 : -1;
    }
    return seasonProgress(league, todayMs);
  }

  // When each league usually has games on (Eastern, first kickoff less an
  // hour through the last final; `to` past 24 runs into the next morning).
  // Only a stand-in for leagues whose scoreboard isn't loaded: the Betting
  // page, or every league but the picked one on a filtered board. Rough is
  // fine, it only orders the filter chips and the board.
  const EVERY_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const WEEKEND = ["Sat", "Sun"];
  const EURO_WEEKEND = [{ days: WEEKEND, from: 6, to: 17 }, { days: ["Fri", "Mon"], from: 14, to: 17 }];
  const EURO_MIDWEEK = [{ days: ["Tue", "Wed", "Thu"], from: 11, to: 17 }];
  const EVENING_PRO = [{ days: EVERY_DAY, from: 18, to: 25 }, { days: WEEKEND, from: 12, to: 18 }];
  const COLLEGE_HOOPS = [{ days: EVERY_DAY, from: 18, to: 24 }, { days: WEEKEND, from: 11, to: 18 }];
  const GAME_WINDOWS = {
    "baseball/mlb": [{ days: EVERY_DAY, from: 12, to: 25 }],
    "football/nfl": [{ days: ["Sun"], from: 12, to: 24 }, { days: ["Mon", "Thu"], from: 19, to: 24 }],
    "football/college-football": [{ days: ["Sat"], from: 11, to: 25 }, { days: ["Tue", "Wed", "Thu", "Fri"], from: 18, to: 24 }],
    "basketball/mens-college-basketball": COLLEGE_HOOPS,
    "basketball/womens-college-basketball": COLLEGE_HOOPS,
    "soccer/eng.1": EURO_WEEKEND,
    "soccer/esp.1": EURO_WEEKEND,
    "soccer/ger.1": EURO_WEEKEND,
    "soccer/ita.1": EURO_WEEKEND,
    "soccer/fra.1": EURO_WEEKEND,
    "soccer/ned.1": EURO_WEEKEND,
    "soccer/uefa.champions": EURO_MIDWEEK,
    "soccer/uefa.europa": EURO_MIDWEEK,
    "soccer/usa.1": [{ days: ["Wed", "Sat"], from: 18, to: 25 }, { days: ["Sun"], from: 14, to: 23 }],
    "soccer/usa.nwsl": [{ days: ["Fri", "Sat", "Sun"], from: 12, to: 25 }],
    "soccer/usa.usl.1": [{ days: ["Wed", "Sat"], from: 18, to: 25 }],
    "soccer/usa.w.usl.1": [{ days: WEEKEND, from: 11, to: 22 }, { days: ["Wed"], from: 18, to: 22 }],
    "soccer/mex.1": [{ days: ["Fri", "Sat", "Sun"], from: 17, to: 25 }, { days: ["Tue", "Wed"], from: 19, to: 25 }],
    "basketball/nba": EVENING_PRO,
    "basketball/wnba": EVENING_PRO,
    "hockey/nhl": EVENING_PRO,
  };
  function inGameWindow(league, now) {
    const windows = GAME_WINDOWS[league.key] || [];
    const yesterday = EVERY_DAY[(EVERY_DAY.indexOf(now.day) + 6) % 7];
    return windows.some(w => (w.days.includes(now.day) && now.hour >= w.from && now.hour < w.to)
      || (w.days.includes(yesterday) && now.hour + 24 >= w.from && now.hour + 24 < w.to));
  }

  // How much a league is on right now: 4 in its weekend slot (see
  // WEEKEND_SLOTS), 3 a game live, 2 a game starting within
  // STARTING_SOON_MS, 1 games later today, 0 nothing left today. A league
  // with no scoreboard fetched in the last FRESH_GAMES_MS is guessed from
  // GAME_WINDOWS: 2 inside one.
  const STARTING_SOON_MS = 2 * 60 * 60 * 1000;
  const FRESH_GAMES_MS = 10 * 60 * 1000;
  function liveTier(league, todayMs, now) {
    if (inWeekendSlot(league, now)) return 4;
    const fresh = Date.now() - (gamesFetchedAt.get(league.key) || 0) < FRESH_GAMES_MS;
    const games = fresh && gamesByLeague.get(league.key);
    if (!games) return inSeason(league, todayMs) && inGameWindow(league, now) ? 2 : 0;
    if (games.some(g => g.state === "in")) return 3;
    const today = etToday();
    const upcoming = games.filter(g => g.state === "pre" && g.dateET === today && g.kickoffMs != null);
    if (upcoming.some(g => g.kickoffMs - Date.now() <= STARTING_SOON_MS)) return 2;
    return upcoming.length ? 1 : 0;
  }

  // Board and filter-chip order: what's on now first, then boardScore
  // (season progress) within each tier.
  function relevanceOrder() {
    const todayMs = Date.parse(etToday() + "T00:00:00Z");
    const now = etWeekdayHour();
    return new Map(LEAGUES.map(l => [l.key, liveTier(l, todayMs, now) * 100 + boardScore(l, todayMs, now)]));
  }

  // ---- Master render ----------------------------------------------------
  // ---- Browse by date ----------------------------------------------------
  // viewDate (YYYY-MM-DD, ET) puts one day's games on the board in place of the
  // live one: no Spotlight, strip or standings, and only leagues that played.
  // null is the live board, which is also what picking today gives. The date is
  // in the address (?date=), so a day can be linked and Back works.
  let viewDate = null;
  let dayHasLive = false;       // a late game still going when yesterday is on screen
  let dayAbort = null;
  let renderSeq = 0;            // a render that finishes after a newer one started is dropped
  const dayCache = new Map();   // "leagueKey|date" -> games, only once every one is final

  function validDay(s) {
    if (!/^20\d\d-\d\d-\d\d$/.test(s || "")) return null;
    const t = Date.parse(s + "T12:00:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null;
  }
  function shiftDay(s, days) {
    return new Date(Date.parse(s + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  }
  function dayFromUrl() {
    const day = validDay(new URLSearchParams(location.search).get("date"));
    return day && day !== etTodayStr() ? day : null;
  }

  function syncDayNav() {
    const input = $("#dayInput");
    if (!input) return;
    input.value = viewDate || etTodayStr();
    $("#dayToday").hidden = !viewDate;
  }

  function goToDay(day) {
    const next = day === etTodayStr() ? null : day;
    if (next === viewDate) { syncDayNav(); return; }
    const url = new URL(location.href);
    if (next) url.searchParams.set("date", next); else url.searchParams.delete("date");
    history.pushState(null, "", url);
    showDay(next);
  }

  function showDay(day) {
    viewDate = day;
    renderedFilter = null;   // the board is about something else now: skeletons first
    syncDayNav();
    renderSpotlight();
    renderTurnItOn();
    render();
  }

  function bindDayNav() {
    const input = $("#dayInput");
    if (!input) return;
    const step = days => goToDay(shiftDay(viewDate || etTodayStr(), days));
    $("#dayPrev").addEventListener("click", () => step(-1));
    $("#dayNext").addEventListener("click", () => step(1));
    $("#dayToday").addEventListener("click", () => goToDay(etTodayStr()));
    input.addEventListener("change", () => {
      const day = validDay(input.value);
      if (day) goToDay(day); else syncDayNav();
    });
    window.addEventListener("popstate", () => showDay(dayFromUrl()));
    viewDate = dayFromUrl();
    syncDayNav();
    if (viewDate) renderSpotlight();   // opened on a day: hide it before anything loads
  }

  // One league's games on one day, or null if ESPN couldn't be read.
  async function fetchDay(league, day, signal) {
    const cacheKey = league.key + "|" + day;
    if (dayCache.has(cacheKey)) return dayCache.get(cacheKey);
    const sources = league.competitions || [{ key: league.key }];
    const lists = await Promise.all(sources.map(async source => {
      try {
        const response = await fetch(ESPN + source.key + "/scoreboard?" + (league.scoreboardQuery || "limit=1000") +
          "&dates=" + day.replace(/-/g, ""), { cache: "no-store", signal });
        if (!response.ok) return null;
        return ((await response.json()).events || []).map(ev => {
          const g = parseEvent(ev, league.key, league.label);
          if (g && source.label) { g.competition = source.label; g.competitionKey = source.key; }
          return g;
        }).filter(g => g && g.dateET === day);
      } catch (e) {
        return null;
      }
    }));
    if (lists.every(list => list == null)) return null;
    const games = [].concat(...lists.filter(Boolean)).sort((a, b) => (a.kickoffMs || 0) - (b.kickoffMs || 0));
    if (day < etTodayStr() && lists.every(Boolean) && games.every(g => g.state === "post")) dayCache.set(cacheKey, games);
    return games;
  }

  async function renderDay(seq) {
    const board = $("#board");
    const day = viewDate;
    const list = filteredLeagues();
    if (renderedFilter !== activeFilter) {
      board.replaceChildren(...list.slice(0, 4).map(() => el("div", "skeleton")));
      renderedFilter = activeFilter;
    }
    if (dayAbort) dayAbort.abort();
    const ctrl = dayAbort = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 12000);
    const results = await Promise.all(list.map(async league => ({ league, games: await fetchDay(league, day, ctrl.signal) })));
    clearTimeout(timeout);
    if (seq !== renderSeq) return;

    const failed = results.filter(r => !r.games).map(r => r.league.label);
    const played = results.filter(r => r.games && r.games.length);
    dayHasLive = played.some(r => r.games.some(g => g.state === "in"));
    // Leagues with one of my teams playing that day come first.
    played.sort((a, b) => b.games.some(g => g.isMyGame) - a.games.some(g => g.isMyGame));
    const count = played.reduce((n, r) => n + r.games.length, 0);

    const head = el("div", "day-head");
    head.appendChild(el("h2", "", esc(new Date(day + "T12:00:00Z").toLocaleDateString("en-US",
      { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }))));
    if (count) head.appendChild(el("p", "", count === 1 ? "1 game" : count + " games"));
    const nodes = [head];
    if (failed.length) nodes.push(el("div", "error", esc("Couldn't load " + failed.join(", ") + ". Refresh to try again.")));
    if (!count && !failed.length) nodes.push(el("div", "empty", "No games on this day."));
    played.forEach(({ league, games }) => {
      const section = el("section", "league");
      section.dataset.leagueKey = league.key;
      const top = el("div", "league-head");
      top.appendChild(el("div", "league-name", esc(league.label)));
      const grid = el("div", "games-grid");
      fillGameGrid(grid, games.slice());
      section.append(top, grid);
      nodes.push(section);
    });
    board.replaceChildren(...nodes);
  }

  let renderedFilter = null; // filter the board was last built for (see render)
  async function render() {
    const board = $("#board");
    const seq = ++renderSeq;
    if (board && viewDate) return renderDay(seq);
    if (board) {
      const list = activeFilter === "all"
        ? LEAGUES
        : LEAGUES.filter(l => l.key === activeFilter);

      // Skeletons only when there's nothing useful on screen (first paint, or
      // a different filter). The periodic re-render keeps the current board up
      // and swaps it for the fresh one in a single step — no blank/skeleton flash.
      if (!board.children.length || renderedFilter !== activeFilter) {
        board.innerHTML = "";
        list.forEach(() => board.appendChild(el("div", "skeleton")));
      }
      renderedFilter = activeFilter;

      const fifaReady = loadFifaTop();
      const results = await Promise.allSettled(list.map(loadLeague));
      await fifaReady;
      if (seq !== renderSeq) return;
      const fresh = results.filter(r => r.status === "fulfilled" && r.value).map(r => r.value);
      // What's on now first (see relevanceOrder); ties keep LEAGUES order
      // (the sort is stable). The filter chips follow the same order.
      const scoreOf = relevanceOrder();
      fresh.sort((a, b) => scoreOf.get(b.dataset.leagueKey) - scoreOf.get(a.dataset.leagueKey));
      if (fresh.length) {
        board.replaceChildren(...fresh);
      } else if (!board.querySelector(".league")) {
        // Nothing to show and nothing already on screen: report the failure.
        // If a good board is already up, a failed refresh leaves it alone.
        board.replaceChildren(el("div", "error", "Couldn't load any league. Check your connection and refresh."));
      }
      renderSpotlight();
      renderTurnItOn();
    } else if ($("#nflOdds")) {
      await refreshNflGamesForOdds();
    }
    orderFilters();
    renderValueScreen();
    renderTeamContext();
    renderNflOdds();
    loadNflOdds(); // gamesByLeague("football/nfl") just refreshed above — pick up new/dropped games
    stamp();
  }

  function stamp() {
    const updated = $("#updated");
    if (!updated) return;
    const now = new Date();
    const txt = now.toLocaleString("en-US", {
      timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit",
      weekday: "short", month: "short", day: "numeric", timeZoneName: "short"
    });
    updated.textContent = "Updated " + txt;
  }

  // ---- Filters ----------------------------------------------------------
  function buildFilters() {
    const nav = $("#filters");
    if (!nav) return; // no league filter on this page (e.g. Models)
    nav.innerHTML = "";
    const mk = (key, label) => {
      const b = el("button", "chip", label);
      b.type = "button";
      b.dataset.league = key;
      b.setAttribute("aria-pressed", key === activeFilter ? "true" : "false");
      b.addEventListener("click", () => {
        activeFilter = key;
        try { localStorage.setItem(FILTER_STORAGE_KEY, key); } catch (e) { /* private mode, etc. */ }
        [...nav.children].forEach(c => c.setAttribute("aria-pressed", c === b ? "true" : "false"));
        renderTurnItOn();
        renderExpertPicks();
        loadExpertPicks();
        renderPicksBoard();
        renderValueScreen();
        loadValueScreen();
        renderTeamContext();
        loadTeamContext();
        renderNflOdds();
        loadNflOdds();
        render();
      });
      return b;
    };
    nav.appendChild(mk("all", "All"));
    LEAGUES.forEach(l => nav.appendChild(mk(l.key, l.label)));
    orderFilters();
  }

  // "All" first, then the leagues by relevanceOrder. Re-run as scores come
  // in, so the row follows the day, but never while the pointer (or a tap's
  // lingering :hover) is on it, so a chip can't slide out from under a click.
  function orderFilters() {
    const nav = $("#filters");
    if (!nav || nav.matches(":hover")) return;
    const scoreOf = relevanceOrder();
    const chips = [...nav.children];
    const rank = c => (c.dataset.league === "all" ? Infinity : scoreOf.get(c.dataset.league));
    const sorted = chips.slice().sort((a, b) => rank(b) - rank(a));
    if (sorted.some((c, i) => c !== chips[i])) nav.replaceChildren(...sorted);
  }

  // ---- MLB Value Screen (model vs market) -------------------------------
  // Moved here from The McBoop Daily when its Sports tab was retired — this is
  // now the only place the screen exists. Market lines come from /api/odds
  // (the BetExplorer proxy in _worker.js, since the browser can't fetch
  // betexplorer.com). The model is computed IN THE BROWSER from
  // statsapi.mlb.com (CORS-open): the same v2 starter- and park-adjusted
  // model scripts/daily_mlb_model.py (in the live-sports-feeds skill) runs.
  const STATS = "https://statsapi.mlb.com/api/v1";
  const VALUE_REFRESH_MS = 6 * 60 * 1000;
  const HOME_ADJ = 4.0;   // points added to the home team's model%
  const EDGE_MIN = 4.0;   // points of edge required to call VALUE/FADE
  const CHECK_GAP = 10.0; // |edge| above this -> CHECK (model blind spot)
  const MIN_IP = 20.0;    // starter needs this many IP before RA9 is trusted
  const pitcherRa9Cache = new Map();

  // Park factors (runs, 100 = neutral), keyed by the HOME team's statsapi
  // abbreviation — a multi-year composite from public park-factor aggregators
  // (FanGraphs Guts / RotoWire), fixed like the Pythagenpat constant below
  // rather than fetched live (no free CORS-open park-factor API exists).
  // Refresh occasionally; not season-recalculated automatically.
  const PARK_FACTOR = {
    ATH: 108, ATL: 98, AZ: 102, BAL: 96, BOS: 105, CHC: 91, CIN: 104, CLE: 102, COL: 133, CWS: 96,
    DET: 105, HOU: 99, KC: 105, LAA: 100, LAD: 98, MIA: 106, MIL: 97, MIN: 106, NYM: 95, NYY: 98,
    PHI: 106, PIT: 101, SD: 95, SEA: 81, SF: 90, STL: 97, TB: 100, TEX: 95, TOR: 99, WSH: 102,
  };

  // Pythagenpat exponent (the Smyth/Patriot refinement over a fixed
  // Pythagorean exponent): exponent = (total expected runs in the game,
  // both teams combined) ^ 0.287, instead of staying fixed at 1.83 — at a
  // neutral park (factor 100) this lands almost exactly back on 1.83, so it
  // only pulls away from that baseline when the park does. A pitcher's park
  // lowers the exponent, compressing win probabilities toward 50/50 (fewer
  // expected runs means more of the outcome is noise); a hitter's park
  // raises it, spreading them apart (more runs to work with means the
  // better team's edge shows up more reliably). This is also the ONLY place
  // park factor can matter here — applying it as a flat multiplier to both
  // teams' expected runs would cancel out in the homeExp/awayExp ratio
  // below, so it has to act on the exponent instead.
  function pythagenpatExp(rpg) {
    return Math.pow(rpg, 0.287);
  }

  async function fetchJSON(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  function r1(x) { return Math.round(x * 10) / 10; }

  function etTodayStr() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
    } catch (e) {
      const d = new Date();
      const p2 = n => (n < 10 ? "0" : "") + n;
      return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
    }
  }

  // Season Pythagorean win expectancy — the v1 fallback used when a probable
  // starter is unannounced or hasn't thrown MIN_IP yet. Exponent is passed in
  // (see pythagenpatExp) rather than a fixed constant.
  function pyth(rs, ra, exp) {
    if (!rs || !ra) return null;
    return 1.0 / (1.0 + Math.pow(ra / rs, exp));
  }

  async function pitcherRa9(pid) {
    if (pitcherRa9Cache.has(pid)) return pitcherRa9Cache.get(pid);
    let ra9 = null;
    const d = await fetchJSON(STATS + "/people/" + pid +
      "/stats?stats=season&group=pitching&season=" + new Date().getFullYear() +
      "&sportId=1&gameType=R");
    try {
      const splits = (d && d.stats && d.stats[0] && d.stats[0].splits) || [];
      if (splits.length) {
        const st = splits[0].stat || {};
        const ip = parseFloat(st.inningsPitched);
        if (isFinite(ip) && ip >= MIN_IP) {
          const runs = st.runs != null ? st.runs : st.earnedRuns;
          if (runs != null) ra9 = runs * 9.0 / ip;
        }
      }
    } catch (e) {
      ra9 = null;
    }
    pitcherRa9Cache.set(pid, ra9);
    return ra9;
  }

  // Full v2 screen for today (ET): market from /api/odds, model from statsapi.
  async function computeValueScreen() {
    const today = etTodayStr();
    const year = today.slice(0, 4);
    const [sched, stand, odds] = await Promise.all([
      fetchJSON(STATS + "/schedule?sportId=1&date=" + today + "&hydrate=team,probablePitcher"),
      fetchJSON(STATS + "/standings?leagueId=103,104&season=" + year + "&standingsTypes=regularSeason"),
      fetchJSON("/api/odds?date=" + today),
    ]);

    const stMap = {};
    let rsTot = 0, gTot = 0;
    ((stand && stand.records) || []).forEach(rec => (rec.teamRecords || []).forEach(tr => {
      const team = tr.team || {};
      stMap[team.id] = { rs: tr.runsScored, ra: tr.runsAllowed, g: tr.gamesPlayed };
      if (tr.runsScored && tr.gamesPlayed) { rsTot += tr.runsScored; gTot += tr.gamesPlayed; }
    }));
    const lg9 = gTot ? rsTot / gTot : 4.50;

    const board = {};
    ((odds && odds.games) || []).forEach(g => {
      const k = g.away + "|" + g.home;
      if (!(k in board)) board[k] = g;
    });

    const games = [];
    for (const day of (sched && sched.dates) || []) {
      for (const g of day.games || []) {
        const a = g.teams.away, h = g.teams.home;
        const at = a.team || {}, ht = h.team || {};
        const gd = g.gameDate || "";
        const row = {
          away: at.name || "", home: ht.name || "",
          awayAbbr: at.abbreviation || "", homeAbbr: ht.abbreviation || "",
          time: gd ? new Date(gd).toLocaleTimeString("en-US",
            { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) : "",
          awaySt: (a.probablePitcher && { id: a.probablePitcher.id, name: a.probablePitcher.fullName }) || null,
          homeSt: (h.probablePitcher && { id: h.probablePitcher.id, name: h.probablePitcher.fullName }) || null,
        };

        const mkt = board[row.away + "|" + row.home];
        if (!mkt) { row.call = "NO MARKET LINE"; games.push(row); continue; }
        row.away_ml = mkt.away_ml;
        row.home_ml = mkt.home_ml;

        // De-vig the market into a fair pair that sums to 100%.
        const aF = mkt.away_implied_pct, hF = mkt.home_implied_pct;
        const awayFair = aF / (aF + hF) * 100;
        row.awayFair = r1(awayFair);
        row.homeFair = r1(100 - awayFair);

        const sa = stMap[at.id] || {}, sh = stMap[ht.id] || {};
        const ar = row.awaySt ? await pitcherRa9(row.awaySt.id) : null;
        const hr = row.homeSt ? await pitcherRa9(row.homeSt.id) : null;
        const pf = (PARK_FACTOR[row.homeAbbr] || 100) / 100;
        let awayModel, homeModel, exp;
        if (ar != null && hr != null && sa.rs && sh.rs && sa.g && sh.g) {
          // v2: matchup-adjusted expected runs (mirrored pair, sums to 100%),
          // scaled by the home park's run-scoring factor
          const awayExp = (sa.rs / sa.g) * (hr / lg9) * pf;
          const homeExp = (sh.rs / sh.g) * (ar / lg9) * pf;
          exp = pythagenpatExp(awayExp + homeExp);
          const pA = 1.0 / (1.0 + Math.pow(homeExp / awayExp, exp));
          awayModel = pA * 100 - HOME_ADJ;
          homeModel = (1 - pA) * 100 + HOME_ADJ;
          row.adj = {
            away: row.awaySt.name, awayRa9: r1(ar),
            home: row.homeSt.name, homeRa9: r1(hr), lg: r1(lg9),
          };
        } else {
          // v1 fallback: independent season Pythagorean per team, using the
          // park factor (via league-average RPG) as the exponent's only input
          exp = pythagenpatExp(2 * lg9 * pf);
          const ap = pyth(sa.rs, sa.ra, exp), hp = pyth(sh.rs, sh.ra, exp);
          if (ap == null || hp == null) { row.call = "NO MODEL"; games.push(row); continue; }
          awayModel = ap * 100 - HOME_ADJ;
          homeModel = hp * 100 + HOME_ADJ;
        }
        row.park = { abbr: row.homeAbbr, factor: Math.round(pf * 100), exp: r1(exp) };

        const awayEdge = r1(awayModel - row.awayFair);
        const homeEdge = r1(homeModel - row.homeFair);
        // callSide records which team the call is about ("away"/"home"/null for
        // CHECK and NO EDGE, which aren't about either side specifically) so
        // explainCall() can pull that team's own numbers without re-parsing
        // the "VALUE CIN" string.
        let call, callSide = null;
        if (Math.max(Math.abs(awayEdge), Math.abs(homeEdge)) >= CHECK_GAP) call = "CHECK";
        else if (awayEdge >= EDGE_MIN) { call = "VALUE " + row.awayAbbr; callSide = "away"; }
        else if (homeEdge >= EDGE_MIN) { call = "VALUE " + row.homeAbbr; callSide = "home"; }
        else if (awayEdge <= -EDGE_MIN) { call = "FADE " + row.awayAbbr; callSide = "away"; }
        else if (homeEdge <= -EDGE_MIN) { call = "FADE " + row.homeAbbr; callSide = "home"; }
        else call = "NO EDGE";

        row.awayModel = r1(awayModel);
        row.homeModel = r1(homeModel);
        row.awayEdge = awayEdge;
        row.homeEdge = homeEdge;
        row.call = call;
        row.callSide = callSide;
        games.push(row);
      }
    }
    return games;
  }

  // ---- MLB Team Context (soft factors, no model) --------------------------
  // Lives on the Betting page. A port of BettingEdge's live slate
  // (github.com/McBoop69420/BettingEdge): schedule fatigue, road trips, next
  // off day and travel, lineup workload, and its wave-1 fatigue/rest flag. The
  // maths is in team-context.js (DOM-free, unit-tested); this part fetches,
  // caches and draws it. Doesn't feed the MLB model on Models.
  //
  // Three kinds of request per load, all statsapi.mlb.com (CORS-open):
  //   1. one schedule range, 30 days back to 21 ahead, trimmed with `fields`
  //      (~190 KB) — history for fatigue/road trips, future for off days/travel
  //   2. the chosen day's schedule with team abbreviations and posted lineups
  //   3. fielding game logs for every posted starter, 40 players a request, to
  //      count starts in the 10 days before — BettingEdge downloads every box
  //      score in that window instead (~150 games, ~25 MB), too heavy for a page.
  const TEAM_CTX_FIELDS = "dates,date,games,gamePk,gameType,gameDate,officialDate,status,detailedState," +
    "codedGameState,teams,away,home,team,id,name,venue,gameNumber";
  const STARTS_CHUNK = 40;
  const startsCache = new Map();   // date + "|" + playerId -> starts in the 10 days before date
  let teamCtxDate = null;          // the date picker's value; null = today (ET)
  let teamCtxSeq = 0;              // only the newest load may draw

  function teamCtxDay() { return teamCtxDate || etTodayStr(); }

  async function fetchStarts(date, ids) {
    const TC = window.TeamContext;
    const missing = ids.filter(id => !startsCache.has(date + "|" + id));
    const from = TC.addDays(date, -TC.LINEUP_WINDOW_DAYS), to = TC.addDays(date, -1);
    const chunks = [];
    for (let i = 0; i < missing.length; i += STARTS_CHUNK) chunks.push(missing.slice(i, i + STARTS_CHUNK));
    await Promise.all(chunks.map(async chunk => {
      const json = await fetchJSON(STATS + "/people?personIds=" + chunk.join(",") +
        "&hydrate=stats(group=[fielding],type=[gameLog],startDate=" + from + ",endDate=" + to +
        ",gameType=[" + TC.COUNTED_GAME_TYPES.join(",") + "])" +
        "&fields=people,id,stats,splits,stat,gamesStarted,game,gamePk");
      if (!json) return; // leave them uncounted; the next refresh retries
      TC.startsFromPeople(json).forEach((n, id) => startsCache.set(date + "|" + id, n));
    }));
    const starts = new Map();
    ids.forEach(id => {
      const n = startsCache.get(date + "|" + id);
      if (n != null) starts.set(id, n);
    });
    return starts;
  }

  async function computeTeamContext(date) {
    const TC = window.TeamContext;
    const from = TC.addDays(date, -TC.HISTORY_DAYS), to = TC.addDays(date, TC.FUTURE_DAYS);
    const [rangeJson, dayJson] = await Promise.all([
      fetchJSON(STATS + "/schedule?sportId=1&startDate=" + from + "&endDate=" + to + "&fields=" + TEAM_CTX_FIELDS),
      fetchJSON(STATS + "/schedule?sportId=1&date=" + date + "&hydrate=team,lineups"),
    ]);
    if (!rangeJson || !dayJson) throw new Error("MLB schedule unavailable");
    const games = TC.scheduleGames(rangeJson);
    const slate = TC.scheduleGames(dayJson);
    const ids = [...new Set(slate.flatMap(g => (g.awayLineup || []).concat(g.homeLineup || [])).map(p => p.id))];
    const starts = ids.length ? await fetchStarts(date, ids) : new Map();
    const next = games.find(g => g.date > date && !g.off);
    return { date, rows: TC.buildSlate(games, slate, date, starts), nextDate: next ? next.date : null };
  }

  function fmtDay(date, weekday) {
    const opts = { timeZone: "UTC", month: "short", day: "numeric" };
    if (weekday) opts.weekday = "short";
    return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", opts);
  }

  function fmtStartEt(iso) {
    if (!iso) return "TBD";
    return new Date(iso).toLocaleTimeString("en-US",
      { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  }

  const TIER_NOTE = {
    burnt: "70+: no rest and a packed week",
    stressed: "45 to 69",
    elevated: "25 to 44",
    fresh: "under 25: rested",
  };

  function teamCtxSideCells(row, s, isAway) {
    const abbr = isAway ? row.game.awayAbbr : row.game.homeAbbr;
    const team = "<strong>" + esc(abbr) + '</strong> <span class="value-note">' + (isAway ? "away" : "home") + "</span>";
    const f = s.fatigue;
    if (!f) {
      return "<td>" + team + '</td><td colspan="7" class="value-note">' +
        (row.game.off ? esc(row.game.status) : "—") + "</td>";
    }
    const fatigue = '<span class="tier tier--' + f.tier + '" title="' + TIER_NOTE[f.tier] + '">' +
      f.score + " " + f.tier + "</span>";
    let rest = f.offDays == null ? "—" : f.offDays === 0
      ? '0 <span class="value-note">(back-to-back)</span>' : String(f.offDays);
    if (f.gamesToday >= 2) rest += ' <span class="value-note">· DH today</span>';
    const recent = f.gamesPrev3d + " / " + f.gamesPrev7d + " / " + s.games10d;
    const road = isAway
      ? f.roadStreak + (f.roadStreak === 1 ? " game" : " games") +
        (s.roadDays != null ? ' <span class="value-note">· day ' + s.roadDays + "</span>" : "")
      : '<span class="value-note">home</span>';
    const off = s.nextOff
      ? fmtDay(s.nextOff.date) + ' <span class="value-note">(+' + s.nextOff.inDays + ")</span>"
      : '<span class="value-note">none in 21d</span>';
    const travel = !s.travel ? '<span class="value-note">none scheduled</span>'
      : s.travel.inDays === 0 ? '<span class="ctx-hot">after tonight</span>'
      : "in " + s.travel.inDays + "d";
    const lineup = s.lineup && s.lineup.mean != null
      ? "avg " + s.lineup.mean.toFixed(1) + ' <span class="value-note">· med ' + s.lineup.median + "</span>"
      : '<span class="value-note">' + (s.lineup ? "starts unavailable" : "not posted") + "</span>";
    return "<td>" + team + "</td><td>" + fatigue + "</td><td>" + rest + "</td><td>" + recent + "</td><td>" +
      road + "</td><td>" + off + "</td><td>" + travel + "</td><td>" + lineup + "</td>";
  }

  function teamCtxRowsHtml() {
    const games = teamCtx && teamCtx.rows;
    if (!games) {
      return '<tr><td colspan="9" class="value-empty">' +
        (teamCtxLoading ? "Loading slate&hellip;" : "MLB schedule unavailable right now.") + "</td></tr>";
    }
    if (!games.length) {
      const next = teamCtx.nextDate
        ? ' <button type="button" class="ctx-btn" data-ctx-date="' + teamCtx.nextDate + '">Next slate: ' +
          fmtDay(teamCtx.nextDate, true) + " &rarr;</button>"
        : " None in the next three weeks either.";
      return '<tr><td colspan="9" class="value-empty">No MLB games on ' + fmtDay(teamCtx.date, true) + "." +
        next + "</td></tr>";
    }
    return games.map(row => {
      const g = row.game;
      const notes = [];
      if (g.off) notes.push('<span class="value-note">' + esc(g.status) + "</span>");
      if (row.flag) {
        const abbr = row.flag.side === "away" ? g.awayAbbr : g.homeAbbr;
        notes.push('<span class="call call--value" title="Wave-1 fatigue/rest rule">Rest edge ' + esc(abbr) + "</span>");
      }
      if (row.travelFlag) {
        notes.push('<span class="value-note">only ' + esc(row.travelFlag === "away" ? g.awayAbbr : g.homeAbbr) +
          " travels after tonight</span>");
      }
      if (row.lineupEdge != null) {
        notes.push('<span class="value-note">lineup starts A&minus;H ' + (row.lineupEdge > 0 ? "+" : "") +
          row.lineupEdge.toFixed(1) + "</span>");
      }
      const match = '<td rowspan="2" class="ctx-match"><strong>' + esc(g.awayAbbr) + " @ " + esc(g.homeAbbr) +
        '</strong><br><span class="value-note">' + fmtStartEt(g.start) +
        (g.gameNumber > 1 ? " · game " + g.gameNumber : "") + "</span>" +
        (notes.length ? "<br>" + notes.join("<br>") : "") + "</td>";
      return '<tr class="ctx-away">' + match + teamCtxSideCells(row, row.away, true) + "</tr>" +
        '<tr class="ctx-home">' + teamCtxSideCells(row, row.home, false) + "</tr>";
    }).join("");
  }

  function teamCtxFlagsHtml() {
    const rows = (teamCtx && teamCtx.rows) || [];
    const flagged = rows.filter(r => r.flag);
    if (!flagged.length) {
      return rows.length ? '<p class="value-note">No rest-edge flags on this slate. The rule needs a burnt team ' +
        "(70+) against a fresh one (under 25) holding at least " +
        window.TeamContext.WAVE1_MIN_REST_ADVANTAGE_DAYS + " more days of rest, which is rare: an " +
        "ordinary run of daily games already scores 79, and a team only reads fresh after two or more " +
        "days off.</p>" : "";
    }
    const days = f => (f.offDays == null ? "?" : f.offDays) + (f.offDays === 1 ? " day off" : " days off");
    return flagged.map(r => {
      const g = r.game;
      const away = { abbr: g.awayAbbr, f: r.away.fatigue }, home = { abbr: g.homeAbbr, f: r.home.fatigue };
      const pick = r.flag.side === "away" ? away : home, fade = r.flag.side === "away" ? home : away;
      return '<p><span class="call call--value">' + esc(pick.abbr) + " ML</span> " +
        esc(pick.abbr) + " fresh (" + pick.f.score + ", " + days(pick.f) + ") vs " +
        esc(fade.abbr) + " burnt (" + fade.f.score + ", " + days(fade.f) + ") &middot; +" +
        r.flag.restAdvantageDays + " days rest advantage</p>";
    }).join("");
  }

  // Same "rides along with the MLB filter" rule as the Value Screen.
  function teamCtxVisible() {
    return activeFilter === "all" || activeFilter === "baseball/mlb";
  }

  function renderTeamContext() {
    const panel = $("#teamContext");
    if (!panel) return;
    const visible = teamCtxVisible();
    panel.style.display = visible ? "" : "none";
    if (!visible) return;

    const input = $("#teamCtxDate");
    if (input && document.activeElement !== input) input.value = teamCtxDay();
    $("#teamCtxBody").innerHTML = teamCtxRowsHtml();
    $("#teamCtxFlags").innerHTML = teamCtxFlagsHtml();
    const meta = $("#teamCtxMeta");
    const rows = teamCtx && teamCtx.rows;
    if (!rows) {
      meta.textContent = teamCtxLoading ? "Loading slate…" : "Slate unavailable";
      return;
    }
    const sides = rows.flatMap(r => [r.away.fatigue, r.home.fatigue]).filter(Boolean);
    const b2b = sides.filter(f => f.offDays === 0).length;
    const flags = rows.filter(r => r.flag).length;
    meta.textContent = fmtDay(teamCtx.date, true) + " · " + rows.length + (rows.length === 1 ? " game · " : " games · ") +
      b2b + " on a back-to-back · " + flags + (flags === 1 ? " flag" : " flags");
  }

  async function loadTeamContext() {
    if (!$("#teamContext")) return; // panel doesn't exist on this page (e.g. Games)
    if (!teamCtxVisible() || !window.TeamContext) return;
    const date = teamCtxDay();
    const seq = ++teamCtxSeq;
    if (teamCtx && teamCtx.date !== date) teamCtx = null; // never show another day's slate under this date
    teamCtxLoading = true;
    renderTeamContext();
    try {
      const result = await computeTeamContext(date);
      if (seq === teamCtxSeq) teamCtx = result;
    } catch (e) {
      // Keep showing the last good slate for this date rather than blanking the panel.
    } finally {
      if (seq === teamCtxSeq) teamCtxLoading = false;
    }
    if (seq === teamCtxSeq) renderTeamContext();
  }

  function setTeamCtxDate(date) {
    teamCtxDate = !date || date === etTodayStr() ? null : date;
    loadTeamContext();
  }

  function bindTeamContext() {
    const panel = $("#teamContext");
    if (!panel) return;
    const input = $("#teamCtxDate");
    input.addEventListener("change", () => { if (input.value) setTeamCtxDate(input.value); });
    panel.addEventListener("click", e => {
      const btn = e.target.closest("[data-ctx-date]");
      if (!btn) return;
      setTeamCtxDate(btn.dataset.ctxDate === "today" ? null : btn.dataset.ctxDate);
    });
  }

  function callClass(call) {
    if (call.indexOf("VALUE") === 0) return "call--value";
    if (call.indexOf("FADE") === 0) return "call--fade";
    if (call === "CHECK") return "call--check";
    return "call--none";
  }

  // Plain-language reason for this row's Call, so "VALUE CIN" or "CHECK"
  // doesn't require re-deriving the math by eye.
  function explainCall(row) {
    const driver = row.adj
      ? "starters " + row.adj.away + " (RA9 " + row.adj.awayRa9 + ") vs " +
        row.adj.home + " (RA9 " + row.adj.homeRa9 + ", league avg " + row.adj.lg + ")"
      : "season-long Pythagorean win expectancy — starter data was thin or unannounced";
    const parkNote = row.park
      ? " and " + row.park.abbr + "'s park factor (" + row.park.factor + ", exponent " + row.park.exp + ")"
      : "";
    if (row.callSide) {
      const away = row.callSide === "away";
      const abbr = away ? row.awayAbbr : row.homeAbbr;
      const model = away ? row.awayModel : row.homeModel;
      const fair = away ? row.awayFair : row.homeFair;
      const edge = away ? row.awayEdge : row.homeEdge;
      const isValue = row.call.indexOf("VALUE") === 0;
      return abbr + "'s model% (" + model + ") " + (isValue ? "beats" : "trails") +
        " the market's fair% (" + fair + ") by " + Math.abs(edge).toFixed(1) + " points, past the " +
        (isValue ? "+" : "−") + EDGE_MIN + " threshold, based on " + driver + parkNote + ".";
    }
    if (row.call === "CHECK") {
      const gap = Math.max(Math.abs(row.awayEdge), Math.abs(row.homeEdge)).toFixed(1);
      return "Model and market disagree by " + gap + " points — beyond the ±" + CHECK_GAP +
        " sanity limit, which usually means the model is off (based on " + driver + parkNote +
        ") rather than a real edge. Worth a second look before trusting either number.";
    }
    return "Model (" + row.awayModel + "/" + row.homeModel + ") and market (" + row.awayFair + "/" +
      row.homeFair + ") are within " + EDGE_MIN + " points of each other, based on " + driver + parkNote +
      " — no disagreement worth flagging.";
  }

  function valueSlateRowsHtml() {
    const games = valueScreen && valueScreen.games;
    if (!games) {
      return '<tr><td colspan="6" class="value-empty">' +
        (valueScreenLoading ? "Loading live slate&hellip;" : "Live slate unavailable right now.") +
        "</td></tr>";
    }
    if (!games.length) {
      return '<tr><td colspan="6" class="value-empty">No MLB games scheduled today.</td></tr>';
    }
    // Biggest disagreement with the market first — that is the whole point.
    const sorted = games.slice().sort((x, y) =>
      Math.max(Math.abs(y.awayEdge || 0), Math.abs(y.homeEdge || 0)) -
      Math.max(Math.abs(x.awayEdge || 0), Math.abs(x.homeEdge || 0)));

    return sorted.map(r => {
      const match = "<strong>" + esc(r.awayAbbr) + " @ " + esc(r.homeAbbr) + "</strong>" +
        (r.time ? ' <span class="value-note">' + esc(r.time) + "</span>" : "");
      if (!r.away_ml) {
        return "<tr><td>" + match + '</td><td colspan="4" class="value-note">no market line yet</td>' +
          '<td><span class="call call--none">' + esc(r.call) + "</span></td></tr>";
      }
      const hot = Math.max(Math.abs(r.awayEdge || 0), Math.abs(r.homeEdge || 0)) >= EDGE_MIN;
      let html = "<tr>" +
        "<td>" + match + "</td>" +
        "<td>" + esc(r.away_ml) + "/" + esc(r.home_ml) + "</td>" +
        "<td>" + esc(r.awayFair) + "/" + esc(r.homeFair) + "</td>" +
        "<td>" + esc(r.awayModel) + "/" + esc(r.homeModel) + "</td>" +
        '<td class="' + (hot ? "edge-hot" : "") + '">' + esc(r.awayEdge) + "/" + esc(r.homeEdge) + "</td>" +
        '<td><span class="call ' + callClass(r.call) + '">' + esc(r.call) + "</span></td>" +
        "</tr>";
      html += '<tr class="value-starters"><td colspan="6"><span class="value-note">' +
        esc(explainCall(r)) + "</span></td></tr>";
      return html;
    }).join("");
  }

  // The screen is MLB-only, so it rides along with the "All" and MLB filters
  // and hides for every other league.
  function valueScreenVisible() {
    return activeFilter === "all" || activeFilter === "baseball/mlb";
  }

  function renderValueScreen() {
    const panel = $("#valueScreen");
    if (!panel) return;
    const visible = valueScreenVisible();
    panel.style.display = visible ? "" : "none";
    if (!visible) return;

    $("#valueSlateBody").innerHTML = valueSlateRowsHtml();
    const meta = $("#valueScreenMeta");
    const games = valueScreen && valueScreen.games;
    if (!games) {
      meta.textContent = valueScreenLoading ? "Loading slate…" : "Slate unavailable";
      return;
    }
    const priced = games.filter(g => g.away_ml).length;
    const calls = games.filter(g => g.call &&
      (g.call.indexOf("VALUE") === 0 || g.call.indexOf("FADE") === 0)).length;
    meta.textContent = games.length + " games · " + priced + " priced · " + calls + " calls";
  }

  async function loadValueScreen() {
    if (!$("#valueScreen")) return; // panel doesn't exist on this page (e.g. Games)
    if (valueScreenLoading || !valueScreenVisible()) return;
    valueScreenLoading = true;
    renderValueScreen();
    try {
      const games = await computeValueScreen();
      valueScreen = { games, fetchedAt: Date.now() };
    } catch (e) {
      // Keep showing the last good slate rather than blanking the panel.
    } finally {
      valueScreenLoading = false;
    }
    renderValueScreen();
  }

  // ---- NFL Odds (market only, no model) ----------------------------------
  // No MLB-style model here: there's no equivalent "starter-adjusted" stat to
  // build one from, and BetExplorer (the MLB market source) has no NFL/
  // American football section at all. Odds instead come straight from ESPN's
  // own summary endpoint (site.api.espn.com, CORS-open, confirmed — the same
  // host every other fetch on this page already uses), which carries
  // DraftKings' moneyline, spread and total via `pickcenter`. `spread` is the
  // home team's line (-7.5 = home favored by 7.5). Games come from gamesByLeague
  // (already fetched for the NFL board section) rather than a second
  // schedule call.
  function formatAmericanOdds(value) {
    const odds = Number(value);
    if (!Number.isFinite(odds) || odds === 0) return null;
    return (odds > 0 ? "+" : "") + String(odds);
  }
  function americanImpliedPercent(oddsText) {
    const odds = Number(String(oddsText == null ? "" : oddsText).replace(/[^0-9+.-]/g, ""));
    if (!Number.isFinite(odds) || odds === 0) return null;
    return odds > 0 ? 100 / (odds + 100) * 100 : Math.abs(odds) / (Math.abs(odds) + 100) * 100;
  }

  // The favorite and its line ("JAX -7.5"), "PK" for a pick'em; falls back to
  // ESPN's own label when the number is missing.
  function formatSpread(market, awayAbbr, homeAbbr) {
    const spread = market.spread == null || market.spread === "" ? NaN : Number(market.spread);
    if (!Number.isFinite(spread)) return market.details && market.details !== "EVEN" ? String(market.details) : null;
    if (spread === 0) return "PK";
    return (spread < 0 ? homeAbbr : awayAbbr) + " −" + Math.abs(spread);
  }

  async function computeNflOdds() {
    const games = (gamesByLeague.get("football/nfl") || []).filter(g => g.state !== "post");
    const rows = await Promise.all(games.map(async g => {
      const row = {
        away: g.away.abbr, home: g.home.abbr, kickoffMs: g.kickoffMs,
        time: g.state === "in" ? g.statusText : g.startTime,
      };
      const summary = await fetchJSON(ESPN + "football/nfl/summary?event=" + g.eventId);
      const market = summary && summary.pickcenter && summary.pickcenter[0];
      if (!market) return row;
      row.spread = formatSpread(market, g.away.abbr, g.home.abbr);
      const total = Number(market.overUnder);
      if (Number.isFinite(total) && total > 0) {
        row.total = String(total);
        row.overOdds = formatAmericanOdds(market.overOdds);
        row.underOdds = formatAmericanOdds(market.underOdds);
      }
      row.awayMl = formatAmericanOdds(market.awayTeamOdds && market.awayTeamOdds.moneyLine);
      row.homeMl = formatAmericanOdds(market.homeTeamOdds && market.homeTeamOdds.moneyLine);
      const aImp = americanImpliedPercent(row.awayMl);
      const hImp = americanImpliedPercent(row.homeMl);
      if (aImp != null && hImp != null) {
        // De-vig into a fair pair that sums to 100%, same as the MLB screen.
        row.awayPct = r1(aImp / (aImp + hImp) * 100);
        row.homePct = r1(100 - row.awayPct);
      }
      return row;
    }));
    // Chronological, not ESPN's default order (which groups by something else
    // entirely — a live game and a day-old Thursday game both ended up ahead
    // of Sunday's early slate). Any market-only odds panel added for another
    // sport later should sort the same way.
    return rows.sort((a, b) => (a.kickoffMs || 0) - (b.kickoffMs || 0));
  }

  // The Experts cell: the spread consensus and a button that opens the game's
  // full expert-by-expert list (the same one Expert Picks shows).
  function nflOddsExpertsCell(key, s) {
    if (!s || !s.picks) return '<td class="value-note">' + (nflOddsPicks ? "no picks yet" : "—") + "</td>";
    const c = s.markets.spread;
    const lean = c && c.leader
      ? "<strong>" + esc(c.leader.label) + '</strong> <span class="value-note">' + c.sides[0].count + "–" + c.sides[1].count + "</span> "
      : c ? 'Split <span class="value-note">' + c.sides[0].count + "–" + c.sides[1].count + "</span> " : "";
    const open = nflOddsOpen.has(key);
    return "<td>" + lean + '<button type="button" class="picks-toggle" data-odds-picks="' + esc(key) +
      '" aria-expanded="' + open + '">' + s.experts + (open ? " ▾" : " ▸") + "</button></td>";
  }

  function nflOddsRowsHtml() {
    const games = nflOdds && nflOdds.games;
    if (!games) {
      return '<tr><td colspan="6" class="value-empty">' +
        (nflOddsLoading ? "Loading live slate&hellip;" : "Live slate unavailable right now.") +
        "</td></tr>";
    }
    if (!games.length) {
      return '<tr><td colspan="6" class="value-empty">No NFL games this week.</td></tr>';
    }
    return games.map(r => {
      const key = r.away + "@" + r.home;
      const s = nflOddsPicks && nflOddsPicks.get(key);
      const experts = nflOddsExpertsCell(key, s) +
        "</tr>" + (s && s.picks && nflOddsOpen.has(key) ? picksDetailHtml(s, 6) : "");
      const match = "<strong>" + esc(r.away) + " @ " + esc(r.home) + "</strong>" +
        (r.time ? ' <span class="value-note">' + esc(r.time) + "</span>" : "");
      if (!r.awayMl && !r.spread && !r.total) {
        return "<tr><td>" + match + '</td><td colspan="4" class="value-note">no market line yet</td>' + experts;
      }
      const total = r.total
        ? "O/U " + esc(r.total) + (r.overOdds && r.underOdds
          ? ' <span class="value-note">(' + esc(r.overOdds) + "/" + esc(r.underOdds) + ")</span>" : "")
        : "—";
      return "<tr><td>" + match + "</td><td>" + (r.awayMl ? esc(r.awayMl) + "/" + esc(r.homeMl) : "—") + "</td><td>" +
        (r.awayPct != null ? esc(r.awayPct) + "/" + esc(r.homePct) : "—") + "</td><td>" +
        (r.spread ? esc(r.spread) : "—") + "</td><td>" + total + "</td>" + experts;
    }).join("");
  }

  // Same "rides along with the matching filter" rule as the MLB screen.
  function nflOddsVisible() {
    return activeFilter === "all" || activeFilter === "football/nfl";
  }

  function renderNflOdds() {
    const panel = $("#nflOdds");
    if (!panel) return;
    const visible = nflOddsVisible();
    panel.style.display = visible ? "" : "none";
    if (!visible) return;

    $("#nflOddsBody").innerHTML = nflOddsRowsHtml();
    const meta = $("#nflOddsMeta");
    const games = nflOdds && nflOdds.games;
    if (!games) {
      meta.textContent = nflOddsLoading ? "Loading slate…" : "Slate unavailable";
      return;
    }
    const priced = games.filter(g => g.awayMl || g.spread || g.total).length;
    meta.textContent = games.length + " games · " + priced + " priced";
  }

  // Action Network spells three NFL teams differently from ESPN.
  const AN_TO_ESPN_NFL = { JAC: "JAX", LA: "LAR", WAS: "WSH" };

  // /api/picks NFL games keyed the way NFL Odds rows are ("AWAY@HOME" in
  // ESPN's abbreviations), with the abbreviations rewritten so the expert list
  // reads JAX, not JAC.
  function nflOddsPicksByGame(data) {
    const byGame = new Map();
    for (const g of (data && data.games) || []) {
      for (const t of [g.away, g.home]) t.abbr = AN_TO_ESPN_NFL[t.abbr] || t.abbr;
      byGame.set(g.away.abbr + "@" + g.home.abbr, window.ExpertPicks.summarizeGame(g));
    }
    return byGame;
  }

  function bindNflOdds() {
    const panel = $("#nflOdds");
    if (!panel) return;
    panel.addEventListener("click", e => {
      const toggle = e.target.closest("[data-odds-picks]");
      if (!toggle) return;
      const key = toggle.dataset.oddsPicks;
      if (nflOddsOpen.has(key)) nflOddsOpen.delete(key);
      else nflOddsOpen.add(key);
      renderNflOdds();
    });
  }

  async function loadNflOdds() {
    if (!$("#nflOdds")) return; // panel doesn't exist on this page (e.g. Games)
    if (nflOddsLoading || !nflOddsVisible()) return;
    nflOddsLoading = true;
    renderNflOdds();
    try {
      const nfl = PICKS_LEAGUES.find(l => l.api === "nfl");
      const [games, picks] = await Promise.all([computeNflOdds(), fetchJSON(picksQuery(nfl, etTodayStr()))]);
      nflOdds = { games, fetchedAt: Date.now() };
      if (picks && window.ExpertPicks) nflOddsPicks = nflOddsPicksByGame(picks);
    } catch (e) {
      // Keep showing the last good slate rather than blanking the panel.
    } finally {
      nflOddsLoading = false;
    }
    renderNflOdds();
  }

  // ---- Expert Picks (consensus, no model) ---------------------------------
  // Picks come from /api/picks (sports/_worker.js), which merges Action
  // Network's expert feed with CBS Sports' staff picks server-side (CBS is HTML
  // only and both payloads are far bigger than what the panel needs). The
  // consensus maths is sports/expert-picks.js. One request per league; under
  // "All" every supported league loads and gets its own block.
  const PICKS_LEAGUES = [
    // Football is a weekly slate. weekEnd is the weekday (0 = Sunday) its week
    // runs to from the chosen day: the NFL lists every game through Monday
    // night (weekAll); college football extends only its Top 25 block to
    // Saturday, since a full week of college games would bury the day.
    { key: "football/nfl", api: "nfl", label: "NFL", weekEnd: 1, weekAll: true },
    { key: "football/college-football", api: "ncaaf", label: "NCAAF", polls: "football/college-football", weekEnd: 6 },
    { key: "baseball/mlb", api: "mlb", label: "MLB" },
    { key: "basketball/mens-college-basketball", api: "ncaab", label: "NCAAM", polls: "basketball/mens-college-basketball" },
    { key: "basketball/nba", api: "nba", label: "NBA" },
    { key: "hockey/nhl", api: "nhl", label: "NHL" },
  ];
  let expertPicks = null;          // { date, leagues: [{ league, data, poll }] }
  let expertPicksLoading = false;
  let expertPicksDate = null;      // the date picker's value; null = today (ET)
  let expertPicksSeq = 0;          // only the newest load may draw
  const expertPicksOpen = new Set(); // game ids whose pick list is expanded

  function expertPicksDay() { return expertPicksDate || etTodayStr(); }

  function expertPicksLeagues() {
    return activeFilter === "all" ? PICKS_LEAGUES : PICKS_LEAGUES.filter(l => l.key === activeFilter);
  }

  function expertPicksVisible() {
    return expertPicksLeagues().length > 0;
  }

  const resultMark = r => r === "win" ? ' <span class="picks-win" title="won">&#10003;</span>'
    : r === "loss" ? ' <span class="picks-loss" title="lost">&#10007;</span>'
    : r === "push" ? ' <span class="value-note" title="push">push</span>' : "";

  function picksConsensusCell(c) {
    if (!c) return '<td class="value-note">—</td>';
    const [a, b] = c.sides;
    const score = a.count + "–" + b.count;
    if (!c.leader) return '<td>Split <span class="value-note">' + score + "</span></td>";
    const pct = Math.round(c.share * 100);
    return "<td><strong>" + esc(c.leader.label) + "</strong> " + '<span class="value-note">' + score + "</span>" +
      resultMark(c.leader.result) +
      '<span class="picks-bar" title="' + pct + '% of experts"><i style="width:' + pct + '%"></i></span></td>';
  }

  function picksDetailHtml(s, cols) {
    const blocks = window.ExpertPicks.MARKETS.map(m => {
      const c = s.markets[m];
      if (!c) return "";
      const sides = c.sides.filter(side => side.count).map(side => {
        const names = side.picks.map(p => {
          const bits = [];
          if (p.market === "spread" && p.line != null && p.line !== side.line) bits.push(window.ExpertPicks.formatLine(p.line));
          if (p.market === "total" && p.line != null && p.line !== side.line) bits.push(String(p.line));
          if (p.odds != null) bits.push((p.odds > 0 ? "+" : "") + p.odds);
          bits.push(p.src === "CBS Sports" ? "CBS" : "AN");
          if (p.rec) bits.push(p.rec + (p.recLabel ? " " + p.recLabel : ""));
          return "<li>" + esc(p.expert) + resultMark(p.result) +
            ' <span class="value-note">' + esc(bits.join(" · ")) + "</span></li>";
        }).join("");
        return '<div class="picks-side"><strong>' + esc(side.label) + "</strong> " +
          '<span class="value-note">(' + side.count + ")</span><ul>" + names + "</ul></div>";
      }).join("");
      return '<div class="picks-market"><h4>' + esc(c.label) + "</h4>" + sides + "</div>";
    }).join("");
    const props = s.game.props
      ? '<p class="value-note">+' + s.game.props + " prop, team-total and partial-game " +
        (s.game.props === 1 ? "pick" : "picks") + " on Action Network not counted.</p>"
      : "";
    return '<tr class="picks-detail"><td colspan="' + (cols || 5) + '"><div class="picks-detail-inner"><div class="picks-markets">' + blocks +
      "</div>" + props + "</div></td></tr>";
  }

  // "#7 TEX" for a ranked team (rank set by loadExpertPicks), plain abbr otherwise.
  function picksTeam(t) {
    return (t.rank ? '<span class="team-rank">#' + t.rank + "</span> " : "") + esc(t.abbr);
  }

  function isTop25(g) {
    return !!(g.away.rank || g.home.rank);
  }

  // The first `weekday` (0 = Sunday) on or after a "YYYY-MM-DD" day, the day
  // itself if it already is one.
  function weekdayFrom(date, weekday) {
    const d = new Date(date + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + (weekday - d.getUTCDay() + 7) % 7);
    return d.toISOString().slice(0, 10);
  }

  function picksQuery(league, date) {
    return "/api/picks?league=" + league.api + "&date=" + date +
      (league.weekEnd != null ? "&through=" + weekdayFrom(date, league.weekEnd) : "");
  }

  // A game listed off the chosen day (a later game in a week view).
  function offDay(g) {
    return !!(expertPicks && g.date && g.date !== expertPicks.date);
  }

  function picksGameTime(g) {
    if (g.status === "complete") return "Final";
    if (g.status === "inprogress") return "Live";
    const time = g.start ? fmtStartEt(g.start) : (g.time || "");
    return offDay(g) ? fmtDay(g.date, true).split(",")[0] + " " + time : time;
  }

  function expertPicksSummaries(entry) {
    const games = (entry.data && entry.data.games) || [];
    // Every Top 25 game is listed, picked or not; other games only once an
    // expert has picked them. Later days of a week view count in full for a
    // weekAll league and only for their Top 25 games otherwise.
    const inView = g => entry.league.weekAll || !offDay(g);
    return games.filter(g => isTop25(g) || (inView(g) && g.picks && g.picks.length))
      .map(g => window.ExpertPicks.summarizeGame(g));
  }

  function picksGameRowHtml(s) {
    const g = s.game;
    const open = expertPicksOpen.has(g.id);
    const time = picksGameTime(g);
    return "<tr><td><strong>" + picksTeam(g.away) + " @ " + picksTeam(g.home) + "</strong>" +
      (time ? ' <span class="value-note">' + esc(time) + "</span>" : "") + "</td>" +
      picksConsensusCell(s.markets.spread) + picksConsensusCell(s.markets.ml) + picksConsensusCell(s.markets.total) +
      (s.picks
        ? '<td><button type="button" class="picks-toggle" data-picks-game="' + esc(g.id) + '" aria-expanded="' + open + '">' +
          s.experts + (s.experts === 1 ? " expert" : " experts") + (open ? " ▾" : " ▸") + "</button></td></tr>"
        : '<td class="value-note">no picks yet</td></tr>') +
      (open && s.picks ? picksDetailHtml(s) : "");
  }

  function expertPicksRowsHtml() {
    const leagues = expertPicks && expertPicks.leagues;
    if (!leagues) {
      return '<tr><td colspan="5" class="value-empty">' +
        (expertPicksLoading ? "Loading picks&hellip;" : "Picks unavailable right now.") + "</td></tr>";
    }
    const many = leagues.length > 1;
    let html = "";
    let shown = 0;
    for (const entry of leagues) {
      const games = ((entry.data && entry.data.games) || [])
        .filter(g => entry.league.weekAll || !offDay(g)); // the games this view covers
      const summaries = expertPicksSummaries(entry);
      if (many && !summaries.length) continue;
      if (many) html += '<tr class="picks-league"><td colspan="5">' + esc(entry.league.label) + "</td></tr>";
      if (!entry.data) {
        html += '<tr><td colspan="5" class="value-empty">Couldn\'t load ' + esc(entry.league.label) + " picks.</td></tr>";
        continue;
      }
      if (!summaries.length) {
        html += '<tr><td colspan="5" class="value-empty">' + (games.length
          ? "No expert picks posted yet for " + games.length + (games.length === 1 ? " game" : " games") + " on this day."
          : "No " + esc(entry.league.label) + " games " + (entry.league.weekAll ? "this week." : "on this day.")) + "</td></tr>";
        continue;
      }
      // Top 25 games get their own block first, best-ranked team first; the
      // rest follow in kickoff order.
      const bestRank = g => Math.min(g.away.rank || 99, g.home.rank || 99);
      const ranked = summaries.filter(s => isTop25(s.game)).sort((x, y) => bestRank(x.game) - bestRank(y.game));
      const week = entry.through && entry.through !== expertPicks.date ? " through " + fmtDay(entry.through, true) : "";
      const blocks = ranked.length
        ? [[(entry.poll || "Top 25") + week, ranked], ["Other games", summaries.filter(s => !isTop25(s.game))]]
        : [[entry.league.weekAll && week ? "This week" + week : null, summaries]];
      for (const [title, list] of blocks) {
        if (title && list.length) {
          html += '<tr class="picks-group"><td colspan="5">' + esc(title) +
            ' <span class="value-note">' + list.length + (list.length === 1 ? " game" : " games") + "</span></td></tr>";
        }
        html += list.map(picksGameRowHtml).join("");
        shown += list.length;
      }
      const quiet = games.length - summaries.filter(s => entry.league.weekAll || !offDay(s.game)).length;
      if (quiet > 0) {
        html += '<tr><td colspan="5" class="value-note">+' + quiet + " more " + esc(entry.league.label) +
          (quiet === 1 ? " game" : " games") + " with no expert picks</td></tr>";
      }
    }
    if (!shown && many) {
      return '<tr><td colspan="5" class="value-empty">No expert picks posted for this day yet.</td></tr>';
    }
    return html;
  }

  function expertPicksFlagsHtml() {
    const leagues = (expertPicks && expertPicks.leagues) || [];
    const leans = window.ExpertPicks.strongLeans(leagues.flatMap(expertPicksSummaries)).slice(0, 8);
    return leans.map(({ game, consensus: c }) => {
      const pct = Math.round(c.share * 100);
      return '<p><span class="call call--value">' + esc(c.leader.label) + "</span> " +
        picksTeam(game.away) + " @ " + picksTeam(game.home) + " &middot; " + c.leader.count + " of " + c.count +
        " experts (" + pct + "%) &middot; " + esc(c.label.toLowerCase()) + resultMark(c.leader.result) + "</p>";
    }).join("");
  }

  function renderExpertPicks() {
    const panel = $("#expertPicks");
    if (!panel) return;
    const visible = expertPicksVisible();
    panel.style.display = visible ? "" : "none";
    if (!visible) return;

    const input = $("#expertPicksDate");
    if (input && document.activeElement !== input) input.value = expertPicksDay();
    $("#expertPicksBody").innerHTML = expertPicksRowsHtml();
    $("#expertPicksFlags").innerHTML = expertPicks ? expertPicksFlagsHtml() : "";
    const meta = $("#expertPicksMeta");
    if (!expertPicks) {
      meta.textContent = expertPicksLoading ? "Loading picks…" : "Picks unavailable";
      return;
    }
    const summaries = expertPicks.leagues.flatMap(expertPicksSummaries);
    const picks = summaries.reduce((n, s) => n + s.picks, 0);
    const top25 = summaries.filter(s => isTop25(s.game)).length;
    const down = expertPicks.leagues.flatMap(e => Object.entries((e.data && e.data.sources) || {}))
      .filter(([, s]) => !s.ok).map(([k]) => k === "cbs" ? "CBS" : "Action Network");
    meta.textContent = fmtDay(expertPicks.date, true) + " · " + summaries.length +
      (summaries.length === 1 ? " game · " : " games · ") + picks + (picks === 1 ? " pick" : " picks") +
      (top25 ? " · " + top25 + " Top 25" : "") +
      (down.length ? " · " + [...new Set(down)].join(", ") + " unavailable" : "");
  }

  async function loadExpertPicks() {
    if (!$("#expertPicks")) return; // panel doesn't exist on this page (e.g. Games)
    if (!expertPicksVisible() || !window.ExpertPicks) return;
    const date = expertPicksDay();
    const leagues = expertPicksLeagues();
    const seq = ++expertPicksSeq;
    // Never show another day's (or another filter's) picks under this one.
    if (expertPicks && (expertPicks.date !== date || expertPicks.leagues.length !== leagues.length ||
      expertPicks.leagues.some((e, i) => e.league !== leagues[i]))) expertPicks = null;
    expertPicksLoading = true;
    renderExpertPicks();
    try {
      const [results, polls] = await Promise.all([
        Promise.all(leagues.map(league => fetchJSON(picksQuery(league, date)))),
        // Current poll only: ESPN's feed is this week's ranking, which is also
        // what a past or future day is shown with.
        Promise.all(leagues.map(league => league.polls ? fetchJSON(ESPN + league.polls + "/rankings") : null)),
      ]);
      if (seq === expertPicksSeq && results.some(Boolean)) {
        expertPicks = {
          date,
          leagues: leagues.map((league, i) => {
            const data = results[i];
            const poll = window.ExpertPicks.rankIndex(polls[i]);
            for (const g of (data && data.games) || []) {
              if (league.api === "nfl") {
                for (const t of [g.away, g.home]) t.abbr = AN_TO_ESPN_NFL[t.abbr] || t.abbr;
              }
              g.away.rank = window.ExpertPicks.rankOf(poll, g.away);
              g.home.rank = window.ExpertPicks.rankOf(poll, g.home);
            }
            return { league, data, poll: poll && poll.name, through: data && data.through };
          }),
        };
      }
    } finally {
      if (seq === expertPicksSeq) expertPicksLoading = false;
    }
    if (seq === expertPicksSeq) renderExpertPicks();
  }

  function setExpertPicksDate(date) {
    expertPicksDate = !date || date === etTodayStr() ? null : date;
    loadExpertPicks();
  }

  function bindExpertPicks() {
    const panel = $("#expertPicks");
    if (!panel) return;
    const input = $("#expertPicksDate");
    input.addEventListener("change", () => { if (input.value) setExpertPicksDate(input.value); });
    panel.addEventListener("click", e => {
      const day = e.target.closest("[data-picks-date]");
      if (day) { setExpertPicksDate(day.dataset.picksDate === "today" ? null : day.dataset.picksDate); return; }
      const toggle = e.target.closest("[data-picks-game]");
      if (!toggle) return;
      const id = toggle.dataset.picksGame;
      if (expertPicksOpen.has(id)) expertPicksOpen.delete(id);
      else expertPicksOpen.add(id);
      renderExpertPicks();
    });
  }

  // ---- Expert Leaderboard (graded-pick history) ---------------------------
  // /picks-history/leaderboard.json is written daily on Jared-Server by
  // scripts/picks-ledger.mjs, which records every graded pick /api/picks
  // returns. Ranking and filtering is sports/picks-ledger.js. Follows the same
  // league filter as Expert Picks; "All" sums every league.
  let picksBoard = null;           // leaderboard.json, or false if it failed to load
  const picksBoardOpts = { market: "all", window: "all", minPicks: 25, showAll: false };
  const PICKS_BOARD_TOP = 20;

  const pctText = x => x == null ? "—" : (Math.round(x * 1000) / 10).toFixed(1) + "%";
  const recText = r => r.w + "–" + r.l + (r.p ? "–" + r.p : "");

  function picksBoardLeagues() {
    return expertPicksLeagues().map(l => l.api);
  }

  function picksBoardConsensusHtml(rows, minPicks) {
    const rec = window.PicksLedger.consensusRecord(rows, { leagues: picksBoardLeagues() });
    const cell = r => {
      if (!r.graded) return '<td class="value-note">—</td>';
      const small = r.graded < minPicks;
      return "<td>" + (small ? '<span class="value-note" title="fewer than ' + minPicks + ' graded">' + pctText(r.pct) + "</span>"
        : "<strong>" + pctText(r.pct) + "</strong>") + ' <span class="value-note">' + recText(r) + "</span></td>";
    };
    return ["spread", "ml", "total", "all"].map(m =>
      "<tr><td><strong>" + (m === "all" ? "All markets" : esc(window.ExpertPicks.MARKET_LABEL[m])) + "</strong></td>" +
      cell(rec[m].all) + cell(rec[m].strong) + "</tr>").join("");
  }

  function picksBoardExpertsHtml(rows, minPicks) {
    const ranked = window.PicksLedger.rankExperts(rows, {
      leagues: picksBoardLeagues(), market: picksBoardOpts.market, minPicks,
    });
    if (!ranked.rows.length) {
      return '<tr><td colspan="5" class="value-empty">No expert has ' + minPicks + "+ graded picks here yet" +
        (ranked.hidden ? " (" + ranked.hidden + " below the threshold)" : "") + ".</td></tr>";
    }
    const shown = picksBoardOpts.showAll ? ranked.rows : ranked.rows.slice(0, PICKS_BOARD_TOP);
    let html = shown.map((r, i) => {
      return "<tr><td>" + (i + 1) + "</td><td><strong>" + esc(r.expert) + '</strong> <span class="value-note">' +
        (r.src === "CBS Sports" ? "CBS" : "AN") + "</span></td><td><strong>" + pctText(r.pct) + "</strong></td><td>" +
        recText(r) + "</td><td>" + r.graded + "</td></tr>";
    }).join("");
    const more = ranked.rows.length - shown.length;
    if (more > 0 || picksBoardOpts.showAll && ranked.rows.length > PICKS_BOARD_TOP) {
      html += '<tr><td colspan="5"><button type="button" class="picks-toggle" data-board-more>' +
        (more > 0 ? "Show all " + ranked.rows.length + " ▸" : "Top " + PICKS_BOARD_TOP + " only ▴") + "</button></td></tr>";
    }
    if (ranked.hidden) {
      html += '<tr><td colspan="5" class="value-note">+' + ranked.hidden + (ranked.hidden === 1 ? " expert" : " experts") +
        " with fewer than " + minPicks + " graded picks not ranked</td></tr>";
    }
    return html;
  }

  function renderPicksBoard() {
    const panel = $("#picksBoard");
    if (!panel) return;
    const visible = expertPicksVisible();
    panel.style.display = visible ? "" : "none";
    if (!visible) return;
    const meta = $("#picksBoardMeta");
    if (!picksBoard || !window.PicksLedger) {
      const msg = picksBoard === false ? "History unavailable right now." : "Loading history&hellip;";
      $("#picksBoardConsensus").innerHTML = '<tr><td colspan="3" class="value-empty">' + msg + "</td></tr>";
      $("#picksBoardBody").innerHTML = '<tr><td colspan="5" class="value-empty">' + msg + "</td></tr>";
      meta.innerHTML = picksBoard === false ? "History unavailable" : "Loading history&hellip;";
      return;
    }
    const w = picksBoard.windows[picksBoardOpts.window] || picksBoard.windows.all;
    const minPicks = picksBoardOpts.minPicks;
    $("#picksBoardConsensus").innerHTML = picksBoardConsensusHtml(w.consensus, minPicks);
    $("#picksBoardBody").innerHTML = picksBoardExpertsHtml(w.experts, minPicks);
    const since = picksBoardOpts.window === "last30"
      ? "last " + picksBoard.windowDays + " days to " + fmtDay(picksBoard.to, false)
      : fmtDay(picksBoard.from, false) + " – " + fmtDay(picksBoard.to, false);
    meta.textContent = "Graded " + since + (picksBoardOpts.window === "last30" ? ""
      : " · " + picksBoard.days + (picksBoard.days === 1 ? " day logged" : " days logged"));
  }

  async function loadPicksBoard() {
    if (!$("#picksBoard")) return;
    const data = await fetchJSON("/picks-history/leaderboard.json");
    if (data && data.windows) picksBoard = data;
    else if (!picksBoard) picksBoard = false;
    renderPicksBoard();
  }

  function bindPicksBoard() {
    const panel = $("#picksBoard");
    if (!panel) return;
    panel.addEventListener("change", e => {
      const sel = e.target.closest("[data-board-opt]");
      if (!sel) return;
      const key = sel.dataset.boardOpt;
      picksBoardOpts[key] = key === "minPicks" ? parseInt(sel.value, 10) : sel.value;
      renderPicksBoard();
    });
    panel.addEventListener("click", e => {
      if (!e.target.closest("[data-board-more]")) return;
      picksBoardOpts.showAll = !picksBoardOpts.showAll;
      renderPicksBoard();
    });
  }

  // ---- Adaptive score refresh -------------------------------------------
  function filteredLeagues() {
    return activeFilter === "all" ? LEAGUES : LEAGUES.filter(league => league.key === activeFilter);
  }

  async function refreshScores(leagues, liveOnly) {
    if (document.hidden || !leagues.length) return;
    if (viewDate) {
      if (dayHasLive && !liveOnly) render();
      return;
    }
    if (scoresRefreshInFlight) {
      if (!liveOnly) fullRefreshPending = true;
      return;
    }
    scoresRefreshInFlight = true;
    try {
      const results = await Promise.allSettled(leagues.map(async league => {
        const grid = [...document.querySelectorAll(".games-grid")]
          .find(node => node.dataset.leagueKey === league.key);
        if (!grid) return false;
        const games = await fetchGames(league, liveOnly);
        if (games == null) return false;
        storeGames(league.key, games);
        fillGameGrid(grid, games);
        // Re-draw an existing bracket from the fresh scoreboard (no refetch)
        // so a series score moves the moment a game goes final.
        const bracket = grid.parentNode && grid.parentNode.querySelector(".bracket-slot .bracket");
        if (bracket && postseasonEventsByLeague.has(league.key)) {
          bracket.replaceWith(bracketView(league, mergedPostseasonEvents(league)));
        }
        return true;
      }));
      if (results.some(result => result.status === "fulfilled" && result.value)) {
        renderSpotlight();
        orderFilters();
        stamp();
      }
      renderTurnItOn();   // even when nothing loaded: old games drop off
    } finally {
      scoresRefreshInFlight = false;
      if (fullRefreshPending) {
        fullRefreshPending = false;
        refreshAllScores();
      }
    }
  }

  function refreshLiveScores() {
    const live = filteredLeagues().filter(league => !league.slowLiveRefresh &&
      (gamesByLeague.get(league.key) || []).some(game => game.state === "in"));
    return refreshScores(live, true);
  }

  function refreshAllScores() {
    return refreshScores(filteredLeagues());
  }

  // Odds and season stats move on the order of minutes, not seconds, so the
  // betting panels (Expert Picks, MLB Value Screen, Team Context, NFL Odds) get their own slow
  // timer rather than riding the score loops.
  function scheduleValueScreenRefresh() {
    if (valueTimer) clearInterval(valueTimer);
    valueTimer = setInterval(() => {
      if (!document.hidden) { loadExpertPicks(); loadValueScreen(); loadTeamContext(); loadNflOdds(); }
    }, VALUE_REFRESH_MS);
  }

  // Live games get rapid, scoreboard-only updates. The slower full render
  // refreshes standings without making six standings requests every 5 seconds.
  function scheduleRefresh() {
    if (liveTimer) clearInterval(liveTimer);
    if (discoveryTimer) clearInterval(discoveryTimer);
    if (standingsTimer) clearInterval(standingsTimer);
    liveTimer = setInterval(refreshLiveScores, LIVE_SCORE_REFRESH_MS);
    discoveryTimer = setInterval(refreshAllScores, SCORE_DISCOVERY_REFRESH_MS);
    standingsTimer = setInterval(render, STANDINGS_REFRESH_MS);
  }

  function init() {
    try {
      const saved = localStorage.getItem(FILTER_STORAGE_KEY);
      if (saved && (saved === "all" || LEAGUES.some(l => l.key === saved))) activeFilter = saved;
    } catch (e) { /* private mode, etc. */ }
    buildFilters();
    bindDayNav();
    const refreshBtn = $("#refreshBtn");
    if (refreshBtn) refreshBtn.addEventListener("click", async () => {
      await Promise.all([render(), loadExpertPicks(), loadPicksBoard(), loadValueScreen(), loadTeamContext(), loadNflOdds()]);
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshAllScores();
    });
    bindTeamContext();
    bindExpertPicks();
    bindNflOdds();
    loadExpertPicks();
    bindPicksBoard();
    loadPicksBoard();
    loadValueScreen();
    loadTeamContext();
    render();
    scheduleRefresh();
    setInterval(refreshRecentPlays, RECENT_PLAYS_TICK_MS);
    scheduleValueScreenRefresh();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
