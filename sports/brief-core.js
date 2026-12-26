/* Sports — Daily Brief core
 * The data half of the brief: which leagues to ask ESPN about, how a finished
 * or upcoming game is scored for "worth reading", the My Teams + top 10
 * selection, and my teams' standings. DOM-free, so the page (brief.js) and the 7:30 AM snapshot job
 * (scripts/sports-brief.mjs) run the same code and cannot disagree.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BriefCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
  const TOP_N = 10;

  // `mine` marks the teams I follow (same list as the Games page).
  // `stand`: show my team's standings while the league is in season.
  //   by "division": the division table (needs ESPN's level=3 nesting).
  //   by "conference": the conference table. by "table": one league table.
  //   season: first game through the final, as "MM-DD" (same dates as the
  //   Games page); a window that ends earlier in the year runs into the next.
  // College teams get none: the Games page doesn't show college standings either.
  const LEAGUES = [
    { key: "baseball/mlb", label: "MLB", mine: ["Cincinnati Reds"], stand: { by: "division", season: ["03-26", "11-01"] } },
    { key: "football/nfl", label: "NFL", mine: ["Cincinnati Bengals"], stand: { by: "division", season: ["09-05", "02-10"] } },
    { key: "football/college-football", label: "NCAAF", mine: ["Kentucky Wildcats", "Louisville Cardinals"], q: "groups=80&limit=500", college: true },
    { key: "basketball/nba", label: "NBA", mine: ["San Antonio Spurs"], stand: { by: "conference", season: ["10-20", "06-20"] } },
    { key: "basketball/mens-college-basketball", label: "NCAAM", mine: ["Kentucky Wildcats", "Louisville Cardinals"], q: "groups=50&limit=500", college: true },
    { key: "basketball/womens-college-basketball", label: "NCAAW", mine: ["Kentucky Wildcats", "Louisville Cardinals"], q: "groups=50&limit=500", college: true },
    { key: "hockey/nhl", label: "NHL", mine: [] },
    { key: "basketball/wnba", label: "WNBA", mine: [] },
    { key: "soccer/eng.1", label: "Premier League", mine: ["Liverpool", "Arsenal"], stand: { by: "table", season: ["08-15", "05-25"] } },
    { key: "soccer/usa.1", label: "MLS", mine: ["FC Cincinnati"], stand: { by: "conference", season: ["02-21", "12-07"] } },
    { key: "soccer/usa.nwsl", label: "NWSL", mine: ["Racing Louisville FC"], stand: { by: "table", season: ["03-13", "11-22"] } },
    { key: "soccer/usa.usl.1", label: "USL Championship", mine: ["Lexington SC"], stand: { by: "conference", season: ["03-07", "11-22"] } },
    { key: "soccer/usa.w.usl.1", label: "USL Super League", mine: ["Lexington SC"], stand: { by: "table", season: ["08-15", "05-31"] } },
    { key: "soccer/esp.1", label: "La Liga", mine: ["Athletic Club"], stand: { by: "table", season: ["08-15", "05-25"] } },
    { key: "soccer/mex.1", label: "Liga MX", mine: [] },
    { key: "soccer/ger.1", label: "Bundesliga", mine: [] },
    { key: "soccer/ita.1", label: "Serie A", mine: [] },
    { key: "soccer/fra.1", label: "Ligue 1", mine: [] },
    { key: "soccer/uefa.champions", label: "UCL", mine: [] },
    { key: "soccer/uefa.europa", label: "UEL", mine: [] },
    { key: "soccer/ned.1", label: "Eredivisie", mine: [] },
    // National teams play across many ESPN competitions; fetch each, label by competition.
    ...[
      ["soccer/fifa.world", "World Cup"], ["soccer/fifa.wwc", "Women's World Cup"],
      ["soccer/fifa.worldq.concacaf", "WC Qualifying · Concacaf"], ["soccer/fifa.worldq.uefa", "WC Qualifying · UEFA"],
      ["soccer/fifa.worldq.conmebol", "WC Qualifying · CONMEBOL"], ["soccer/concacaf.nations.league", "Concacaf Nations League"],
      ["soccer/uefa.nations", "UEFA Nations League"], ["soccer/uefa.euroq", "Euro Qualifying"],
      ["soccer/fifa.friendly", "Int'l Friendly"], ["soccer/fifa.friendly.w", "Women's Int'l Friendly"],
    ].map(([key, label]) => ({ key, label, mine: ["United States"], intl: true })),
  ];

  const etDate = d => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }); // YYYY-MM-DD
  const addDays = (iso, n) => {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  function isMine(league, name) {
    return league.mine.some(t => name.toLowerCase().indexOf(t.toLowerCase()) >= 0);
  }

  // How worth-reading a finished game is, for picking the top 10.
  function interest(a, h, stakes, ranked, detail, hasRecap) {
    const sa = parseFloat(a.score), sh = parseFloat(h.score);
    const margin = Number.isFinite(sa) && Number.isFinite(sh) ? Math.abs(sa - sh) : 99;
    const both = a.rank != null && h.rank != null;
    const upset = (a.rank != null && !a.winner && h.winner && h.rank == null) ||
                  (h.rank != null && !h.winner && a.winner && a.rank == null);
    return (stakes ? 30 : 0) + (both ? 25 : ranked ? 12 : 0) + (upset ? 25 : 0) +
      (/OT|SO|Pens|extra/i.test(detail) ? 15 : 0) + (margin <= 3 ? 10 : margin <= 6 ? 5 : 0) +
      (hasRecap ? 8 : 0);
  }

  // Record "W-L", "W-L-OTL" or soccer "W-D-L" -> { games, wins, losses, pct } or null.
  function readRec(rec, soccer) {
    const n = String(rec || "").split("-").map(Number);
    if (n.length < 2 || n.some(x => !Number.isFinite(x))) return null;
    const games = n.reduce((s, x) => s + x, 0);
    if (!games) return null;
    const losses = soccer ? (n[2] || 0) : n.slice(1).reduce((s, x) => s + x, 0);
    // Soccer: share of available points, so a draw counts for something.
    const pct = soccer ? (3 * n[0] + n[1]) / (3 * games) : n[0] / games;
    return { games, wins: n[0], losses, pct };
  }

  // One or two plain sentences on why a finished game mattered, built only
  // from what the scoreboard says: rankings, records, the score by period.
  function whyItMattered(league, away, home, detail) {
    const sport = league.key.split("/")[0];
    const soccer = sport === "soccer";
    const pair = [away, home];
    const W = pair.find(t => t.raw.winner), L = pair.find(t => t !== W);
    const out = [];
    // US pro teams read as "the Bengals"; schools, clubs and countries don't.
    const pro = /^(football\/nfl|basketball\/nba|basketball\/wnba|baseball\/mlb|hockey\/nhl)$/.test(league.key);
    pair.forEach(t => { t.short = (pro ? "the " : "") + t.short; });
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const nm = t => (t.rank != null ? "No. " + t.rank + " " : "") + t.short;
    const mine = t => isMine(league, t.name);

    if (W && L) {
      const sw = parseFloat(W.raw.score), sl = parseFloat(L.raw.score);
      const margin = sw - sl;
      const rw = readRec(W.raw.rec, soccer), rl = readRec(L.raw.rec, soccer);

      // Upsets: by poll ranking first, then by record.
      if (L.rank != null && W.rank == null) out.push("Upset: unranked " + W.short + " beat " + nm(L) + ".");
      else if (L.rank != null && W.rank != null && W.rank - L.rank >= 8) out.push("Upset: " + nm(W) + " beat " + nm(L) + ".");
      else if (W.rank == null && L.rank == null && rw && rl && rw.games >= 6 && rl.games >= 6 && rl.pct - rw.pct >= 0.25)
        out.push("Upset: " + W.short + " (" + W.raw.rec + ") beat " + L.short + " (" + L.raw.rec + ").");
      else if (W.rank != null && L.rank != null) out.push("Top-25 matchup: " + nm(W) + " beat " + nm(L) + ".");

      // Streaks the result started or ended.
      if (rl && rl.losses === 1 && rl.games >= 5) out.push("First loss of the season for " + L.short + " (" + L.raw.rec + ").");
      if (rw && rw.wins === 1 && rw.games >= 4) out.push("First win of the season for " + W.short + ".");

      // Comebacks, from the running score at the end of each period.
      const big = { basketball: 12, football: 14, baseball: 4, hockey: 2, soccer: 2 }[sport] || 99;
      const lw = W.raw.ls, ll = L.raw.ls;
      if (lw.length && lw.length === ll.length) {
        let cw = 0, cl = 0, worst = 0;
        for (let i = 0; i < lw.length - 1; i++) { cw += lw[i]; cl += ll[i]; worst = Math.max(worst, cl - cw); }
        if (worst >= big) out.push(cap(W.short) + " came back from " + worst + " down.");
      }

      if (/AET|extra time/i.test(detail)) out.push("Went to extra time.");
      else if (/OT|extra/i.test(detail)) out.push("Went to overtime.");
      else if (/SO|shootout/i.test(detail)) out.push("Decided in a shootout.");
      else if (/Pens|penalt/i.test(detail)) out.push("Decided on penalties.");
      else {
        const close = { basketball: 3, football: 3, baseball: 1 }[sport];
        if (close && margin <= close) out.push("Decided by " + margin + ".");
      }

      if (rw && rw.losses === 0 && rw.wins >= 5) out.push("Still unbeaten: " + W.short + " " + W.raw.rec + ".");
    }

    const why = out.slice(0, 2);
    // For my teams, always say where the season stands.
    pair.filter(mine).forEach(t => {
      if (!t.raw.rec || why.some(s => s.indexOf(t.raw.rec) >= 0)) return;
      why.push(cap(t.short) + " now " + t.raw.rec + ".");
    });
    return why.join(" ");
  }

  // Plain reasons an upcoming game made the cut, from the same signals that
  // weight it: stakes, rankings, records, the betting line. Up to three.
  function whyPreview(league, a, h, o) {
    const out = [];
    const nm = t => (t.rank != null ? "No. " + t.rank + " " : "") + t.name;
    if (o.stakes) out.push(o.note ? "High stakes: " + o.note + "." : "High stakes: postseason game.");
    if (a.rank != null && h.rank != null) out.push("Top-25 matchup: " + nm(a) + " at " + nm(h) + ".");
    else if (o.ranked) {
      const r = a.rank != null ? a : h, other = r === a ? h : a;
      out.push(nm(r) + " plays unranked " + other.name + ".");
    }
    const soccer = league.key.indexOf("soccer/") === 0;
    const ra = readRec(a.rec, soccer), rh = readRec(h.rec, soccer);
    if (ra && rh && ra.games >= 6 && rh.games >= 6) {
      if (ra.pct >= 0.65 && rh.pct >= 0.65) out.push("Two winning teams: " + a.name + " (" + a.rec + ") and " + h.name + " (" + h.rec + ").");
      else if (Math.abs(ra.pct - rh.pct) <= 0.1 && ra.pct >= 0.5 && rh.pct >= 0.5 && !out.length) out.push("Evenly matched: " + a.rec + " against " + h.rec + ".");
    }
    if (o.closeLine && out.length < 3) out.push("The line has it close (" + o.spreadText + ").");
    if (o.live && out.length < 3) out.push("Already underway.");
    if (!out.length) out.push(league.college ? "One of the day's better college games on the board." : "A pro game on a slate that is mostly college.");
    return out.slice(0, 3).join(" ");
  }

  // mode "post": finished games (the recap). mode "pre": not started or live (the preview).
  function parse(ev, league, mode) {
    const comp = (ev.competitions && ev.competitions[0]) || {};
    const cs = comp.competitors || [];
    if (cs.length < 2) return null;
    const status = ev.status || comp.status || {};
    const type = status.type || {};
    if (type.name === "STATUS_POSTPONED" || type.name === "STATUS_CANCELED") return null;
    const preview = mode === "pre";
    if (preview ? type.state === "post" : type.state !== "post") return null;
    const away = cs.find(c => c.homeAway === "away") || cs[0];
    const home = cs.find(c => c.homeAway === "home") || cs[1];
    const side = c => {
      const r = c.curatedRank && c.curatedRank.current;
      return {
        name: c.team.displayName,
        // For the scoreboard card: the short name on the team's colored bar.
        short: c.team.shortDisplayName || c.team.displayName,
        abbr: c.team.abbreviation || "",
        color: c.team.color || "",
        alt: c.team.alternateColor || "",
        logo: c.team.logo || (c.team.logos && c.team.logos[0] && c.team.logos[0].href) || "",
        score: c.score,
        rec: (c.records && c.records[0] && c.records[0].summary) || "",
        winner: !!c.winner,
        rank: typeof r === "number" && r <= 25 ? r : null,
      };
    };
    const a = side(away), h = side(home);
    const note = (comp.notes && comp.notes[0] && comp.notes[0].headline) || "";
    const mine = isMine(league, a.name) || isMine(league, h.name);
    const stakes = !!((ev.season && ev.season.type === 3) || (/champion|final|playoff|bowl|cup/i.test(note) && !/group play/i.test(note)));
    const ranked = a.rank != null || h.rank != null;
    // Kept small: this object goes into the snapshot file.
    const lg = { key: league.key, label: league.label, intl: !!league.intl, college: !!league.college };

    if (preview) {
      const odds = comp.odds && comp.odds[0];
      const nets = (comp.broadcasts || []).find(b => b.market === "national") || (comp.broadcasts || [])[0];
      const line = [odds && odds.details, odds && odds.overUnder ? "O/U " + odds.overUnder : ""].filter(Boolean).join(" · ");
      const closeLine = !!(odds && typeof odds.spread === "number" && Math.abs(odds.spread) <= 3);
      const live = type.state === "in";
      const when = live ? (type.shortDetail || type.detail || "Live") :
        new Date(ev.date).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET";
      const both = a.rank != null && h.rank != null;
      return {
        id: league.key + ":" + ev.id, league: lg, away: a, home: h, note, preview: true, live,
        when, startMs: new Date(ev.date).getTime(), line, tv: nets && nets.names ? nets.names.join("/") : "",
        mine,
        why: whyPreview(league, a, h, { stakes, note, ranked, closeLine, live, spreadText: odds && odds.details ? odds.details : "" }),
        weight: (mine ? 100 : 0) + (stakes ? 30 : 0) + (both ? 25 : ranked ? 12 : 0) + (closeLine ? 8 : 0) + (live ? 5 : 0),
      };
    }

    const hl = (comp.headlines || []).find(x => x.type === "Recap") || (comp.headlines || [])[0] || null;
    const detail = type.detail && !/^final$/i.test(type.detail) ? type.detail : ""; // "Final/OT", "FT-Pens"
    // Only what whyItMattered needs; not stored in the snapshot.
    const forWhy = (c, t) => ({
      name: t.name, rank: t.rank,
      short: (league.college && c.team.location) || c.team.shortDisplayName || t.name, // "Central Connecticut", "Bengals"
      raw: { winner: t.winner, score: t.score, rec: t.rec, ls: (c.linescores || []).map(x => Number(x.value) || 0) },
    });
    return {
      id: league.key + ":" + ev.id, league: lg, away: a, home: h, note, detail,
      why: whyItMattered(league, forWhy(away, a), forWhy(home, h), detail),
      recap: hl && (hl.shortLinkText || hl.description) ? { title: hl.shortLinkText || "", body: hl.description || "" } : null,
      mine,
      weight: (mine ? 100 : 0) + interest(a, h, stakes, ranked, detail, !!hl),
    };
  }

  async function loadLeague(league, iso, mode) {
    const url = ESPN + league.key + "/scoreboard?" + (league.q || "limit=300") + "&dates=" + iso.replace(/-/g, "");
    try {
      const res = await fetch(url, typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : undefined);
      if (!res.ok) return { games: [], failed: true };
      const json = await res.json();
      return { games: (json.events || []).map(ev => parse(ev, league, mode)).filter(Boolean), failed: false };
    } catch (e) {
      return { games: [], failed: true };
    }
  }

  // Every league for one ET day -> { games, failed }.
  async function loadDay(iso, mode) {
    const results = await Promise.all(LEAGUES.map(l => loadLeague(l, iso, mode)));
    return {
      games: results.reduce((acc, r) => acc.concat(r.games), []),
      failed: results.filter(r => r.failed).length,
    };
  }

  // My Teams in full, then the top 10 of everything else. Pro leagues get a
  // small edge so a 150-game college night can't crowd them out. A preview is
  // shown in time order; a recap in order of interest.
  function select(games, preview) {
    const byTime = (a, b) => a.startMs - b.startMs;
    const byWeight = (a, b) => b.weight - a.weight;
    let mine = games.filter(g => g.mine).sort(byWeight);
    let others = games.filter(g => !g.mine)
      .map(g => Object.assign({}, g, { weight: g.weight + (g.league.college ? 0 : 15) }))
      .sort(byWeight).slice(0, TOP_N);
    if (preview) { mine = mine.sort(byTime); others = others.sort(byTime); }
    return { total: games.length, mine, others, otherTotal: games.length - mine.length };
  }

  // ---- Standings ---------------------------------------------------------
  const ESPN_STAND = "https://site.api.espn.com/apis/v2/sports/";
  const STAND_FULL = 8; // a table this short shows whole; longer ones trim to my teams
  const STAND_AROUND = 2; // rows kept above and below each of my teams

  function inSeason(iso, season) {
    const md = iso.slice(5), [a, b] = season;
    return a <= b ? md >= a && md <= b : md >= a || md <= b;
  }

  const ord = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  const half = x => (Number.isInteger(x) ? String(x) : x.toFixed(1));

  // ESPN standings JSON -> the tables that hold one of my teams, trimmed and
  // with a plain line per team on where it stands. DOM-free, snapshot-sized.
  function parseStandings(league, data) {
    const by = league.stand.by;
    const soccer = league.key.indexOf("soccer/") === 0;
    const blocks = [];
    (function walk(node, depth) {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (node.standings && Array.isArray(node.standings.entries) && node.standings.entries.length)
        blocks.push({ name: node.name || "", depth, entries: node.standings.entries });
      (node.children || []).forEach(c => walk(c, depth + 1));
    })(data, 0);
    if (!blocks.length) return null;

    let groups;
    if (by === "table") {
      // One league table, even if ESPN splits it.
      const seen = new Set(), entries = [];
      blocks.forEach(b => b.entries.forEach(e => {
        const id = e.team && (e.team.id || e.team.displayName);
        if (id && seen.has(id)) return;
        seen.add(id); entries.push(e);
      }));
      groups = [{ name: league.label, entries }];
    } else {
      const deepest = Math.max(...blocks.map(b => b.depth));
      groups = blocks.filter(b => b.depth === deepest);
    }
    groups = groups.filter(g => g.entries.some(e => e.team && isMine(league, e.team.displayName)));
    if (!groups.length) return null;

    const out = groups.map(g => {
      const rows = g.entries.map(e => {
        const st = {};
        (e.stats || []).forEach(x => { if (x.name) st[x.name] = x; });
        const num = k => (st[k] && Number.isFinite(Number(st[k].value)) ? Number(st[k].value) : null);
        const shown = k => (st[k] && st[k].displayValue != null ? String(st[k].displayValue) : "");
        const t = e.team || {};
        return {
          id: t.id ? String(t.id) : "", name: t.displayName || "", short: t.shortDisplayName || t.displayName || "", abbr: t.abbreviation || "",
          logo: (t.logos && t.logos[0] && t.logos[0].href) || t.logo || "",
          mine: isMine(league, t.displayName || ""),
          w: num("wins") || 0, l: num("losses") || 0, t: num("ties") || 0,
          pts: num("points"), gp: num("gamesPlayed"), gd: shown("pointDifferential"),
          pct: num("winPercent"), seed: num("playoffSeed"), streak: shown("streak"),
          ucl: soccer && !!(e.note && /^champions league$/i.test(String(e.note.description || "").trim())),
          _rank: num("rank"), _gd: num("pointDifferential") || 0, _gf: num("pointsFor") || 0,
        };
      });
      rows.sort(soccer
        ? (a, b) => (a._rank && b._rank ? a._rank - b._rank : 0) || (b.pts || 0) - (a.pts || 0) || b._gd - a._gd || b._gf - a._gf
        : (a, b) => (b.pct || 0) - (a.pct || 0) || (a.seed || 99) - (b.seed || 99) || b.w - a.w);
      const lead = rows[0];
      rows.forEach((r, i) => {
        r.rank = i + 1;
        if (!soccer) {
          const gb = ((lead.w - r.w) + (r.l - lead.l)) / 2;
          r.gb = gb <= 0 ? "-" : half(gb);
        }
      });
      const ties = rows.some(r => r.t > 0);

      // One line per team of mine: place, then the gap to the top (or the lead).
      const groupName = by === "table" ? "" : g.name;
      const where = groupName ? " in the " + groupName : "";
      const notes = rows.filter(r => r.mine).map(r => {
        const second = rows[1];
        // Level on games with the leader: "tied for 1st", whichever of the two ESPN lists first.
        if (!soccer && second && (r.rank === 1 ? second.gb === "-" : r.gb === "-")) {
          const other = rows.filter(x => x !== r && x.gb === "-").map(x => "the " + x.short);
          return r.short + ": tied for 1st" + where + " with " + other.join(" and ") + ".";
        }
        let s = r.short + ": " + ord(r.rank) + where;
        if (soccer) {
          if (r.rank === 1 && second) {
            const gap = (r.pts || 0) - (second.pts || 0);
            s += gap > 0 ? ", " + gap + (gap === 1 ? " point" : " points") + " clear" : ", level on points with " + second.short;
          } else if (r.rank > 1) {
            const gap = (lead.pts || 0) - (r.pts || 0);
            s += gap > 0 ? ", " + gap + (gap === 1 ? " point" : " points") + " behind " + lead.short : ", level on points with " + lead.short;
          }
        } else if (r.rank === 1 && second) {
          const gap = ((r.w - second.w) + (second.l - r.l)) / 2;
          s += gap > 0 ? ", " + half(gap) + (gap === 1 ? " game" : " games") + " ahead" : ", tied with the " + second.short;
        } else if (r.rank > 1) {
          s += ", " + r.gb + (r.gb === "1" ? " game" : " games") + " back";
        }
        return s + ".";
      });

      // Trim a long table to the leader plus a few rows around each of my teams.
      let keep = rows;
      if (rows.length > STAND_FULL) {
        const want = new Set([0]);
        rows.forEach((r, i) => {
          if (!r.mine) return;
          for (let j = i - STAND_AROUND; j <= i + STAND_AROUND; j++) if (j >= 0 && j < rows.length) want.add(j);
        });
        keep = rows.filter((r, i) => want.has(i));
      }
      // ESPN tags the Champions League places on the table itself; keep the
      // count for the key under the table, and the flag on each row for the cut line.
      const ucl = rows.filter(r => r.ucl).length;
      return {
        name: g.name, notes, of: rows.length, ties, ucl,
        rows: keep.map(r => {
          const o = { rank: r.rank, id: r.id, name: r.name, short: r.short, abbr: r.abbr, logo: r.logo, mine: r.mine, w: r.w, l: r.l };
          if (soccer) Object.assign(o, { d: r.t, gp: r.gp, gd: r.gd, pts: r.pts, ucl: r.ucl });
          else Object.assign(o, { t: r.t, pct: r.pct, gb: r.gb, streak: r.streak });
          return o;
        }),
      };
    });
    return { league: { key: league.key, label: league.label }, soccer, by, groups: out };
  }

  async function loadLeagueStandings(league) {
    const lvl = league.stand.by === "division" ? "level=3" : "";
    const urls = [
      ESPN_STAND + league.key + "/standings" + (lvl ? "?" + lvl : ""),
      ESPN_STAND + league.key + "/standings?season=" + new Date().getFullYear() + (lvl ? "&" + lvl : ""),
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : undefined);
        if (!res.ok) continue;
        const parsed = parseStandings(league, await res.json());
        if (parsed) return parsed;
      } catch (e) { /* try the next url */ }
    }
    return null;
  }

  // My teams' standings for every league that is in season on `iso`, in LEAGUES order.
  async function loadStandings(iso) {
    const leagues = LEAGUES.filter(l => l.stand && l.mine.length && inSeason(iso, l.stand.season));
    const tables = await Promise.all(leagues.map(loadLeagueStandings));
    return { tables: tables.filter(Boolean), failed: tables.filter(t => !t).length };
  }

  // The whole brief: yesterday's recap and, optionally, today's preview.
  async function buildBrief(opts) {
    opts = opts || {};
    const today = etDate(new Date());
    const recapDate = opts.recapDate || addDays(today, -1);
    const withPreview = opts.withPreview !== false && recapDate === addDays(today, -1);
    // Standings are only today's, so they go with the default view only, like the preview.
    const [recap, preview, standings] = await Promise.all([
      loadDay(recapDate, "post"),
      withPreview ? loadDay(today, "pre") : null,
      withPreview ? loadStandings(today) : null,
    ]);
    return {
      version: 4, // 2: teams carry short name, abbreviation and colors. 3: adds standings. 4: soccer rows flag Champions League places
      generatedAt: new Date().toISOString(),
      recapDate,
      previewDate: withPreview ? today : null,
      failed: recap.failed + (preview ? preview.failed : 0),
      recap: select(recap.games, false),
      preview: preview ? select(preview.games, true) : null,
      standings: standings ? standings.tables : null,
    };
  }

  return { LEAGUES, TOP_N, etDate, addDays, parse, select, loadDay, inSeason, parseStandings, loadLeagueStandings, loadStandings, buildBrief };
});
