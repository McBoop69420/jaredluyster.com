/* Sports — one game (/game/?game=football/nfl/401873145)
 * Everything about a game on this site, from ESPN's game summary: score, line score, scoring,
 * team and player stats, lineups, plays, and before it starts the odds, form and injuries.
 * Every game on Games, Brief and Teams opens here.
 *
 * The top half is DOM-free and tested in tests/sports-game.test.mjs.
 */
(function (root) {
  "use strict";

  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
  const arr = x => (Array.isArray(x) ? x : []);
  const str = x => (x == null ? "" : String(x));

  // "football/nfl/401873145" -> { key, id }, or null. Strict: it goes into ESPN's address.
  function parseGameParam(s) {
    const m = /^([a-z]+\/[a-z0-9._-]+)\/(\d{1,12})$/.exec(s || "");
    return m ? { key: m[1], id: m[2] } : null;
  }

  function parseHeader(data) {
    const h = (data && data.header) || {};
    const comp = arr(h.competitions)[0];
    const cs = arr(comp && comp.competitors);
    if (cs.length < 2) return null;
    const side = c => {
      const t = c.team || {};
      const total = arr(c.record).find(r => r.type === "total") || arr(c.record)[0];
      const rank = Number(c.rank);
      return {
        id: str(t.id || c.id), name: t.displayName || t.name || "TBD", short: t.shortDisplayName || t.name || t.displayName || "TBD",
        abbr: t.abbreviation || "", color: t.color, alt: t.alternateColor,
        logo: (arr(t.logos)[0] || {}).href || t.logo || "",
        score: str(c.score), winner: !!c.winner, record: (total && total.summary) || "", rank: rank > 0 && rank <= 25 ? rank : null,
        periods: arr(c.linescores).map(l => str(l.displayValue != null ? l.displayValue : l.value)),
        hits: c.hits, errors: c.errors, pens: c.shootoutScore, probable: arr(c.probables)[0] || null, possession: !!c.possession,
      };
    };
    const status = comp.status || {}, type = status.type || {};
    return {
      league: (h.league && (h.league.abbreviation || h.league.shortName || h.league.name)) || "",
      away: side(cs.find(c => c.homeAway === "away") || cs[1]), home: side(cs.find(c => c.homeAway === "home") || cs[0]),
      state: type.state || "pre", detail: type.shortDetail || type.detail || "", status: type.description || "",
      off: /postpon|cancel|abandon|suspend|forfeit/i.test(type.name || ""),
      ms: Date.parse(comp.date), tbd: h.timeValid === false || comp.timeValid === false,
      tv: [...new Set(arr(comp.broadcasts).filter(b => !/radio/i.test(str(b.type && (b.type.shortName || b.type.name))) && !/^ERADM$/.test(str(b.media && b.media.shortName))).map(b => (b.media && b.media.shortName) || "").filter(Boolean))],
      note: (arr(comp.notes)[0] || {}).headline || h.gameNote || "",
      regulation: (data.format && data.format.regulation && data.format.regulation.periods) || 0,
    };
  }

  // The score by period: { cols, rows: [away, home] }, or null where it says nothing (soccer, not started).
  function lineScore(g, key) {
    if (/^soccer\//.test(key) || g.state === "pre") return null;
    const mlb = /^baseball\//.test(key);
    const n = Math.max(g.away.periods.length, g.home.periods.length);
    if (!n) return null;
    const reg = g.regulation || (mlb ? 9 : 4);
    const cols = [];
    for (let i = 1; i <= Math.max(n, reg); i++) {
      const extra = i - reg;
      cols.push(extra <= 0 || mlb ? str(i) : /^hockey\//.test(key) && extra === 2 && n === i ? "SO" : extra === 1 ? "OT" : extra + "OT");
    }
    const row = t => {
      const cells = cols.map((c, i) => t.periods[i] != null ? t.periods[i] : mlb && g.state === "post" && t === g.home && i < n ? "x" : "");
      return cells.concat(t.score, mlb ? [str(t.hits), str(t.errors)] : []);
    };
    return { cols: cols.concat(mlb ? ["R", "H", "E"] : ["T"]), rows: [row(g.away), row(g.home)], totalAt: cols.length };
  }

  // What changed the score: [{ when, text, teamId, away, home }]. Basketball has too many to list.
  function scoring(data, key) {
    if (/^basketball\//.test(key) || /^soccer\//.test(key)) return [];
    const src = arr(data.scoringPlays).length ? data.scoringPlays : arr(data.plays).filter(p => p.scoringPlay);
    return src.map(p => ({ when: playWhen(p, key), text: p.text || "", teamId: str(p.team && p.team.id), away: str(p.awayScore), home: str(p.homeScore) }));
  }

  function playWhen(p, key) {
    const per = p.period || {}, clock = (p.clock && p.clock.displayValue) || "";
    if (/^baseball\//.test(key)) return [per.type === "Bottom" ? "Bot" : per.type || "", per.number || ""].join(" ").trim();
    const named = str(per.displayValue).replace(/^(\d)\w* Quarter$/, "Q$1").replace(/ Half$/, " half").replace(/ Overtime$/, " OT");
    const label = /^football\//.test(key) ? (per.number > 4 ? "OT" : per.number ? "Q" + per.number : "") : named || (per.number ? "P" + per.number : "");
    return [label, clock].filter(Boolean).join(" ");
  }

  // Soccer's goals, cards and subs, in order.
  function timeline(data) {
    return arr(data.keyEvents).filter(e => !e.shootout).map(e => {
      const type = (e.type && e.type.text) || "";
      const who = arr(e.participants).map(p => (p.athlete && p.athlete.displayName) || "");
      const kind = e.scoringPlay ? "goal" : /red card/i.test(type) ? "red" : /yellow card/i.test(type) ? "yellow" : /^substitution/i.test(type) ? "sub" : "";
      if (!kind) return null;
      let text = who[0] || e.shortText || type, extra = "";
      if (kind === "goal") extra = [/own goal/i.test(type) ? "Own goal" : /penalty/i.test(type) ? "Penalty" : "", who[1] && !/own goal/i.test(type) ? "Assist: " + who[1] : ""].filter(Boolean).join(" · ");
      if (kind === "sub" && who[1]) extra = "For " + who[1];
      return { kind, when: (e.clock && e.clock.displayValue) || "", text, extra, teamId: str(e.team && e.team.id) };
    }).filter(Boolean);
  }

  // Each team's totals side by side: [{ label, away, home }].
  function teamStats(data) {
    const teams = arr(data.boxscore && data.boxscore.teams);
    const at = side => teams.find(t => t.homeAway === side) || teams[side === "away" ? 0 : 1];
    const a = arr(at("away") && at("away").statistics), h = arr(at("home") && at("home").statistics);
    return a.map(s => {
      const o = h.find(x => x.name === s.name);
      // Baseball nests its totals, and the box score already has them.
      if (!o || s.displayValue == null || o.displayValue == null) return null;
      const label = str(s.label || s.name);
      return { label: /^[A-Z ]{6,}$/.test(label) ? label[0] + label.slice(1).toLowerCase() : label, away: str(s.displayValue), home: str(o.displayValue) };
    }).filter(Boolean);
  }

  const HOCKEY_SKATER = ["G", "A", "+/-", "SOG", "HT", "BS", "PIM", "TOI"];
  const KEEP = { batting: ["AB", "R", "H", "RBI", "HR", "BB", "K", "AVG"], pitching: ["IP", "H", "R", "ER", "BB", "K", "PC", "ERA"],
    forwards: HOCKEY_SKATER, defenses: HOCKEY_SKATER, skaters: HOCKEY_SKATER, goalies: ["SA", "SV", "SV%", "GA", "TOI"] };
  const GROUP = { defenses: "Defense", defensive: "Defense", kickReturns: "Kick returns", puntReturns: "Punt returns" };

  // Player box scores: [{ teamId, groups: [{ name, cols, rows: [{ name, pos, starter, cells }], totals, out }] }], away first.
  function playerStats(data) {
    const order = arr(data.boxscore && data.boxscore.teams).filter(t => t.homeAway === "away").map(t => str(t.team && t.team.id));
    return arr(data.boxscore && data.boxscore.players).map(p => ({
      teamId: str(p.team && p.team.id),
      groups: arr(p.statistics).map(s => {
        const key = s.name || s.type || "", labels = arr(s.labels), keep = KEEP[key];
        const idx = keep ? keep.map(l => labels.indexOf(l)).filter(i => i >= 0) : labels.map((l, i) => i);
        const all = arr(s.athletes);
        const played = all.filter(a => !a.didNotPlay && arr(a.stats).length);
        const totals = arr(s.totals);
        return {
          name: GROUP[key] || (key ? key[0].toUpperCase() + key.slice(1) : ""), cols: idx.map(i => labels[i]),
          rows: played.map(a => ({ name: (a.athlete && a.athlete.displayName) || "", pos: (a.athlete && a.athlete.position && a.athlete.position.abbreviation) || "",
            starter: !!a.starter, cells: idx.map(i => str(a.stats[i])) })),
          totals: totals.some(t => t !== "") ? idx.map(i => str(totals[i])) : null,
          out: all.filter(a => a.didNotPlay).map(a => (a.athlete && a.athlete.displayName) || "").filter(Boolean),
        };
      }).filter(g => g.rows.length),
    })).filter(p => p.groups.length).sort((a, b) => order.includes(b.teamId) - order.includes(a.teamId));
  }

  // Every play, oldest first: [{ when, text, away, home, scored }].
  function allPlays(data, key) {
    if (arr(data.commentary).length) return data.commentary.map(c => ({ when: (c.time && c.time.displayValue) || "", text: c.text || "", scored: /^goal!/i.test(c.text || "") })).filter(p => p.text);
    let src = arr(data.plays);
    if (!src.length && data.drives) {
      const cur = data.drives.current, seen = new Set();
      src = arr(data.drives.previous).concat(cur ? [cur] : []).flatMap(d => arr(d.plays)).filter(p => !seen.has(p.id) && seen.add(p.id));
    }
    if (/^baseball\//.test(key)) src = src.filter(p => p.scoringPlay || (p.type && p.type.type === "play-result"));
    return src.filter(p => p.text).map(p => ({ when: playWhen(p, key), text: p.text, away: str(p.awayScore), home: str(p.homeScore), scored: !!p.scoringPlay }));
  }

  // Services that show the game, other than ESPN's own.
  const WATCH = { FOX: ["FOX One", "https://www.foxone.com/"], FS1: ["FOX One", "https://www.foxone.com/"], FS2: ["FOX One", "https://www.foxone.com/"],
    BTN: ["FOX One", "https://www.foxone.com/"], CBS: ["Paramount+", "https://www.paramountplus.com/live-tv/"], CBSSN: ["Paramount+", "https://www.paramountplus.com/live-tv/"],
    ABC: ["ABC", "https://abc.com/watch-live"], NBC: ["Peacock", "https://www.peacocktv.com/channels/nbc-local"], PEACOCK: ["Peacock", "https://www.peacocktv.com/channels/nbc-local"] };
  function watchOn(g, key) {
    if (g.state === "post" || g.off || !/^football\//.test(key)) return null;
    const hit = g.tv.map(n => WATCH[n.toUpperCase()]).find(Boolean);
    return hit ? { name: hit[0], url: hit[1] } : null;
  }

  const core = { parseGameParam, parseHeader, lineScore, scoring, timeline, teamStats, playerStats, allPlays, watchOn };
  if (typeof module === "object" && module.exports) { module.exports = core; return; }

  // ---- Page ---------------------------------------------------------------
  const out = document.querySelector("#out");
  const SB = root.Scoreboard;
  const LIVE_MS = 20 * 1000, SOON_MS = 60 * 1000, IDLE_MS = 5 * 60 * 1000;
  const REDS = "17", REDS_MLB_ID = 113;
  const esc = s => str(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (ms, o) => new Date(ms).toLocaleString("en-US", Object.assign({ timeZone: "America/New_York" }, o));
  const day = ms => fmt(ms, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const shortDay = ms => fmt(ms, { month: "short", day: "numeric" });
  const head = title => '<div class="league-head"><h3 class="league-name">' + esc(title) + "</h3></div>";
  const section = (title, body, cls) => body ? '<section class="' + (cls || "") + '">' + head(title) + body + "</section>" : "";
  const teamLink = (key, t, inner) => /^\d+$/.test(t.id) && Number(t.id) > 0
    ? '<a class="team-link" href="/teams/?team=' + esc(key + "/" + t.id) + '">' + inner + "</a>" : inner;
  const logo = (t, cls) => t.logo ? '<img class="' + cls + '" src="' + esc(t.logo) + '" alt="" loading="lazy">' : '<span class="' + cls + ' tm-badge">' + esc(t.abbr.slice(0, 3)) + "</span>";

  async function getJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function board(g, key) {
    const pre = g.state === "pre" || (g.off && !g.away.score);
    const row = (t, o) => {
      const color = SB.teamColor({ color: t.color, alternateColor: t.alt });
      const bar = '<span class="sb-bar" style="--tc:' + color + ";--tk:" + SB.inkOn(color) + '">' + (t.rank ? '<span class="sb-rank">#' + t.rank + "</span>" : "") +
        '<span class="sb-name">' + esc(t.name) + "</span></span>";
      const lost = g.state === "post" && !t.winner && o.winner;
      return '<div class="sb-row' + (lost ? " sb-lost" : "") + '"><span class="sb-logo">' + (t.logo ? '<img src="' + esc(t.logo) + '" alt="">' : '<span class="sb-abbr">' + esc(t.abbr) + "</span>") + "</span>" +
        '<div class="sb-who">' + teamLink(key, t, bar) + (t.record ? '<div class="sb-rec">' + esc(t.record) + "</div>" : "") + "</div>" +
        '<div class="sb-well" role="img" aria-label="' + esc(t.name + ": " + (pre ? "no score yet" : t.score)) + '">' + SB.ledSvg(pre || t.score === "" ? "--" : t.score, Math.max(2, g.away.score.length, g.home.score.length)) + "</div></div>";
    };
    const status = g.off ? g.status : g.state === "in" ? g.detail || "Live" : g.state === "post" ? g.detail || "Final" : g.tbd ? "Time TBD" : fmt(g.ms, { hour: "numeric", minute: "2-digit" }) + " ET";
    const cls = g.state === "in" ? "live" : g.state === "post" ? "final" : "pre";
    const pens = g.away.pens != null && g.home.pens != null ? "Penalties: " + g.away.abbr + " " + g.away.pens + ", " + g.home.abbr + " " + g.home.pens : "";
    const foot = pens || g.note || (g.state !== "post" && g.tv.length ? "On " + g.tv.slice(0, 3).join(", ") : "") || day(g.ms);
    return '<div class="games-grid gm-board"><div class="game sb game--' + cls + '"><div class="sb-top"><div class="sb-status">' + (g.state === "in" ? '<span class="sb-dot"></span>' : "") + esc(status) +
      '</div><div class="sb-meta"><span class="sb-league">' + esc(g.league) + "</span></div></div>" + row(g.away, g.home) + row(g.home, g.away) +
      '<div class="sb-blue"><div class="sb-foot"><span class="sb-result">' + esc(foot) + "</span></div></div></div></div>";
  }

  const table = (cols, rows, k, cls) => '<div class="gm-scroll" data-keep="' + esc(k) + '"><table class="gm-table ' + (cls || "") + '"><thead><tr>' +
    cols.map((c, i) => "<th" + (i ? "" : ' class="gm-l"') + ">" + esc(c) + "</th>").join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>";
  const cells = (list, boldAt) => list.map((c, i) => "<td" + (i === boldAt ? ' class="gm-b"' : "") + ">" + esc(c) + "</td>").join("");

  function lineHtml(g, key) {
    const l = lineScore(g, key);
    if (!l) return "";
    return table([""].concat(l.cols), [g.away, g.home].map((t, i) => '<tr><th class="gm-l" scope="row">' + esc(t.abbr || t.short) + "</th>" + cells(l.rows[i], l.totalAt) + "</tr>"), "line", "gm-line");
  }

  function eventList(items, g, showScore) {
    const team = id => id === g.away.id ? g.away : id === g.home.id ? g.home : null;
    return '<ul class="tm-list">' + items.map(p => {
      const t = team(p.teamId);
      return '<li class="tm-row"><span class="gm-when">' + esc(p.when) + "</span>" + (t ? logo(t, "tm-logo-s") : "") +
        '<span class="tm-names gm-grow"><span>' + (p.kind ? '<b class="gm-kind gm-kind--' + p.kind + '">' + { goal: "Goal", red: "Red card", yellow: "Yellow card", sub: "Sub" }[p.kind] + "</b> " : "") + esc(p.text) + "</span>" +
        (p.extra ? "<small>" + esc(p.extra) + "</small>" : "") + "</span>" + (showScore ? '<span class="tm-score">' + esc(p.away) + "–" + esc(p.home) + "</span>" : "") + "</li>";
    }).join("") + "</ul>";
  }

  function statsHtml(stats, g) {
    if (!stats.length) return "";
    return table([g.away.abbr, "", g.home.abbr], stats.map(s => "<tr><td>" + esc(s.away) + '</td><th scope="row">' + esc(s.label) + "</th><td>" + esc(s.home) + "</td></tr>"), "stats", "gm-compare");
  }

  function playersHtml(players, g) {
    return players.map(p => {
      const t = p.teamId === g.home.id ? g.home : g.away;
      return "<h4>" + logo(t, "tm-logo-s") + esc(t.name) + "</h4>" + p.groups.map((grp, i) =>
        table([grp.name || "Player"].concat(grp.cols), grp.rows.map(r => '<tr><th class="gm-l" scope="row">' + esc(r.name) + (r.pos ? " <small>" + esc(r.pos) + "</small>" : "") + "</th>" + cells(r.cells) + "</tr>")
          .concat(grp.totals ? ['<tr class="gm-total"><th class="gm-l" scope="row">Team</th>' + cells(grp.totals) + "</tr>"] : []), "p" + p.teamId + i) +
        (grp.out.length ? '<p class="gm-small">Did not play: ' + esc(grp.out.join(", ")) + "</p>" : "")).join("");
    }).join("");
  }

  function leadersHtml(data, g) {
    const by = id => arr((arr(data.leaders).find(l => str(l.team && l.team.id) === id) || {}).leaders);
    const a = by(g.away.id), h = by(g.home.id);
    const one = (c, t) => {
      const l = c && arr(c.leaders)[0];
      return l && l.athlete ? "<div>" + '<small>' + esc(t.abbr) + "</small><b>" + esc(l.athlete.displayName) + "</b><span>" + esc(l.displayValue) + "</span></div>" : "<div></div>";
    };
    const rows = a.map(c => { const o = h.find(x => x.name === c.name); return arr(c.leaders).length || (o && arr(o.leaders).length) ? "<li><h4>" + esc(c.displayName) + "</h4>" + one(c, g.away) + one(o, g.home) + "</li>" : ""; }).join("");
    return rows ? '<ul class="gm-leaders">' + rows + "</ul>" : "";
  }

  function lineupsHtml(data, g) {
    return [g.away, g.home].map(t => {
      const r = arr(data.rosters).find(x => str(x.team && x.team.id) === t.id);
      const list = arr(r && r.roster), start = list.filter(p => p.starter), subs = list.filter(p => !p.starter && p.subbedIn);
      if (!start.length) return "";
      const li = p => "<li><span>" + esc(p.jersey) + "</span>" + esc(p.athlete && p.athlete.displayName) + " <small>" + esc(p.position && p.position.abbreviation) + (p.subbedOut ? " · off" : "") + "</small></li>";
      return "<div><h4>" + logo(t, "tm-logo-s") + esc(t.name) + (r.formation ? " <small>" + esc(r.formation) + "</small>" : "") + "</h4><ul>" + start.map(li).join("") + "</ul>" +
        (subs.length ? '<p class="gm-small">Came on</p><ul>' + subs.map(li).join("") + "</ul>" : "") + "</div>";
    }).join("");
  }

  function infoHtml(data, g, key) {
    const gi = data.gameInfo || {}, v = gi.venue || {}, ad = v.address || {}, rows = [];
    const add = (k, val) => { if (val) rows.push("<dt>" + esc(k) + "</dt><dd>" + esc(val) + "</dd>"); };
    add("Date", day(g.ms) + (g.tbd ? "" : ", " + fmt(g.ms, { hour: "numeric", minute: "2-digit" }) + " ET"));
    add("Where", [v.fullName, [ad.city, ad.state || ad.country].filter(Boolean).join(", ")].filter(Boolean).join(" · "));
    add("TV", g.tv.join(", "));
    if (gi.attendance > 0) add("Attendance", Number(gi.attendance).toLocaleString("en-US"));
    const w = gi.weather;
    if (w && g.state !== "post") add("Weather", [w.temperature != null ? w.temperature + "°" : "", w.displayValue || ""].filter(Boolean).join(" "));
    [g.away, g.home].forEach(t => { if (g.state === "pre" && t.probable && t.probable.athlete) add(t.abbr + " starter", t.probable.athlete.displayName); });
    const o = arr(data.pickcenter)[0];
    if (o && g.state === "pre") {
      const ml = (t, x) => x && x.moneyLine != null ? t.abbr + " " + (x.moneyLine > 0 ? "+" : "") + x.moneyLine : "";
      add("Line", [o.details, o.overUnder ? "O/U " + o.overUnder : ""].filter(Boolean).join(" · "));
      add("Moneyline", [ml(g.away, o.awayTeamOdds), o.drawOdds && o.drawOdds.moneyLine != null ? "Draw " + (o.drawOdds.moneyLine > 0 ? "+" : "") + o.drawOdds.moneyLine : "", ml(g.home, o.homeTeamOdds)].filter(Boolean).join(" · "));
    }
    let home = null;
    const wp = arr(data.winprobability), last = wp[wp.length - 1];
    if (g.state === "in" && last && last.homeWinPercentage != null) home = last.homeWinPercentage * 100;
    else if (g.state === "pre" && data.predictor && data.predictor.homeTeam) home = Number(data.predictor.homeTeam.gameProjection);
    if (home != null && Number.isFinite(home) && !/^soccer\//.test(key)) add("Chance to win", g.away.abbr + " " + Math.round(100 - home) + "% · " + g.home.abbr + " " + Math.round(home) + "%");
    return '<dl class="gm-info">' + rows.join("") + "</dl>";
  }

  function formHtml(data, g) {
    return [g.away, g.home].map(t => {
      const evs = arr((arr(data.lastFiveGames).find(x => str(x.team && x.team.id) === t.id) || {}).events);
      return evs.length ? "<div><h4>" + logo(t, "tm-logo-s") + esc(t.name) + "</h4><ul>" + evs.map(e => "<li>" + '<b class="tm-res tm-res--' + (/^[WLD]$/.test(e.gameResult) ? e.gameResult : "D") + '">' + esc(e.gameResult) + "</b> " + esc(e.score) + " " + esc(e.atVs) + " " +
        esc(e.opponent && e.opponent.displayName) + " <small>" + esc(shortDay(e.gameDate)) + "</small></li>").join("") + "</ul></div>" : "";
    }).join("");
  }

  function injuriesHtml(data, g) {
    return [g.away, g.home].map(t => {
      const list = arr((arr(data.injuries).find(x => str(x.team && x.team.id) === t.id) || {}).injuries);
      return list.length ? "<div><h4>" + logo(t, "tm-logo-s") + esc(t.name) + "</h4><ul>" + list.map(i => "<li>" + esc(i.athlete && i.athlete.displayName) + " <small>" +
        esc([i.athlete && i.athlete.position && i.athlete.position.abbreviation, i.status, i.details && i.details.type].filter(Boolean).join(" · ")) + "</small></li>").join("") + "</ul></div>" : "";
    }).join("");
  }

  function seriesHtml(data, key, id) {
    const s = arr(data.seasonseries).find(x => arr(x.events).length > 1);
    if (!s) return "";
    return (s.summary ? '<p class="tm-note">' + esc(s.summary) + "</p>" : "") + '<ul class="tm-list">' + s.events.map(e => {
      const cs = arr(e.competitors), a = cs.find(c => c.homeAway === "away") || {}, h = cs.find(c => c.homeAway === "home") || {};
      const st = (e.statusType && e.statusType.state) || e.status, name = c => (c.team && c.team.abbreviation) || "";
      const here = str(e.id) === id, tag = here || !/^\d+$/.test(e.id) ? "div" : "a";
      return "<li><" + tag + ' class="tm-row"' + (tag === "a" ? ' href="/game/?game=' + esc(key + "/" + e.id) + '"' : "") + '><span class="tm-date">' + esc(shortDay(e.date)) + '</span><span class="gm-grow">' + esc(name(a) + " at " + name(h)) + (here ? " (this game)" : "") +
        '</span><span class="tm-score">' + (st === "pre" ? "" : esc(a.score) + "–" + esc(h.score)) + "</span></" + tag + "></li>";
    }).join("") + "</ul>";
  }

  const open = new Set();   // <details> the reader opened: kept through live redraws
  const more = (k, title, body) => '<details class="gm-more" data-k="' + k + '"' + (open.has(k) ? " open" : "") + "><summary>" + esc(title) + "</summary>" + (open.has(k) ? body() : "") + "</details>";
  const playRows = (plays, soccer) => '<ul class="tm-list gm-plays">' + plays.map(p => '<li class="tm-row' + (p.scored ? " gm-scored" : "") + '"><span class="gm-when">' + esc(p.when) + '</span><span class="gm-grow">' + esc(p.text) + "</span>" +
    (soccer || !p.away ? "" : '<span class="tm-score">' + esc(p.away) + "–" + esc(p.home) + "</span>") + "</li>").join("") + "</ul>";

  function pageHtml(data, g, key, id, watch) {
    const soccer = /^soccer\//.test(key), live = g.state === "in", pre = g.state === "pre";
    const watchBtn = watch ? '<p><a class="refresh-btn gm-watch" href="' + esc(watch.url) + '" target="_blank" rel="noopener">Watch on ' + esc(watch.name) + "</a></p>" : "";
    let html = board(g, key) + watchBtn + lineHtml(g, key);
    const art = data.article;
    if (g.state === "post" && art && art.type === "Recap" && art.headline)
      html += '<div class="gm-recap"><b>' + esc(art.headline) + "</b>" + (art.description ? "<p>" + esc(art.description.replace(/^[—–-]\s*/, "")) + "</p>" : "") + "</div>";
    const plays = pre ? [] : allPlays(data, key);
    if (live && plays.length && !soccer) html += section("Latest plays", playRows(plays.slice(-5).reverse(), soccer));
    if (soccer) {
      const t = timeline(data);
      html += section("Key moments", t.length ? eventList(t, g, false) : "");
      const shots = arr(data.shootout).map(s => "<li><b>" + esc(s.team) + "</b> " + arr(s.shots).map(x => '<span title="' + esc(x.player) + '">' + (x.didScore ? "Scored" : "Missed") + "</span>").join(", ") + "</li>").join("");
      html += section("Penalty shootout", shots ? '<ul class="gm-pens">' + shots + "</ul>" : "");
    } else {
      const s = pre ? [] : scoring(data, key);
      html += section("Scoring", s.length ? eventList(s, g, true) : "");
    }
    const stats = teamStats(data);
    html += '<div class="tm-cols"><div>' + section(pre ? "Season leaders" : "Leaders", leadersHtml(data, g)) + section("Game info", infoHtml(data, g, key)) + "</div>" +
      section(pre ? "Season stats" : "Team stats", statsHtml(stats, g)) + "</div>";
    html += section("Player stats", playersHtml(pre ? [] : playerStats(data), g));
    const lineups = soccer ? lineupsHtml(data, g) : "";
    html += section("Lineups", lineups && '<div class="gm-two">' + lineups + "</div>");
    if (plays.length) html += section("Play by play", more("plays", (open.has("plays") ? "Hide" : "Show") + " all " + plays.length + " plays", () => playRows(live ? plays.slice().reverse() : plays, soccer)));
    const form = pre ? formHtml(data, g) : "", inj = g.state === "post" ? "" : injuriesHtml(data, g);
    html += section("Last five games", form && '<div class="gm-two">' + form + "</div>") + section("Injuries", inj && '<div class="gm-two">' + inj + "</div>") + section("Season series", seriesHtml(data, key, id));
    return html;
  }

  // MLB.tv has the Reds' own games; its link needs MLB's number for the game.
  async function redsWatch(g, key) {
    if (key !== "baseball/mlb" || g.state === "post" || g.off || ![g.away.id, g.home.id].includes(REDS)) return null;
    const date = new Date(g.ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const d = await getJson("https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=" + REDS_MLB_ID + "&date=" + date);
    const games = arr(d && d.dates).flatMap(x => arr(x.games)).filter(x => x.gamePk);
    // A doubleheader has two: take the one starting nearest this game.
    games.sort((a, b) => Math.abs(Date.parse(a.gameDate) - g.ms) - Math.abs(Date.parse(b.gameDate) - g.ms));
    return games.length ? { name: "MLB.tv", url: "https://www.mlb.com/tv/g" + Number(games[0].gamePk) + "/" } : null;
  }

  const back = '<p class="tm-back"><a href="/" data-back>&larr; Back</a></p>';
  function gamePage(key, id) {
    let cur = null, timer = null, busy = false, watch = null, askedReds = false;
    const draw = () => {
      const kept = {};
      out.querySelectorAll("[data-keep]").forEach(e => { kept[e.dataset.keep] = e.scrollLeft; });
      out.innerHTML = back + pageHtml(cur.data, cur.g, key, id, watch || watchOn(cur.g, key));
      out.querySelectorAll("[data-keep]").forEach(e => { if (kept[e.dataset.keep]) e.scrollLeft = kept[e.dataset.keep]; });
    };
    async function load() {
      if (busy) return;
      busy = true;
      clearTimeout(timer);
      try {
        const data = await getJson(ESPN + key + "/summary?event=" + id);
        const g = data && parseHeader(data);
        if (g) {
          cur = { data, g };
          if (g.state === "post") watch = null;
          document.title = g.away.short + (g.state === "pre" ? " at " + g.home.short : " " + g.away.score + ", " + g.home.short + " " + g.home.score) + " — Sports";
          draw();
          if (!askedReds) { askedReds = true; watch = await redsWatch(g, key); if (watch) draw(); }
        } else if (!cur) {
          out.innerHTML = back + '<div class="error">Couldn\'t load this game. Refresh to try again.</div>';
        }
      } finally {
        busy = false;
        const g = cur && cur.g;
        const wait = !g ? SOON_MS : g.state === "in" ? LIVE_MS : g.state === "pre" && g.ms - Date.now() < 3600000 ? SOON_MS : IDLE_MS;
        timer = setTimeout(() => { if (!document.hidden) load(); }, wait);
      }
    }
    // Plays are only drawn while open: a basketball game has hundreds.
    out.addEventListener("click", e => {
      const s = e.target.closest(".gm-more > summary");
      if (s && cur) {
        e.preventDefault();
        const k = s.parentElement.dataset.k;
        if (!open.delete(k)) open.add(k);
        draw();
        out.querySelector('[data-k="' + k + '"] > summary').focus();
      }
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
    load();
  }

  // Back goes to wherever on this site the game was opened from.
  out.addEventListener("click", e => {
    if (!e.target.closest("[data-back]") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) { e.preventDefault(); history.back(); }
  });

  const game = parseGameParam(new URLSearchParams(location.search).get("game"));
  if (game) gamePage(game.key, game.id);
  else out.innerHTML = '<p class="tm-back"><a href="/">&larr; Games</a></p><div class="error">That link doesn\'t name a game.</div>';
})(typeof self !== "undefined" ? self : this);
