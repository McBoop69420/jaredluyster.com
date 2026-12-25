/* Sports — team pages (/teams/)
 * With no team in the address it lists the teams I follow, soonest game first.
 * /teams/?team=football/nfl/4 (ESPN league path + team id) is one team: next game,
 * recent results, place in the standings and the whole schedule. Any team ESPN
 * covers works, which is how the Games page's standings tables link here.
 *
 * The top half is DOM-free and tested in tests/sports-teams.test.mjs.
 */
(function (root) {
  "use strict";

  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";

  // The teams I follow. Same teams as `mine` in brief-core.js and `myTeams` in sports.js.
  const TEAMS = [
    { key: "football/nfl", id: "4", name: "Cincinnati Bengals" },
    { key: "baseball/mlb", id: "17", name: "Cincinnati Reds" },
    { key: "basketball/nba", id: "24", name: "San Antonio Spurs" },
    { key: "football/college-football", id: "96", name: "Kentucky Wildcats" },
    { key: "basketball/mens-college-basketball", id: "96", name: "Kentucky Wildcats" },
    { key: "basketball/womens-college-basketball", id: "96", name: "Kentucky Wildcats" },
    { key: "football/college-football", id: "97", name: "Louisville Cardinals" },
    { key: "basketball/mens-college-basketball", id: "97", name: "Louisville Cardinals" },
    { key: "basketball/womens-college-basketball", id: "97", name: "Louisville Cardinals" },
    { key: "soccer/usa.1", id: "18267", name: "FC Cincinnati" },
    { key: "soccer/usa.nwsl", id: "20905", name: "Racing Louisville FC" },
    { key: "soccer/usa.usl.1", id: "21822", name: "Lexington SC" },
    { key: "soccer/usa.w.usl.1", id: "131451", name: "Lexington SC" },
    { key: "soccer/eng.1", id: "364", name: "Liverpool" },
    { key: "soccer/eng.1", id: "359", name: "Arsenal" },
    { key: "soccer/esp.1", id: "93", name: "Athletic Club" },
    { key: "soccer/fifa.friendly", id: "660", name: "United States" },
    { key: "soccer/fifa.friendly.w", id: "2765", name: "United States" },
  ];

  const LABELS = {
    "football/nfl": "NFL", "baseball/mlb": "MLB", "basketball/nba": "NBA", "basketball/wnba": "WNBA", "hockey/nhl": "NHL",
    "football/college-football": "College football", "basketball/mens-college-basketball": "Men's basketball",
    "basketball/womens-college-basketball": "Women's basketball",
    "soccer/usa.1": "MLS", "soccer/usa.nwsl": "NWSL", "soccer/usa.usl.1": "USL Championship", "soccer/usa.w.usl.1": "USL Super League",
    "soccer/eng.1": "Premier League", "soccer/esp.1": "La Liga", "soccer/mex.1": "Liga MX", "soccer/ger.1": "Bundesliga",
    "soccer/ita.1": "Serie A", "soccer/fra.1": "Ligue 1", "soccer/ned.1": "Eredivisie",
    "soccer/fifa.friendly": "Men's national team", "soccer/fifa.friendly.w": "Women's national team",
  };
  // How each league's table is cut (see `stand` in brief-core.js). Other soccer leagues are one table;
  // anything not here (college, hockey, national teams) shows ESPN's one-line standing instead.
  const STAND_BY = {
    "football/nfl": "division", "baseball/mlb": "division", "basketball/nba": "conference", "basketball/wnba": "table",
    "soccer/usa.1": "conference", "soccer/usa.usl.1": "conference",
  };
  const isSoccer = key => /^soccer\//.test(key);
  const standBy = key => STAND_BY[key] || (isSoccer(key) && !/^soccer\/fifa\./.test(key) ? "table" : null);

  // "football/nfl/4" -> { key, id }, or null. Strict: it goes into ESPN's address.
  function parseTeamParam(s) {
    const m = /^([a-z]+\/[a-z0-9._-]+)\/(\d{1,9})$/.exec(s || "");
    return m ? { key: m[1], id: m[2] } : null;
  }

  // A score is a plain string on scoreboards and an object on schedules.
  const scoreOf = c => {
    const s = c && c.score;
    if (s == null) return "";
    return typeof s === "object" ? (s.displayValue != null ? String(s.displayValue) : "") : String(s);
  };

  function parseGame(ev, teamId) {
    const comp = ev && ev.competitions && ev.competitions[0];
    const cs = (comp && comp.competitors) || [];
    const me = cs.find(c => String((c.team && c.team.id) || c.id) === String(teamId));
    const opp = cs.find(c => c !== me);
    if (!me || !opp || !opp.team || !ev.date) return null;
    const status = comp.status || ev.status || {};
    const type = status.type || {};
    const side = c => {
      const t = c.team || {};
      const logo = t.logo || (t.logos && t.logos[0] && t.logos[0].href) || "";
      const rank = c.curatedRank && c.curatedRank.current;
      return { id: String(t.id || c.id), name: t.displayName || "", short: t.shortDisplayName || t.displayName || "", abbr: t.abbreviation || "",
        logo, color: t.color, alt: t.alternateColor, score: scoreOf(c), rank: rank > 0 && rank <= 25 ? rank : null };
    };
    const a = side(me), b = side(opp);
    const state = type.state || "pre";
    const off = /postpon|cancel|abandon|suspend/i.test(type.name || "");
    let result = "";
    if (state === "post" && !off) {
      if (me.winner) result = "W";
      else if (opp.winner) result = "L";
      else if (a.score !== "" && b.score !== "") {
        const d = Number(a.score) - Number(b.score);
        result = d > 0 ? "W" : d < 0 ? "L" : "D";
      }
    }
    const tv = (comp.broadcasts || []).map(x => (x.media && x.media.shortName) || (x.names || []).join("/")).filter(Boolean);
    const link = (ev.links || []).find(l => /^https?:\/\//.test(l.href || "") && !(l.rel || []).includes("app"));
    const seasonType = ev.seasonType && Number(ev.seasonType.type);
    return {
      id: String(ev.id), ms: Date.parse(ev.date), tbd: ev.timeValid === false || comp.timeValid === false,
      state, off, detail: type.shortDetail || "", result, home: me.homeAway === "home", neutral: !!comp.neutralSite,
      me: a, opp: b, tv: [...new Set(tv)].slice(0, 2).join(", "), venue: (comp.venue && comp.venue.fullName) || "",
      note: (comp.notes && comp.notes[0] && comp.notes[0].headline) || "",
      competition: (ev.league && (ev.league.shortName || ev.league.name)) || "", compSlug: (ev.league && ev.league.slug) || "",
      preseason: seasonType === 1, url: link ? link.href : "",
    };
  }

  // Schedules overlap (and soccer's two halves share a game in progress): one of each, in date order.
  function mergeGames(lists) {
    const byId = new Map();
    lists.forEach(list => (list || []).forEach(g => { if (g && Number.isFinite(g.ms)) byId.set(g.id, g); }));
    return [...byId.values()].sort((x, y) => x.ms - y.ms);
  }

  // What the page shows: the game on now (or next), results newest first, and what's to come.
  // Preseason results only count until real ones exist.
  // A game ESPN never closed out (still "pre" half a day later) is not the next game.
  function split(games, now) {
    const stale = (now || Date.now()) - 12 * 3600000;
    let results = games.filter(g => g.state === "post").reverse();
    if (results.some(g => !g.preseason)) results = results.filter(g => !g.preseason);
    const live = games.find(g => g.state === "in") || null;
    const upcoming = games.filter(g => g.state === "pre" && !g.off && g.ms > stale);
    const next = live || upcoming[0] || null;
    return { live, next, upcoming: upcoming.filter(g => g !== next), results };
  }

  // "Won 3 in a row", from results newest first.
  function streak(results) {
    const played = results.filter(g => g.result);
    if (!played.length) return "";
    const r = played[0].result;
    let n = 0;
    while (n < played.length && played[n].result === r) n++;
    if (n < 2) return "";
    return { W: "Won ", L: "Lost ", D: "Drew " }[r] + n + " in a row";
  }

  const core = { TEAMS, parseTeamParam, parseGame, mergeGames, split, streak, standBy };
  if (typeof module === "object" && module.exports) { module.exports = core; return; }

  // ---- Page ---------------------------------------------------------------
  const $ = s => document.querySelector(s);
  const SB = root.Scoreboard;
  const Brief = root.BriefCore;
  const REFRESH_LIVE_MS = 30 * 1000;
  const REFRESH_MS = 5 * 60 * 1000;
  const FIRST_UPCOMING = 8;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (ms, o) => new Date(ms).toLocaleString("en-US", Object.assign({ timeZone: "America/New_York" }, o));
  const etDay = ms => Brief.etDate(new Date(ms));
  const teamHref = (key, id) => "/teams/?team=" + key + "/" + id;
  const time = g => g.tbd ? "Time TBD" : fmt(g.ms, { hour: "numeric", minute: "2-digit" }) + " ET";
  function dayName(ms) {
    const today = Brief.etDate(new Date()), d = etDay(ms);
    if (d === today) return "Today";
    if (d === Brief.addDays(today, 1)) return "Tomorrow";
    const o = { weekday: "short", month: "short", day: "numeric" };
    if (d.slice(0, 4) !== today.slice(0, 4)) o.year = "numeric";
    return fmt(ms, o);
  }
  const where = g => g.neutral ? "vs" : g.home ? "vs" : "at";
  const logoImg = (t, cls) => t.logo ? '<img class="' + cls + '" src="' + esc(t.logo) + '" alt="" loading="lazy">'
    : '<span class="' + cls + ' tm-badge">' + esc((t.abbr || t.name).slice(0, 3)) + "</span>";

  async function getJson(url) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      const data = res.ok ? await res.json() : null;
      clearTimeout(timer);
      return data;
    } catch (e) {
      return null;
    }
  }

  // Only known for the leagues the Brief follows; others count as in season.
  function seasonOver(key) {
    const cfg = Brief.LEAGUES.find(l => l.key === key);
    return !!(cfg && cfg.stand && !Brief.inSeason(Brief.etDate(new Date()), cfg.stand.season));
  }

  const eventsOf = (d, id) => d && Array.isArray(d.events) ? d.events.map(ev => parseGame(ev, id)).filter(Boolean) : [];
  const scheduleUrl = (key, id, q) => ESPN + key + "/teams/" + id + "/schedule" + (q ? "?" + q : "");

  // Who the team is. This comes from the schedule because ESPN's own /teams/{id} address can't be
  // read from a web page (it sends no cross-site permission, unlike schedules and scoreboards).
  function teamInfo(key, id, raws) {
    const ts = raws.map(d => d && d.team).filter(t => t && t.displayName);
    if (!ts.length) return null;
    const pick = k => (ts.find(t => t[k]) || {})[k] || "";
    const mine = TEAMS.find(t => t.key === key && t.id === String(id));
    return { name: mine ? mine.name : ts[0].displayName, espnName: ts[0].displayName, abbr: pick("abbreviation"), color: pick("color"),
      alt: pick("alternateColor"), logo: pick("logo"), record: pick("recordSummary"), standing: pick("standingSummary") };
  }

  // Soccer: ESPN's "all" league has a club's cup games as well as its league's, results and
  // fixtures asked for apart. Elsewhere each part of the season is asked for by number, since the
  // default is only the current part (a bowl game hides the whole regular season).
  async function loadTeam(key, id) {
    const soccer = isSoccer(key);
    const urls = soccer ? [scheduleUrl("soccer/all", id), scheduleUrl("soccer/all", id, "fixture=true")]
      : [2, 1, 3].map(t => scheduleUrl(key, id, "seasontype=" + t));
    const raw = await Promise.all(urls.map(getJson));
    const info = teamInfo(key, id, raw);
    if (!info) return null;
    let games = mergeGames(raw.map(d => eventsOf(d, id))), lastSeason = false;
    if (!games.some(g => g.state === "post")) {
      // Between seasons: show how the last one went.
      const year = raw.map(d => d && d.requestedSeason && d.requestedSeason.year).find(Boolean);
      const old = soccer ? [scheduleUrl(key, id)]
        : year ? [2, 3].map(t => scheduleUrl(key, id, "season=" + (year - 1) + "&seasontype=" + t)) : [];
      const past = mergeGames((await Promise.all(old.map(getJson))).map(d => eventsOf(d, id))).filter(g => g.state === "post");
      // Soccer's combined feed can also be missing results mid-season; only call it over if it is.
      lastSeason = past.length > 0 && (!soccer || seasonOver(key));
      games = mergeGames([past, games]);
    }
    const next = split(games).next;
    if (next) await freshen(key, next);
    return { info, sched: { games, lastSeason, partial: raw.some(d => !d) } };
  }

  // The scoreboard knows more about a game than a schedule does: a live score without the lag,
  // the other team's colors, and the TV channel.
  async function freshen(key, g) {
    const league = isSoccer(key) ? "soccer/" + (g.compSlug || key.slice(7)) : key;
    const groups = key === "football/college-football" ? "&groups=80" : /college-basketball/.test(key) ? "&groups=50" : "";
    const data = await getJson(ESPN + league + "/scoreboard?limit=500" + groups + "&dates=" + etDay(g.ms).replace(/-/g, ""));
    const ev = data && (data.events || []).find(e => String(e.id) === g.id);
    const f = ev && parseGame(ev, g.me.id);
    if (!f) return;
    const side = (a, b) => Object.assign(a, { score: b.score, color: b.color || a.color, alt: b.alt || a.alt, rank: b.rank || a.rank });
    Object.assign(g, { state: f.state, off: f.off, detail: f.detail, result: f.result, tv: f.tv || g.tv,
      me: side(g.me, f.me), opp: side(g.opp, f.opp) });
  }

  // A game as a Games-page scoreboard card.
  function card(g, label) {
    const status = g.state === "in" ? (g.detail || "Live") : g.state === "post" ? "Final" : dayName(g.ms) + " · " + time(g);
    const cls = g.state === "in" ? "live" : g.state === "post" ? "final" : "pre";
    const rows = (g.home ? [g.opp, g.me] : [g.me, g.opp]).map(t => {
      const color = SB.teamColor({ color: t.color, alternateColor: t.alt });
      const show = g.state !== "pre" && t.score !== "";
      return '<div class="sb-row"><span class="sb-logo">' + (t.logo ? '<img src="' + esc(t.logo) + '" alt="">' : '<span class="sb-abbr">' + esc(t.abbr) + "</span>") + "</span>" +
        '<div class="sb-who"><span class="sb-bar" style="--tc:' + color + ";--tk:" + SB.inkOn(color) + '">' +
        (t.rank ? '<span class="sb-rank">#' + t.rank + "</span>" : "") + '<span class="sb-name">' + esc(t.short) + "</span></span></div>" +
        '<div class="sb-well" role="img" aria-label="' + esc(t.name + ": " + (show ? t.score : "no score yet")) + '">' + SB.ledSvg(show ? t.score : "--", Math.max(2, t.score.length)) + "</div></div>";
    }).join("");
    const foot = [g.tv ? "On " + g.tv : "", g.venue].filter(Boolean).join(" · ") || g.competition;
    const tag = g.url ? "a" : "div";
    return "<" + tag + ' class="game sb game--' + cls + '"' + (g.url ? ' href="' + esc(g.url) + '" target="_blank" rel="noopener"' : "") + ">" +
      '<div class="sb-top"><div class="sb-status">' + (g.state === "in" ? '<span class="sb-dot"></span>' : "") + esc(status) + "</div>" +
      '<div class="sb-meta"><span class="sb-league">' + esc(g.competition || label) + "</span></div></div>" + rows +
      '<div class="sb-blue"><div class="sb-foot"><span class="sb-result">' + esc(foot) + "</span></div></div></" + tag + ">";
  }

  const WORD = { W: "Win", L: "Loss", D: "Draw" };
  function row(g, soccer) {
    const tag = g.url ? "a" : "div";
    const extra = [soccer ? g.competition : g.preseason ? "Preseason" : "", g.note, g.state === "pre" ? g.tv : ""].filter(Boolean).join(" · ");
    const end = g.off ? '<span class="tm-time">' + esc(g.detail || "Off") + "</span>"
      : g.state === "post"
        ? '<span class="tm-score">' + esc(g.me.score) + "–" + esc(g.opp.score) + "</span>" +
          (g.result ? '<b class="tm-res tm-res--' + g.result + '" aria-label="' + WORD[g.result] + '">' + (g.result === "D" && !soccer ? "T" : g.result) + "</b>" : "")
        : '<span class="tm-time">' + esc(g.state === "in" ? g.detail || "Live" : time(g)) + "</span>";
    return "<li><" + tag + ' class="tm-row"' + (g.url ? ' href="' + esc(g.url) + '" target="_blank" rel="noopener"' : "") + ">" +
      '<span class="tm-date">' + esc(dayName(g.ms)) + "</span>" +
      '<span class="tm-opp"><span class="tm-where">' + where(g) + "</span>" + logoImg(g.opp, "tm-logo-s") +
      '<span class="tm-names"><b>' + (g.opp.rank ? "#" + g.opp.rank + " " : "") + esc(g.opp.name) + "</b>" + (extra ? "<small>" + esc(extra) + "</small>" : "") + "</span></span>" +
      '<span class="tm-end">' + end + "</span></" + tag + "></li>";
  }
  const list = (games, soccer) => '<ul class="tm-list">' + games.map(g => row(g, soccer)).join("") + "</ul>";
  const head = (title, small) => '<div class="league-head"><h3 class="league-name">' + esc(title) + "</h3>" +
    (small ? '<span class="tm-chip">' + esc(small) + "</span>" : "") + "</div>";

  function standingsHtml(key, t) {
    if (!t) return "";
    return t.groups.map(g => {
      const cols = t.soccer ? ["GP", "W", "D", "L", "GD", "Pts"] : ["W", "L"].concat(g.ties ? ["T"] : [], ["GB", "Strk"]);
      let last = 0;
      const gap = '<tr class="stand-gap"><td colspan="' + (cols.length + 2) + '">&middot;&middot;&middot;</td></tr>';
      let rows = "";
      g.rows.forEach(r => {
        if (r.rank > last + 1) rows += gap;
        last = r.rank;
        const cells = t.soccer ? [r.gp, r.w, r.d, r.l, r.gd, r.pts] : [r.w, r.l].concat(g.ties ? [r.t] : [], [r.gb, r.streak]);
        const name = '<span class="team-name">' + esc(r.short) + "</span>";
        rows += "<tr" + (r.mine ? ' class="me"' : "") + '><td class="col-rank">' + r.rank + '</td><td class="col-team"><div class="team-cell">' +
          (r.logo ? '<img class="team-logo" src="' + esc(r.logo) + '" alt="" loading="lazy">' : "") +
          (r.id && !r.mine ? '<a class="team-link" href="' + esc(teamHref(key, r.id)) + '">' + name + "</a>" : name) + "</div></td>" +
          cells.map(v => "<td>" + esc(v) + "</td>").join("") + "</tr>";
      });
      if (last < g.of) rows += gap;
      return '<p class="tm-note">' + g.notes.map(esc).join("<br>") + '</p><div class="standings-division tm-stand"><table class="stand"><tr><th class="col-rank">#</th><th class="col-team">Team</th>' +
        cols.map(c => "<th>" + c + "</th>").join("") + "</tr>" + rows + "</table></div>";
    }).join("");
  }

  let showAllUpcoming = false, showAllResults = false;

  function teamHtml(key, info, sched, stand) {
    const soccer = isSoccer(key), label = LABELS[key] || "";
    const back = '<p class="tm-back"><a href="/teams/">&larr; All my teams</a></p>';
    const color = SB.teamColor({ color: info.color, alternateColor: info.alt });
    const s = split(sched.games);
    const run = !sched.lastSeason ? streak(s.results) : "";
    const facts = [info.record, info.standing, run].filter(Boolean);
    let html = back + '<header class="tm-head" style="--tc:' + color + ";--tk:" + SB.inkOn(color) + '">' + logoImg(info, "tm-logo") +
      "<div><p>" + esc(label) + "</p><h2>" + esc(info.name) + "</h2>" + (facts.length ? "<p><b>" + facts.map(esc).join(" · ") + "</b></p>" : "") + "</div></header>";
    if (sched.partial) html += '<div class="error">Some games couldn\'t be loaded. Refresh to try again.</div>';
    html += head(s.live ? "On now" : "Next game");
    html += s.next ? '<div class="games-grid tm-next">' + card(s.next, label) + "</div>" : '<p class="tm-none">Nothing on the schedule right now.</p>';
    let results = head("Results", sched.lastSeason ? "Last season" : "");
    const recent = showAllResults ? s.results : s.results.slice(0, 5);
    results += recent.length ? list(recent, soccer) : '<p class="tm-none">No results yet this season.</p>';
    if (s.results.length > 5) results += '<button class="refresh-btn tm-more" type="button" data-more="results">' + (showAllResults ? "Show the last 5" : "Show all " + s.results.length + " results") + "</button>";
    html += '<div class="tm-cols"><section>' + results + "</section>" +
      (stand ? "<section>" + head("Standings", stand.final ? "Final" : "") + standingsHtml(key, stand.table) + "</section>" : "") + "</div>";
    if (s.upcoming.length) {
      const shown = showAllUpcoming ? s.upcoming : s.upcoming.slice(0, FIRST_UPCOMING);
      html += "<section>" + head("Coming up") + list(shown, soccer) +
        (s.upcoming.length > FIRST_UPCOMING ? '<button class="refresh-btn tm-more" type="button" data-more="upcoming">' + (showAllUpcoming ? "Show fewer" : "Show all " + s.upcoming.length + " games") + "</button>" : "") + "</section>";
    }
    return html;
  }

  async function loadStanding(key, name) {
    const by = standBy(key);
    if (!by) return null;
    const table = await Brief.loadLeagueStandings({ key, label: LABELS[key] || "", mine: [name], stand: { by } });
    // Before a season starts every row is zeros, which says nothing.
    if (!table || !table.groups.some(g => g.rows.some(r => r.mine && (r.w || r.l || r.t || r.d)))) return null;
    return { table, final: seasonOver(key) };
  }

  async function teamPage(key, id) {
    const out = $("#out");
    let cur = null, timer = null, busy = false;
    const draw = () => { out.innerHTML = teamHtml(key, cur.info, cur.sched, cur.stand); };
    async function load() {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        const got = await loadTeam(key, id);
        if (got) {
          const { info, sched } = got;
          // A refresh that lost part of the season keeps what's already on screen.
          cur = { info, sched: sched.partial && cur ? cur.sched : sched, stand: cur && cur.stand };
          document.title = info.name + " — Sports";
          draw();
          const stand = await loadStanding(key, info.espnName);
          if (stand) { cur.stand = stand; draw(); }
        } else if (!cur) {
          out.innerHTML = '<p class="tm-back"><a href="/teams/">&larr; All my teams</a></p><div class="error">Couldn\'t load this team. Refresh to try again.</div>';
        }
      } finally {
        busy = false;
        const live = cur && cur.sched.games.some(g => g.state === "in");
        timer = setTimeout(() => { if (!document.hidden) load(); }, live ? REFRESH_LIVE_MS : REFRESH_MS);
      }
    }
    out.addEventListener("click", e => {
      const b = e.target.closest("[data-more]");
      if (!b || !cur) return;
      const which = b.dataset.more;
      if (which === "results") showAllResults = !showAllResults; else showAllUpcoming = !showAllUpcoming;
      draw();
      const again = out.querySelector('[data-more="' + which + '"]');
      if (again) again.focus();
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
    await load();
  }

  async function listPage() {
    const out = $("#out");
    const cards = await Promise.all(TEAMS.map(async t => {
      const soccer = isSoccer(t.key);
      const raws = [await getJson(soccer ? scheduleUrl("soccer/all", t.id, "fixture=true") : scheduleUrl(t.key, t.id))];
      let games = eventsOf(raws[0], t.id);
      // Before the first real game, preseason and spring training come first.
      if (!soccer && !games.some(g => g.state === "post")) {
        raws.push(await getJson(scheduleUrl(t.key, t.id, "seasontype=1")));
        games = mergeGames([games, eventsOf(raws[1], t.id)]);
      }
      const info = teamInfo(t.key, t.id, raws);
      const started = split(games).next;
      if (started && started.ms <= Date.now()) await freshen(t.key, started);
      const next = split(games).next;
      return { t, failed: !info, info: info || { name: t.name, logo: "" }, next };
    }));
    // Soonest game first; teams with nothing scheduled keep TEAMS order at the end.
    cards.sort((a, b) => (a.next ? a.next.ms : Infinity) - (b.next ? b.next.ms : Infinity) || 0);
    out.innerHTML = '<ul class="tm-tiles">' + cards.map(({ t, info, next, failed }) => {
      const color = SB.teamColor({ color: info.color, alternateColor: info.alt });
      return '<li><a class="tm-tile" style="--tc:' + color + '" href="' + esc(teamHref(t.key, t.id)) + '">' + logoImg(info, "tm-logo-m") +
        '<span class="tm-names"><b>' + esc(t.name) + "</b><small>" + esc([LABELS[t.key], info.record].filter(Boolean).join(" · ")) + "</small>" +
        '<span class="tm-tile-next">' + (next ? (next.state === "in" ? "On now " : esc(dayName(next.ms)) + (next.tbd ? " " : ", " + esc(time(next).replace(" ET", "")) + " ")) + where(next) + " " + esc(next.opp.short) : failed ? "Couldn't load. Refresh to try again." : "No game scheduled") + "</span></span></a></li>";
    }).join("") + "</ul>";
  }

  const asked = new URLSearchParams(location.search).get("team");
  const team = parseTeamParam(asked);
  if (team) teamPage(team.key, team.id);
  else listPage();
})(typeof self !== "undefined" ? self : this);
