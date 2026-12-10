/* Sports — Daily Brief (page)
 * Shows yesterday's recap plus today's preview. The data comes from
 * brief-core.js. At 7:30 AM ET a scheduled job on Jared-Server writes both
 * halves to /brief/snapshot.json (scripts/sports-brief.mjs), so the page opens
 * instantly; the preview is then refreshed live from ESPN so start times,
 * lines and live scores stay current. With no usable snapshot (before 7:30, or
 * a missed run) it builds the whole brief live. ?date=YYYY-MM-DD shows an
 * older day's recap.
 */
(function () {
  "use strict";

  const Core = window.BriefCore;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const today = Core.etDate(new Date());
  const yesterday = Core.addDays(today, -1);

  function pickDate() {
    const m = /[?&]date=(\d{4}-\d{2}-\d{2})/.exec(location.search);
    // Never show today or the future: the recap is for games that are over.
    return m && m[1] <= yesterday ? m[1] : yesterday;
  }

  const SB = window.Scoreboard;

  // A game as the same scoreboard card Games uses: a status pennant, one row
  // per team with its colored bar and a dot-matrix score, a blue strip with
  // the result, and a paper strip for why it matters and ESPN's recap.
  function gameCard(g) {
    const pre = g.preview && !g.live;
    const state = g.preview ? (g.live ? "live" : "pre") : "final";
    const status = g.preview ? g.when : (g.detail ? g.detail.replace(/^FT(?=-|$)/, "Final").replace("Final-", "Final/") : "Final");
    const tv = g.preview && g.tv ? '<span class="sb-tv">' + esc(g.tv) + "</span>" : "";
    let html = '<div class="game sb game--' + state + (g.mine ? " game--me" : "") + '">' +
      '<div class="sb-top"><div class="sb-status">' + (g.live ? '<span class="sb-dot"></span>' : "") + esc(status) + "</div>" +
      '<div class="sb-meta"><span class="sb-league">' + esc(g.league.label) + "</span>" + tv + "</div></div>";

    const noScore = t => pre || t.score == null || t.score === "";
    const slots = Math.max(2, ...[g.away, g.home].map(t => noScore(t) ? 2 : String(t.score).length));
    const decided = !g.preview && (g.away.winner || g.home.winner);
    [g.away, g.home].forEach(t => {
      const color = SB.teamColor({ color: t.color, alternateColor: t.alt });
      const logo = t.logo ? '<img src="' + esc(t.logo) + '" alt="" loading="lazy">'
        : '<span class="sb-abbr">' + esc((t.abbr || t.name || "").slice(0, 3)) + "</span>";
      html += '<div class="sb-row' + (decided && !t.winner ? " sb-lost" : "") + '">' +
        '<span class="sb-logo">' + logo + "</span>" +
        '<div class="sb-who"><span class="sb-bar" style="--tc:' + color + ";--tk:" + SB.inkOn(color) + '">' +
        (t.rank ? '<span class="sb-rank">#' + t.rank + "</span>" : "") +
        '<span class="sb-name">' + esc(t.short || t.name) + "</span></span>" +
        (t.rec ? '<div class="sb-rec">' + esc(t.rec) + "</div>" : "") + "</div>" +
        '<div class="sb-well" role="img" aria-label="' + esc(t.name + ": " + (noScore(t) ? "no score yet" : t.score)) + '">' +
        SB.ledSvg(noScore(t) ? "--" : t.score, slots) + "</div></div>";
    });

    html += '<div class="sb-blue"><div class="sb-foot"><span class="sb-result">' + esc(resultLine(g)) + "</span></div></div>";
    const sticker = g.mine ? ["My team", " sb-sticker--red"] : g.note ? [g.note, ""] : null;
    if (sticker) html += '<span class="sb-sticker' + sticker[1] + '">' + esc(sticker[0]) + "</span>";

    const link = g.url ? ' <a href="' + esc(g.url) + '" target="_blank" rel="noopener">' + (g.preview ? "Game page" : "Full recap") + "</a>" : "";
    let story = "";
    if (g.preview) {
      if (g.why && !g.mine) story = "<b>Why it made the list:</b> " + esc(g.why);
    } else if (g.why) {
      // Why it mattered first, then ESPN's one-line headline for what happened.
      story = "<b>" + esc(g.why) + "</b>" + (g.recap && g.recap.title ? " " + esc(g.recap.title) + "." : "");
    } else if (g.recap) {
      story = (g.recap.title ? "<b>" + esc(g.recap.title) + ".</b> " : "") +
        (g.recap.body ? esc(g.recap.body.replace(/^[—–-]\s*/, "")) : "");
    }
    if (story || link) html += '<div class="sb-extra"><p class="brief-recap">' + story + link + "</p></div>";
    return html + "</div>";
  }

  // The blue strip: who won (or leads), else the betting line, else the channel.
  function resultLine(g) {
    const a = Number(g.away.score), h = Number(g.home.score);
    const scored = g.away.score !== "" && g.home.score !== "" && Number.isFinite(a) && Number.isFinite(h);
    if (!g.preview || (g.live && scored)) {
      if (!scored) return "";
      const short = t => t.short || t.name;
      if (a === h) return g.live ? "All square" : (/^soccer\//.test(g.league.key) ? "Draw" : "Tied");
      const lead = a > h ? g.away : g.home;
      return short(lead) + (g.live ? " lead by " : " win by ") + Math.abs(a - h);
    }
    return g.line || (g.tv ? "On " + g.tv : "");
  }

  const count = n => n + (n === 1 ? " game" : " games");

  // A section head, drawn like a league's pennant on Games.
  const head = (title, small) => '<div class="league-head"><h3 class="league-name">' + esc(title) + "</h3>" +
    (small ? '<span class="brief-count">' + esc(small) + "</span>" : "") + "</div>";
  const grid = games => '<div class="games-grid">' + games.map(gameCard).join("") + "</div>";


  // One half of the page: My Teams, then the top 10 of everything else.
  function half(sel, o) {
    let html = sel.mine.length
      ? head("My Teams", count(sel.mine.length)) + grid(sel.mine)
      : head("My Teams") + '<div class="brief-status">' + o.none + "</div>";
    if (sel.others.length) {
      html += head("Top " + sel.others.length + " Around Sports", "of " + sel.otherTotal + " other " + o.noun) + grid(sel.others);
    }
    return html;
  }

  // The page's two halves, drawn like Games' Spotlight head.
  const part = (title, kicker) => '<div class="spotlight-head"><div><span class="spotlight-kicker">' + esc(kicker) +
    '</span><h2>' + esc(title) + "</h2></div></div>";

  function render(brief) {
    const recap = brief.recap, pre = brief.preview;
    let html = "";
    if (pre) html += part("Yesterday's Recap", "Finals");
    html += recap.total
      ? half(recap, { none: "None of my teams played.", noun: "finals" })
      : '<div class="brief-status">No finished games found for this day' + (brief.failed ? " (some leagues failed to load)" : "") + ".</div>";
    if (pre) {
      html += part("Today's Preview", "Coming up");
      html += pre.total
        ? half(pre, { none: "None of my teams play today.", noun: "games today" })
        : '<div class="brief-status">No upcoming games found for today.</div>';
    }
    $("#out").innerHTML = html;
    $("#summary").textContent = recap.total + " finals yesterday" + (pre ? " · " + pre.total + " games on today" : "") +
      (brief.failed ? " · " + brief.failed + " feeds unavailable" : "");
  }

  function setNav(iso) {
    const d = new Date(iso + "T12:00:00Z");
    $("#dateTitle").textContent = d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
    document.title = "Daily Brief, " + iso + " — Sports";
    const prev = $("#prevDay"), next = $("#nextDay");
    prev.href = "?date=" + Core.addDays(iso, -1);
    const n = Core.addDays(iso, 1);
    if (n > yesterday) { next.setAttribute("aria-disabled", "true"); next.removeAttribute("href"); }
    else next.href = n === yesterday ? "/brief/" : "?date=" + n;
  }

  // The 7:30 AM snapshot, if it is for the day we want to show.
  async function loadSnapshot(iso) {
    try {
      const res = await fetch("/brief/snapshot.json", { cache: "no-cache" });
      if (!res.ok) return null;
      const snap = await res.json();
      return snap && snap.version === 2 && snap.recapDate === iso && snap.recap && snap.preview ? snap : null;
    } catch (e) {
      return null;
    }
  }

  async function init() {
    const iso = pickDate();
    setNav(iso);
    // Today's preview only goes with the default view; for an older day, "today" is long over.
    if (iso !== yesterday) { render(await Core.buildBrief({ recapDate: iso })); return; }

    const snap = await loadSnapshot(iso);
    if (!snap) { render(await Core.buildBrief()); return; }
    render(snap);
    // Start times, lines and live scores move after 7:30: refresh just the preview.
    const fresh = await Core.loadDay(today, "pre");
    if (fresh.games.length) render(Object.assign({}, snap, { preview: Core.select(fresh.games, true) }));
  }

  init();
})();
