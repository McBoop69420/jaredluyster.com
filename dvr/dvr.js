// DVR: one place to keep up with what to watch. YouTube videos you paste play here in YouTube's
// own player (with your place saved); shows you follow put their next episode in the queue, YouTube
// ones played here and Dropout ones opened on Dropout; Plex movies and shows come from a snapshot the
// server syncs. A friend's shared server's movies and shows play here, streamed from that server; the
// rest open in Plex. Nothing is recorded. Talks to /dvr/api/* (functions/dvr/api/[[path]].ts).
(function () {
  "use strict";

  var API = "/dvr/api/";
  var SAVE_EVERY_MS = 15000;
  var state = { queue: { items: [], shows: [] }, plex: null, playlist: null, shows: [], plexPlay: [] };
  var filters = loadFilters(); // per Plex library: "unwatched" | "all"
  var expanded = {}; // Plex libraries and show playlists showing everything, not just the first page
  var PAGE = 60;
  var player = null; // YT.Player
  var playing = null; // the queue item now in the player
  var saveTimer = null;
  var AUTOPLAY_SECS = 10;
  var CAPTIONS_SETTLE_MS = 3000;
  var captionsOffUntil = null; // set when the current video first plays
  var autoplay = loadAutoplay(); // play a show's next episode when one ends
  var countdown = null; // { item, left, timer } while the next episode counts down
  var ytReady = null; // Promise for the IFrame API

  var $ = function (id) { return document.getElementById(id); };
  var statusEl = $("status");
  var content = $("content");

  // ---------- tiny DOM helper (text only, never innerHTML) ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------- API ----------
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || "GET", credentials: "same-origin", keepalive: !!opts.keepalive, headers: {} };
    if (opts.body) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    return fetch(API + path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || "http-" + res.status);
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  var MAX_ROUNDS = 12; // requests in a row, so a server that always says "more" can't loop the page
  function load() {
    return api("state").then(function (data) {
      state.queue = data.queue || { items: [] };
      state.plex = data.plex || null;
      state.playlist = data.playlist || null;
      state.shows = Array.isArray(data.shows) ? data.shows : [];
      state.plexPlay = Array.isArray(data.plexPlay) ? data.plexPlay : [];
      statusEl.textContent = "";
      render();
      if (data.more) lookForNew(MAX_ROUNDS);
    }).catch(function (err) {
      if (err.status === 401) statusEl.textContent = "Your sign-in has expired. Reload the page to sign in again.";
      else if (err.status === 403) statusEl.textContent = "This account doesn't have access to the DVR.";
      else if (err.status === 503) statusEl.textContent = "The DVR isn't set up yet (no storage or owner list).";
      else statusEl.textContent = "Couldn't load the DVR. Check your connection and reload.";
    });
  }

  // ---------- formatting ----------
  function clock(s) {
    s = Math.max(0, Math.round(s || 0));
    var hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    return hh ? hh + ":" + two(mm) + ":" + two(ss) : mm + ":" + two(ss);
  }
  function length(s) {
    s = Math.round(s || 0);
    if (!s) return "";
    var hh = Math.floor(s / 3600), mm = Math.round((s % 3600) / 60);
    if (mm === 60) { hh++; mm = 0; }
    return hh ? hh + "h" + (mm ? " " + mm + "m" : "") : Math.max(1, mm) + "m";
  }
  function ago(iso) {
    var t = Date.parse(iso);
    if (!t) return "";
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var hrs = Math.round(m / 60);
    if (hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    var d = Math.round(hrs / 24);
    if (d < 30) return d + (d === 1 ? " day ago" : " days ago");
    return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  // ---------- render ----------
  // Newest release first. One whose release date isn't known yet goes by when it was added.
  function releasedAt(i) { return Date.parse(i.published || i.addedAt) || 0; }
  function unwatched() {
    return state.queue.items.filter(function (i) { return !i.watched; })
      .sort(function (a, b) { return releasedAt(b) - releasedAt(a); });
  }
  function watched() {
    return state.queue.items.filter(function (i) { return i.watched; })
      .sort(function (a, b) { return (b.watchedAt || "").localeCompare(a.watchedAt || ""); });
  }
  function inProgress(i) { return !i.watched && i.position > 5; }

  function render() {
    content.replaceChildren(renderContinue(), renderYouTube(), renderPlex());
    renderNav();
  }

  function renderNav() {
    var nav = $("nav");
    var links = [h("a", { href: "#continue", text: "Continue" }), h("a", { href: "#youtube", text: "YouTube" })];
    var libs = state.plex && Array.isArray(state.plex.libraries) ? state.plex.libraries : [];
    libs.forEach(function (lib) { links.push(h("a", { href: "#lib-" + lib.key, text: libLabel(lib) })); });
    nav.replaceChildren.apply(nav, links);
  }

  function section(id, title, count, tools) {
    var head = h("div", { class: "head" },
      h("h2", null, title, count === null ? null : h("span", { class: "count", text: String(count) })),
      tools || null);
    return h("section", { class: "block", id: id }, head);
  }

  // Continue watching: a title card for each show, the queue videos you started, and Plex's On Deck.
  // A show's card stands for its episode, so that episode gets no card of its own. Shows you've
  // finished go last.
  function renderContinue() {
    var caughtUp = function (show) { return showState(show).caughtUp; };
    var going = state.shows.filter(function (show) { return !caughtUp(show); });
    var finished = state.shows.filter(caughtUp);
    var yt = unwatched().filter(function (i) { return inProgress(i) && !onShowCard(i); });
    var deck = state.plex && Array.isArray(state.plex.onDeck) ? state.plex.onDeck : [];
    var count = going.length + yt.length + deck.length;
    var sec = section("continue", "Continue watching", count || null);
    if (!count && !finished.length) {
      sec.appendChild(h("p", { class: "empty", text: "Nothing in progress. Start something below." }));
      return sec;
    }
    var grid = h("div", { class: "grid wide" });
    going.forEach(function (show) { grid.appendChild(showCard(show)); });
    yt.forEach(function (item) { grid.appendChild(ytCard(item)); });
    deck.forEach(function (item) { grid.appendChild(plexCard(item, true)); });
    finished.forEach(function (show) { grid.appendChild(showCard(show)); });
    sec.appendChild(grid);
    var shown = openShow && showByKey(openShow);
    if (shown) sec.appendChild(episodePanel(shown));
    return sec;
  }

  // ---------- shows ----------
  function follows() { return Array.isArray(state.queue.shows) ? state.queue.shows : []; }
  function queueItem(id) { return state.queue.items.filter(function (i) { return i.id === id; })[0] || null; }
  function epName(ep) { return ep.label + (ep.title ? " · " + ep.title : ""); }

  // Where a show stands: the follow (null if not started), the episode that's up (the first one for
  // a show not started), its queue item, and whether you've watched to the end.
  function showState(show) {
    var eps = show.episodes || [];
    var f = follows().filter(function (x) { return x.key === show.key; })[0] || null;
    var idx = f ? eps.findIndex(function (e) { return e.id === f.current; }) : 0;
    var ep = idx >= 0 ? eps[idx] || null : null;
    var item = f && ep ? queueItem(ep.id) : null;
    var caughtUp = !!f && (!ep || (item && item.watched && idx === eps.length - 1));
    return { eps: eps, f: f, idx: Math.max(0, idx), ep: ep, item: item, caughtUp: caughtUp, left: caughtUp ? 0 : eps.length - Math.max(0, idx) };
  }
  // An episode watched on its own site (Dropout), which lets no other site play it: a link that opens
  // there in a new tab. Opening one that isn't up yet makes it the one that's up. "Watched" on the
  // show's card then brings up the next.
  function awayLink(show, ep, attrs) {
    attrs.href = ep.url;
    attrs.target = "_blank";
    attrs.rel = "noopener";
    attrs.onclick = function () {
      var s = showState(show);
      if (!(s.f && s.f.current === ep.id && s.item && !s.item.watched)) follow(show.key, ep.id);
    };
    return attrs;
  }
  function epThumb(ep) { return ep && ep.image ? ep.image : ytThumb(ep && ep.id); }

  function showByKey(key) { return state.shows.filter(function (s) { return s.key === key; })[0] || null; }

  // Whether a queue video is the episode its show's card already holds.
  function onShowCard(item) {
    var show = item.show && showByKey(item.show);
    var up = show && showState(show).item;
    return !!up && up.id === item.id;
  }

  // A show's title card: its next episode's thumbnail plays it (a show not started begins at its
  // first episode). "Episodes" opens the show's episode list under the cards.
  var openShow = null; // key of the show whose episode list is open
  function showCard(show) {
    var s = showState(show);
    var ep = s.ep;
    var canPlay = ep && !s.caughtUp;
    var resume = s.item && inProgress(s.item);
    var away = canPlay && ep.url;
    var thumb = h(away ? "a" : canPlay ? "button" : "span", away
      ? awayLink(show, ep, { class: "thumb", "aria-label": "Watch " + show.title + " " + epName(ep) + " on " + show.channel })
      : canPlay ? { type: "button", class: "thumb", "aria-label": "Play " + show.title + " " + epName(ep), onclick: function () { playEpisode(show, ep); } }
      : { class: "thumb" },
      h("img", { src: epThumb(ep || s.eps[s.eps.length - 1]), alt: "", loading: "lazy" }),
      canPlay ? h("span", { class: "play" }) : null,
      canPlay ? h("span", { class: "tag", text: resume ? clock(s.item.position) + " in" : s.f ? ep.label : "Start" }) : h("span", { class: "tag dark", text: "Caught up" }),
      away ? h("span", { class: "tag dark away", text: show.channel }) : null,
      s.item && s.item.duration && resume ? h("span", { class: "bar" }, h("span", { style: "width:" + Math.min(100, (s.item.position / s.item.duration) * 100).toFixed(1) + "%" })) : null);
    var open = openShow === show.key;
    var actions = h("div", { class: "actions" });
    if (s.item && !s.item.watched) {
      actions.appendChild(h("button", { type: "button", class: "btn small", text: "Watched", onclick: function () { setWatched(s.item, true); } }));
      actions.appendChild(h("button", { type: "button", class: "btn small", text: "Skip", onclick: function () { remove(s.item); } }));
    }
    actions.appendChild(h("button", { type: "button", class: "btn small", text: "Episodes", "aria-expanded": String(open), "aria-controls": "episodes", onclick: function () {
      openShow = open ? null : show.key;
      render();
      if (openShow) { var p = $("episodes"); if (p) p.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    } }));
    return h("div", { class: "card show-card" + (open ? " open" : "") + (s.caughtUp ? " seen" : "") },
      thumb,
      h("p", { class: "title", text: show.title }),
      h("p", { class: "meta", title: ep ? epName(ep) : "", text: s.caughtUp ? "All " + s.eps.length + " episodes watched" : s.f ? epName(ep) : plural(s.eps.length, "episode", "episodes") + " · " + (show.channel || "YouTube") }),
      s.f && !s.caughtUp ? h("p", { class: "meta", text: plural(s.left, "episode", "episodes") + " left" + (ep.duration ? " · " + length(ep.duration) : "") }) : null,
      actions);
  }

  // The open show's episodes, from the one that's up, twelve at first; "Show all" lists every one,
  // earlier ones dimmed. Playing one makes it the one that's up (the ones before it are skipped).
  var SHOW_PAGE = 12;
  function episodePanel(show) {
    var s = showState(show);
    var all = expanded["show-" + show.key];
    var from = all ? 0 : s.idx;
    var list = h("ol", { class: "playlist", "aria-label": show.title + " episodes" });
    (all ? s.eps : s.eps.slice(from, from + SHOW_PAGE)).forEach(function (e, n) {
      var at = from + n;
      var isUp = !!s.f && !s.caughtUp && at === s.idx;
      var resume = isUp && s.item && inProgress(s.item);
      list.appendChild(h("li", { class: isUp ? "up" : s.f && (at < s.idx || s.caughtUp) ? "past" : null },
        h(e.url ? "a" : "button", e.url
          ? awayLink(show, e, { class: "pl-thumb", "aria-label": "Watch " + epName(e) + " on " + show.channel })
          : { type: "button", class: "pl-thumb", "aria-label": "Play " + epName(e), onclick: function () { playEpisode(show, e); } },
          h("img", { src: epThumb(e), alt: "", loading: "lazy" })),
        h("span", { class: "pl-label", text: e.label }),
        h("span", { class: "pl-title", text: e.title || "" }),
        h("span", { class: "meta pl-meta", text: isUp ? "Up next" + (resume ? " · " + clock(s.item.position) + " in" : "") : (e.duration ? length(e.duration) : "") }),
        e.url ? h("a", awayLink(show, e, { class: "btn small" + (isUp ? " primary" : ""), text: "Watch" }))
          : h("button", { type: "button", class: "btn small" + (isUp ? " primary" : ""), text: resume ? "Resume" : "Play", onclick: function () { playEpisode(show, e); } })));
    });
    var tools = h("div", { class: "tools" },
      s.f ? h("button", { type: "button", class: "btn small danger", text: "Stop following", onclick: function () {
        if (window.confirm("Stop following " + show.title + "? Your place will be forgotten.")) unfollow(show.key);
      } }) : null,
      h("button", { type: "button", class: "btn small", text: "Close", onclick: function () { openShow = null; render(); } }));
    var panel = h("div", { class: "show-panel", id: "episodes" },
      h("div", { class: "head" },
        h("h3", null, show.channelUrl ? h("a", { href: show.channelUrl, target: "_blank", rel: "noopener", text: show.title }) : show.title,
          h("span", { class: "count", text: plural(s.eps.length, "episode", "episodes") })),
        tools),
      list);
    if (!all && (from > 0 || s.eps.length > from + SHOW_PAGE)) {
      panel.appendChild(h("p", { class: "more" }, h("button", {
        type: "button", class: "btn", text: "Show all " + s.eps.length,
        onclick: function () { expanded["show-" + show.key] = true; render(); },
      })));
    }
    return panel;
  }

  function ytThumb(id) { return "https://i.ytimg.com/vi/" + encodeURIComponent(id || "") + "/mqdefault.jpg"; }

  // Plays a show's episode. The one that's up just plays; any other (or the first, for a show not
  // started) becomes the one that's up, then plays.
  function playEpisode(show, ep) {
    var s = showState(show);
    if (s.f && ep.id === s.f.current && s.item && !s.item.watched) { play(s.item); return; }
    follow(show.key, ep.id).then(function () {
      var it = queueItem(ep.id);
      if (it && !it.watched) play(it);
    });
  }

  function follow(key, episodeId) {
    return api("shows/" + encodeURIComponent(key), { method: "POST", body: { episode: episodeId } }).then(function (data) {
      state.queue = data.queue;
      render();
    }).catch(function () { flash("Couldn't save that. Try again.", true); });
  }

  function unfollow(key) {
    return api("shows/" + encodeURIComponent(key), { method: "DELETE" }).then(function (data) {
      if (playing && playing.show === key && !playing.watched) closePlayer(false);
      state.queue = data.queue;
      render();
    }).catch(function () { flash("Couldn't save that. Try again.", true); });
  }

  // The queue split by category (categories.js), "Other" last, empty ones left out. Each keeps the
  // order it was given, newest release first.
  function byCategory(list) {
    var groups = (window.DVR_CATEGORIES || []).concat({ key: "other", title: "Other", channels: [] })
      .map(function (c) { return { key: c.key, title: c.title, channels: c.channels, items: [] }; });
    list.forEach(function (item) {
      var group = groups.filter(function (g) { return g.channels.indexOf(item.channel) >= 0; })[0];
      (group || groups[groups.length - 1]).items.push(item);
    });
    return groups.filter(function (g) { return g.items.length; });
  }

  // YouTube: the queue, by category. It leaves out show episodes: each show's card, under Continue watching,
  // holds its one.
  function renderYouTube() {
    var list = unwatched().filter(function (i) { return !i.show; });
    var sec = section("youtube", "YouTube", null);
    sec.appendChild(h("h3", { class: "sub", id: "queue" }, "Queue", h("span", { class: "count", text: String(list.length) })));
    var pl = state.playlist;
    sec.appendChild(h("p", { class: "meta source" }, pl
      ? "Videos you save to your YouTube playlist “" + pl.title + "” land here too. Checked " + ago(pl.syncedAt) + "."
      : "Paste links here."));
    if (!list.length) {
      sec.appendChild(h("p", { class: "empty", text: "Your queue is empty. Paste a YouTube link above, or anywhere on this page." }));
    } else {
      byCategory(list).forEach(function (group) {
        sec.appendChild(h("h4", { class: "category", id: "cat-" + group.key }, group.title, h("span", { class: "count", text: String(group.items.length) })));
        var grid = h("div", { class: "grid wide" });
        group.items.forEach(function (item) { grid.appendChild(ytCard(item)); });
        sec.appendChild(grid);
      });
    }
    var done = watched();
    if (done.length) {
      var rows = h("ul", { class: "rows" });
      done.slice(0, 200).forEach(function (item) {
        rows.appendChild(h("li", null,
          h("span", { class: "t" }, h("a", { href: watchUrl(item), target: "_blank", rel: "noopener", text: item.title }),
            item.channel ? h("span", { class: "meta", text: " · " + item.channel }) : null),
          h("span", { class: "meta", text: item.watchedAt ? "watched " + ago(item.watchedAt) : "" }),
          h("button", { type: "button", class: "btn small", text: "Watch again", onclick: function () { setWatched(item, false); } }),
          h("button", { type: "button", class: "btn small danger", text: "Remove", onclick: function () { remove(item); } })));
      });
      sec.appendChild(h("details", { class: "watched" }, h("summary", { text: "Watched (" + done.length + ")" }), rows));
    }
    return sec;
  }

  function watchUrl(item) {
    if (/^dropout-/.test(item.id)) {
      var show = showByKey(item.show);
      var ep = show && show.episodes.filter(function (e) { return e.id === item.id; })[0];
      return ep && ep.url || "https://watch.dropout.tv/";
    }
    return "https://www.youtube.com/watch?v=" + encodeURIComponent(item.id) + (item.position > 5 ? "&t=" + Math.floor(item.position) + "s" : "");
  }

  function ytCard(item) {
    var pct = item.duration ? Math.min(100, (item.position / item.duration) * 100) : 0;
    var thumb = h(item.embeddable ? "button" : "a", item.embeddable
      ? { type: "button", class: "thumb", "aria-label": "Play " + item.title, onclick: function () { play(item); } }
      : { class: "thumb", href: watchUrl(item), target: "_blank", rel: "noopener", "aria-label": "Open " + item.title + " on YouTube" },
      h("img", { src: "https://i.ytimg.com/vi/" + encodeURIComponent(item.id) + "/mqdefault.jpg", alt: "", loading: "lazy" }),
      h("span", { class: "play" }),
      inProgress(item) ? h("span", { class: "tag", text: clock(item.position) + " in" }) : null,
      !item.embeddable ? h("span", { class: "tag dark", text: "Opens YouTube" }) : null,
      item.duration ? h("span", { class: "dur", text: clock(item.duration) }) : null,
      pct > 0 ? h("span", { class: "bar" }, h("span", { style: "width:" + pct.toFixed(1) + "%" })) : null);
    return h("div", { class: "card" },
      thumb,
      h("p", { class: "title" }, h("a", { href: watchUrl(item), target: "_blank", rel: "noopener", title: item.title, text: item.title })),
      h("p", { class: "meta" },
        item.channelUrl ? h("a", { href: item.channelUrl, target: "_blank", rel: "noopener", class: "meta", text: item.channel }) : (item.channel || "YouTube"),
        item.published ? " · released " + ago(item.published) : " · added " + ago(item.addedAt)),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn small", text: "Watched", onclick: function () { setWatched(item, true); } }),
        h("button", { type: "button", class: "btn small danger", text: item.show ? "Skip" : "Remove", onclick: function () { remove(item); } })));
  }

  // ---------- Plex ----------
  // A shared library's items open on that friend's server.
  function plexUrl(key, server) {
    var id = server || (state.plex && state.plex.server && state.plex.server.machineId);
    return "https://app.plex.tv/desktop/#!/server/" + encodeURIComponent(id || "") + "/details?key=" + encodeURIComponent("/library/metadata/" + key);
  }

  function plexThumb(item) {
    return item.thumb ? API + "thumb/" + encodeURIComponent(item.thumb) : null;
  }

  function plexCard(item, wideOnDeck, server) {
    var srv = server || item.server;
    var url = plexUrl(item.key, srv);
    var here = playsHere(srv);
    var dur = item.duration || 0;
    var pct = dur && item.offset ? Math.min(100, (item.offset / dur) * 100) : 0;
    var heading = item.kind === "episode" ? item.show || item.title : item.title;
    var sub = [];
    if (item.kind === "episode") {
      sub.push((item.season != null ? "S" + item.season : "") + (item.episode != null ? "E" + item.episode : "") + (item.title ? " · " + item.title : ""));
    } else if (item.kind === "show") {
      sub.push(item.unwatched ? plural(item.unwatched, "unwatched episode", "unwatched episodes") : (item.episodes ? "All " + item.episodes + " watched" : ""));
    } else {
      if (item.year) sub.push(String(item.year));
      if (dur) sub.push(length(dur));
    }
    if (pct > 0 && dur) sub.push(length(dur - item.offset) + " left");
    var src = plexThumb(wideOnDeck && item.art ? { thumb: item.art } : item);
    var done = item.kind === "show" ? item.episodes > 0 && !item.unwatched : item.watched;
    return h("div", { class: "card" + (done ? " seen" : "") },
      h(here ? "button" : "a", here
        ? { type: "button", class: "thumb", "aria-label": "Play " + heading, onclick: function () { playPlex(item, srv); } }
        : { class: "thumb", href: url, target: "_blank", rel: "noopener", "aria-label": "Open " + heading + " in Plex" },
        poster(src, heading),
        h("span", { class: "play" }),
        wideOnDeck ? h("span", { class: "tag dark", text: "Plex" }) : null,
        item.kind === "show" && item.unwatched ? h("span", { class: "tag", text: String(item.unwatched) }) : null,
        pct > 0 ? h("span", { class: "bar" }, h("span", { style: "width:" + pct.toFixed(1) + "%" })) : null),
      h("p", { class: "title" }, h("a", { href: url, target: "_blank", rel: "noopener", title: heading, text: heading })),
      h("p", { class: "meta" }, done && item.kind !== "show" ? h("span", { class: "badge-ok", text: "✓ " }) : null, sub.filter(Boolean).join(" · ")));
  }

  function renderPlex() {
    var wrap = h("div", { id: "plex" });
    var plex = state.plex;
    if (!plex || !Array.isArray(plex.libraries)) {
      return wrap; // Plex is off (the API sends no snapshot): nothing to show
    }
    plex.libraries.forEach(function (lib) {
      var items = Array.isArray(lib.items) ? lib.items : [];
      var isOpen = function (i) { return i.kind === "show" ? i.unwatched > 0 : !i.watched; };
      var open = items.filter(isOpen);
      var mode = filters[lib.key] || "unwatched";
      var shown = mode === "all" ? items : open;
      var cut = !expanded[lib.key] && shown.length > PAGE;
      var tools = h("div", { class: "tools" },
        h("span", { class: "meta", text: open.length + " of " + items.length + " unwatched" }),
        filterButton(lib.key, "unwatched", "Unwatched", mode),
        filterButton(lib.key, "all", "All", mode));
      var sec = section("lib-" + lib.key, libLabel(lib), null, tools);
      if (lib.staleSince) {
        sec.appendChild(h("p", { class: "note", text: (lib.serverName || "This server") + " is offline. This is its list from " + ago(lib.staleSince) + "." }));
      }
      if (!shown.length) {
        sec.appendChild(h("p", { class: "empty", text: items.length ? "You've watched everything here." : "This library is empty." }));
      } else {
        var grid = h("div", { class: "grid " + (lib.wide ? "wide" : "poster") });
        (cut ? shown.slice(0, PAGE) : shown).forEach(function (item) { grid.appendChild(plexCard(item, false, lib.server)); });
        sec.appendChild(grid);
        if (cut) {
          sec.appendChild(h("p", { class: "more" }, h("button", {
            type: "button", class: "btn", text: "Show all " + shown.length,
            onclick: function () { expanded[lib.key] = true; render(); },
          })));
        }
      }
      wrap.appendChild(sec);
    });
    wrap.appendChild(h("p", { class: "meta", style: "margin-top:24px" },
      "Plex synced " + ago(plex.syncedAt) + ". " + playNote()));
    return wrap;
  }

  // Which servers play here, in words, for the note under the Plex shelves.
  function playNote() {
    var names = (state.plex.servers || []).filter(function (s) { return playsHere(s.machineId); }).map(function (s) { return s.name; });
    var rest = "outside your home network that needs Plex remote access.";
    if (!names.length) return "Plex items open in Plex; " + rest;
    return names.join(" and ") + " plays here, streamed from " + (names.length > 1 ? "those servers" : "that server") +
      " when it's online. The rest of Plex opens in Plex; " + rest;
  }

  // A Plex library that shares a name with the queue (a "YouTube" folder) says it's the Plex one,
  // and a friend's shared library says whose server it's on.
  function libLabel(lib) {
    if (lib.owned === false) return lib.title + " on " + (lib.serverName || "a shared server");
    return /youtube/i.test(lib.title) ? lib.title + " on Plex" : lib.title;
  }

  // A poster that fails to load falls back to the title on a plain tile.
  function poster(src, label) {
    var ph = h("span", { class: "ph", text: label });
    if (!src) return ph;
    var img = h("img", { src: src, alt: "", loading: "lazy" });
    img.addEventListener("error", function () { img.replaceWith(ph); });
    return img;
  }

  function filterButton(key, value, label, mode) {
    return h("button", {
      type: "button", class: "btn small", text: label, "aria-pressed": String(mode === value),
      onclick: function () { filters[key] = value; saveFilters(); render(); },
    });
  }

  function loadFilters() {
    try { return JSON.parse(localStorage.getItem("dvr.filters") || "{}") || {}; } catch (e) { return {}; }
  }
  function saveFilters() {
    try { localStorage.setItem("dvr.filters", JSON.stringify(filters)); } catch (e) { /* not remembered */ }
  }

  // ---------- queue actions ----------
  function replaceItem(item) {
    state.queue.items = state.queue.items.map(function (i) { return i.id === item.id ? item : i; });
  }

  function setWatched(item, value) {
    return api("queue/" + item.id, { method: "PATCH", body: { watched: value } }).then(function (data) {
      // The whole queue comes back: watching a show's episode queues its next one.
      if (data.queue) state.queue = data.queue; else replaceItem(data.item);
      if (playing && playing.id === item.id) playing = data.item;
      render();
      updatePlayerBar();
    }).catch(function () { flash("Couldn't save that. Try again.", true); });
  }

  function remove(item) {
    return api("queue/" + item.id, { method: "DELETE" }).then(function (data) {
      if (data.queue) state.queue = data.queue;
      else state.queue.items = state.queue.items.filter(function (i) { return i.id !== item.id; });
      if (playing && playing.id === item.id) closePlayer(false);
      render();
    }).catch(function () { flash("Couldn't remove that. Try again.", true); });
  }

  var flashTimer = null;
  function flash(msg, isErr) {
    var el = $("addMsg");
    el.textContent = msg;
    el.classList.toggle("err", !!isErr);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { el.textContent = ""; }, 6000);
  }

  // Adds one or more links (pasted text may hold several), one at a time so the queue order
  // matches the paste order, newest on top.
  function addLinks(text) {
    var links = String(text || "").split(/\s+/).filter(Boolean);
    if (!links.length) return Promise.resolve();
    var added = 0, again = 0, failed = [];
    return links.reduce(function (p, link) {
      return p.then(function () {
        return api("queue", { method: "POST", body: { url: link } }).then(function (data) {
          if (data.existed) again++; else added++;
          state.queue = data.queue;
        }).catch(function (err) { failed.push(err); });
      });
    }, Promise.resolve()).then(function () {
      render();
      if (failed.length) {
        var e = failed[0];
        var why = e.message === "not-a-video" ? "That isn't a YouTube video link (playlists and channels aren't supported)."
          : e.message === "unavailable" ? "YouTube says that video doesn't exist or is private."
          : e.status === 401 ? "Your sign-in has expired. Reload the page."
          : "Couldn't add that. Try again.";
        flash((added + again ? (added + again) + " added. " : "") + why, true);
      } else if (added || again) {
        flash(added && !again ? (added === 1 ? "Added to your queue." : added + " videos added.")
          : !added ? "Already in your queue, moved to the top." : added + " added, " + again + " moved to the top.");
      }
    });
  }

  $("addForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var input = $("addUrl");
    var text = input.value;
    if (!text.trim()) { input.focus(); return; }
    input.value = "";
    addLinks(text);
  });

  // Paste a YouTube link anywhere on the page (outside a text box) to queue it.
  document.addEventListener("paste", function (ev) {
    var t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    var text = ev.clipboardData && ev.clipboardData.getData("text");
    if (text && /youtu\.?be/i.test(text)) {
      ev.preventDefault();
      addLinks(text);
    }
  });

  // ---------- player ----------
  function loadYT() {
    if (ytReady) return ytReady;
    ytReady = new Promise(function (resolve, reject) {
      if (window.YT && window.YT.Player) return resolve(window.YT);
      window.onYouTubeIframeAPIReady = function () { resolve(window.YT); };
      var s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = function () { ytReady = null; reject(new Error("yt-api")); };
      document.head.appendChild(s);
    });
    return ytReady;
  }

  function play(item) {
    cancelCountdown();
    stopPlex();
    if (playing && playing.id !== item.id) savePosition(false);
    playing = item;
    showScreen("yt");
    captionsOffUntil = null;
    var start = item.position > 5 && (!item.duration || item.position < item.duration - 15) ? Math.floor(item.position) : 0;
    $("player").hidden = false;
    updatePlayerBar();
    $("player").scrollIntoView({ behavior: "smooth", block: "start" });
    loadYT().then(function (YT) {
      if (player) {
        player.loadVideoById({ videoId: item.id, startSeconds: start });
        return;
      }
      player = new YT.Player("ytPlayer", {
        videoId: item.id,
        host: "https://www.youtube-nocookie.com",
        playerVars: { autoplay: 1, start: start, rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onStateChange: onState,
          onApiChange: captionsOff,
          onError: function () { flash("YouTube won't play this one here. Use Open on YouTube.", true); },
        },
      });
    }).catch(function () {
      flash("Couldn't load YouTube's player. Opening the video on YouTube instead.", true);
      window.open(watchUrl(item), "_blank", "noopener");
    });
  }

  // Videos start with captions off. The player has no setting for that, so the track is cleared
  // as it loads. After the first few seconds it's left alone, so the CC button still works.
  function captionsOff() {
    if (!captionsOffUntil) {
      if (player.getPlayerState() !== window.YT.PlayerState.PLAYING) return clearCaptions();
      captionsOffUntil = Date.now() + CAPTIONS_SETTLE_MS;
    }
    if (Date.now() < captionsOffUntil) clearCaptions();
  }

  function clearCaptions() {
    var track = player.getOption && player.getOption("captions", "track");
    if (track && track.languageCode) player.setOption("captions", "track", {});
  }

  function onState(ev) {
    var YT = window.YT;
    clearInterval(saveTimer);
    if (ev.data === YT.PlayerState.PLAYING) {
      captionsOff();
      saveTimer = setInterval(function () { savePosition(false); }, SAVE_EVERY_MS);
      // Fill in a placeholder title once the player knows the real one.
      var data = player.getVideoData && player.getVideoData();
      if (playing && data && data.title && playing.title === "YouTube video") {
        playing.title = data.title;
        if (data.author) playing.channel = data.author;
        updatePlayerBar();
      }
    } else if (ev.data === YT.PlayerState.PAUSED) {
      savePosition(false);
      onPause();
    } else if (ev.data === YT.PlayerState.ENDED) {
      var ended = playing;
      // Marking a show's episode watched queues its next one, so autoplay waits for that.
      var marked = ended && !ended.watched ? setWatched(ended, true) : Promise.resolve();
      $("playerNext").hidden = !nextUp();
      marked.then(function () { if (playing && ended && playing.id === ended.id) startCountdown(); });
    }
  }

  // ---------- autoplay ----------
  // When a show's episode ends, its next episode plays after a short countdown you can cancel.
  // Only shows autoplay: the rest of the queue waits for "Play next".
  function nextEpisode() {
    if (!playing || !playing.show) return null;
    return unwatched().filter(function (i) { return i.show === playing.show && i.embeddable && i.id !== playing.id; })[0] || null;
  }

  function startCountdown() {
    cancelCountdown();
    var next = autoplay ? nextEpisode() : null;
    if (!next) return;
    var show = showByKey(next.show);
    var ep = show ? (show.episodes || []).filter(function (e) { return e.id === next.id; })[0] : null;
    runCountdown(ep ? epName(ep) : next.title, function () { play(next); });
  }

  // Counts down, then calls go. Plex episodes use it too.
  function runCountdown(label, go) {
    cancelCountdown();
    countdown = { label: label, go: go, left: AUTOPLAY_SECS, timer: null };
    countdown.timer = setInterval(function () {
      countdown.left -= 1;
      if (countdown.left <= 0) { var fn = countdown.go; cancelCountdown(); fn(); }
      else updateCountdown();
    }, 1000);
    updateCountdown();
  }

  function updateCountdown() {
    $("playerUpNext").hidden = !countdown;
    if (!countdown) return;
    $("playerUpNextSecs").textContent = countdown.left + "s";
    $("playerUpNextText").textContent = countdown.label;
  }

  function cancelCountdown() {
    if (countdown) clearInterval(countdown.timer);
    countdown = null;
    updateCountdown();
  }

  function loadAutoplay() {
    try { return localStorage.getItem("dvr-autoplay") !== "off"; } catch (e) { return true; }
  }

  function setAutoplay(on) {
    autoplay = on;
    try { localStorage.setItem("dvr-autoplay", on ? "on" : "off"); } catch (e) { /* not saved */ }
    $("playerAuto").setAttribute("aria-pressed", String(on));
    $("playerAuto").textContent = "Autoplay " + (on ? "on" : "off");
    if (!on) cancelCountdown();
    else if (plexNow && plexNow.ended) plexCountdown();
    else if (playing && playing.watched && player && player.getPlayerState && player.getPlayerState() === window.YT.PlayerState.ENDED) startCountdown();
  }

  // ---------- Plex player ----------
  // A shared server's movies and shows play here. The DVR hands over that server's addresses and
  // this account's token for it; the page streams from the server through Plex's own transcoder
  // (HLS: hls.js, or the browser's own HLS in Safari) and reports how far you got, so Plex's
  // resume point, On Deck and watched marks stay right on that server.
  var PLEX_REPORT_MS = 10000;
  var plexServers = {}; // machine id -> Promise of { srv }: the address that answered, cached for the visit
  var plexNow = null; // { srv, meta, card, leaves, session, hls, timer, ended, offset }
  var hlsReady = null;
  var video = $("plexVideo");

  function playsHere(machineId) { return !!machineId && state.plexPlay.indexOf(machineId) >= 0; }

  function plexClientId() {
    try {
      var id = localStorage.getItem("dvr-plex-client");
      if (!id) { id = "dvr-" + randomId(); localStorage.setItem("dvr-plex-client", id); }
      return id;
    } catch (e) { return "dvr-web"; }
  }
  function randomId() {
    var a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  }
  function browserName() {
    var ua = navigator.userAgent;
    if (/Edg\//.test(ua)) return "Microsoft Edge";
    if (/Firefox\//.test(ua)) return "Firefox";
    if (/Safari\//.test(ua) && !/Chrom(e|ium)\//.test(ua)) return "Safari";
    return "Chrome";
  }
  function loadQuality() {
    var q;
    try { q = localStorage.getItem("dvr-plex-quality"); } catch (e) { q = null; }
    return /^(20000|8000|4000|2000)$/.test(q || "") ? q : "8000";
  }

  // Query string Plex wants on every call: who's asking, and the token.
  function plexParams(srv, extra) {
    var p = new URLSearchParams(extra || {});
    p.set("X-Plex-Product", "DVR");
    p.set("X-Plex-Version", "1.0");
    p.set("X-Plex-Client-Identifier", plexClientId());
    p.set("X-Plex-Platform", browserName());
    p.set("X-Plex-Device-Name", "DVR");
    p.set("X-Plex-Token", srv.token);
    return p.toString();
  }

  function plexGet(srv, path, extra) {
    return fetch(srv.base + path + "?" + plexParams(srv, extra), { headers: { Accept: "application/json" } }).then(function (res) {
      if (!res.ok) throw new Error("plex-" + res.status);
      return res.json();
    }).then(function (data) { return data.MediaContainer || {}; });
  }

  // Ask the DVR for the server's details, then find an address that answers from here.
  function plexConnect(machineId) {
    if (plexServers[machineId]) return plexServers[machineId];
    var p = api("play/" + encodeURIComponent(machineId)).then(function (info) {
      var uris = info.uris || [];
      var tryAt = function (i) {
        if (i >= uris.length) throw new Error("unreachable");
        var srv = { machineId: machineId, name: info.name || "the Plex server", token: info.token, base: uris[i] };
        var ctl = new AbortController();
        var t = setTimeout(function () { ctl.abort(); }, 6000);
        return fetch(srv.base + "/identity?" + plexParams(srv), { headers: { Accept: "application/json" }, signal: ctl.signal })
          .then(function (res) { clearTimeout(t); if (!res.ok) throw new Error("plex-" + res.status); return srv; })
          .catch(function () { clearTimeout(t); return tryAt(i + 1); });
      };
      return tryAt(0);
    });
    plexServers[machineId] = p;
    p.catch(function () { delete plexServers[machineId]; });
    return p;
  }

  function serverName(machineId) {
    var s = ((state.plex && state.plex.servers) || []).filter(function (x) { return x.machineId === machineId; })[0];
    return s ? s.name : "That Plex server";
  }

  // A movie or episode card plays it; a show card plays the episode that's up: the one you're
  // partway through, else the first one you haven't watched, else the first.
  function playPlex(card, machineId) {
    flash("Connecting to " + serverName(machineId) + "…");
    plexConnect(machineId).then(function (srv) {
      if (card.kind === "show") {
        return plexGet(srv, "/library/metadata/" + encodeURIComponent(card.key) + "/allLeaves").then(function (mc) {
          var leaves = mc.Metadata || [];
          var up = leaves.filter(function (m) { return m.viewOffset && !m.viewCount; })[0] ||
            leaves.filter(function (m) { return !m.viewCount; })[0] || leaves[0];
          if (!up) throw new Error("empty");
          startPlex(srv, up, card, leaves);
        });
      }
      return plexGet(srv, "/library/metadata/" + encodeURIComponent(card.key)).then(function (mc) {
        var meta = (mc.Metadata || [])[0];
        if (!meta) throw new Error("missing");
        // An episode from On Deck brings its show's episodes along, for "Play next".
        if (meta.type === "episode" && meta.grandparentRatingKey) {
          return plexGet(srv, "/library/metadata/" + encodeURIComponent(meta.grandparentRatingKey) + "/allLeaves")
            .then(function (s) { return s.Metadata || []; }, function () { return []; })
            .then(function (leaves) { startPlex(srv, meta, card, leaves); });
        }
        startPlex(srv, meta, card, null);
      });
    }).then(function () { flash(""); }).catch(function (err) {
      var who = serverName(machineId);
      flash(err && err.message === "unreachable"
        ? who + " isn't reachable right now. It may be off, or its remote access may be down."
        : err && err.status ? "Couldn't get the server's details. Reload and try again."
        : "Couldn't start that on " + who + ".", true);
    });
  }

  function loadHls() {
    if (hlsReady) return hlsReady;
    hlsReady = new Promise(function (resolve, reject) {
      if (window.Hls) return resolve(window.Hls);
      var s = document.createElement("script");
      s.src = "vendor/hls.light.min.js?v=1.7.5";
      s.onload = function () { resolve(window.Hls); };
      s.onerror = function () { hlsReady = null; reject(new Error("hls")); };
      document.head.appendChild(s);
    });
    return hlsReady;
  }

  // Starts meta (a Plex movie or episode) at its resume point, or at `at` seconds.
  function startPlex(srv, meta, card, leaves, at) {
    cancelCountdown();
    if (playing) { savePosition(false); if (player && player.stopVideo) player.stopVideo(); clearInterval(saveTimer); playing = null; }
    var stopped = stopPlex();
    var dur = (meta.duration || 0) / 1000;
    // Resume where Plex says you stopped, unless that's the very start or the closing minute
    // (credits). A quality change passes `at` and carries on from there.
    var offset = 0;
    if (at != null) offset = dur ? Math.min(at, Math.max(0, dur - 2)) : at;
    else if (!meta.viewCount && meta.viewOffset > 5000) offset = meta.viewOffset / 1000;
    if (at == null && dur && offset > dur - Math.min(60, dur / 10)) offset = 0;
    var session = randomId();
    plexNow = { srv: srv, meta: meta, card: card, leaves: leaves, session: session, hls: null, timer: null, ended: false, offset: offset };
    var src = srv.base + "/video/:/transcode/universal/start.m3u8?" + plexParams(srv, {
      path: "/library/metadata/" + meta.ratingKey, mediaIndex: "0", partIndex: "0", protocol: "hls",
      fastSeek: "1", directPlay: "0", directStream: "1", directStreamAudio: "1",
      videoQuality: "100", maxVideoBitrate: $("playerQuality").value, videoResolution: "1920x1080",
      // Always from the top: the player seeks to the resume point, and Plex's transcoder starts again
      // there (its own `offset` start fails on some files).
      subtitleSize: "100", audioBoost: "100", location: "wan", offset: "0",
      session: session, "X-Plex-Session-Identifier": session,
    });
    // Sound that carries on like a music app's (Safari 16.4 and later).
    if (navigator.audioSession) navigator.audioSession.type = "playback";
    showScreen("plex");
    $("player").hidden = false;
    updatePlexBar();
    $("player").scrollIntoView({ behavior: "smooth", block: "start" });
    var now = plexNow;
    var native = video.canPlayType("application/vnd.apple.mpegurl");
    Promise.all([native ? null : loadHls(), stopped]).then(function (got) {
      var Hls = got[0];
      if (plexNow !== now) return;
      if (Hls && Hls.isSupported()) {
        now.hls = new Hls({ startPosition: offset });
        now.hls.on(Hls.Events.ERROR, function (ev, data) {
          if (!data.fatal || plexNow !== now) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { now.hls.recoverMediaError(); return; }
          flash(srv.name + " stopped sending video. Try a lower quality, or Open in Plex.", true);
        });
        now.hls.loadSource(src);
        now.hls.attachMedia(video);
      } else if (native) {
        video.src = src;
        video.addEventListener("loadedmetadata", function seek() {
          video.removeEventListener("loadedmetadata", seek);
          if (offset && video.currentTime < 1) video.currentTime = offset;
        });
      } else {
        throw new Error("no-hls");
      }
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay blocked: the controls are there */ });
      now.timer = setInterval(function () { if (!video.paused) plexReport("playing"); }, PLEX_REPORT_MS);
    }).catch(function () {
      flash("This browser can't play the Plex stream here. Use Open in Plex.", true);
    });
  }

  function plexTime() { return plexNow ? Math.max(0, video.currentTime || 0) : 0; }

  // Tells the server where you are: Plex keeps the resume point, and marks it watched near the end.
  function plexReport(st, keepalive) {
    var n = plexNow;
    if (!n || !n.meta) return;
    st = st || (video.paused ? "paused" : "playing");
    var durMs = n.meta.duration || Math.round((video.duration || 0) * 1000);
    var t = Math.round((n.ended ? (durMs / 1000) : plexTime()) * 1000);
    var url = n.srv.base + "/:/timeline?" + plexParams(n.srv, {
      ratingKey: n.meta.ratingKey, key: "/library/metadata/" + n.meta.ratingKey, state: st,
      time: String(t), duration: String(durMs), hasMDE: "1", identifier: "com.plexapp.plugins.library",
      "X-Plex-Session-Identifier": n.session,
    });
    return fetch(url, { keepalive: !!keepalive, headers: { Accept: "application/json" } }).catch(function () { /* the next report tries again */ });
  }

  // Stops the stream and lets the server end its transcode. Resolves once the server has heard
  // (or after two seconds): a new stream of the same item must wait for that, or the late "stopped"
  // ends the new one too.
  function stopPlex() {
    var n = plexNow;
    if (!n) return Promise.resolve();
    var told = plexReport("stopped");
    clearInterval(n.timer);
    if (n.hls) n.hls.destroy();
    video.pause();
    video.removeAttribute("src");
    video.load();
    var ended = fetch(n.srv.base + "/video/:/transcode/universal/stop?" + plexParams(n.srv, { session: n.session })).catch(function () { /* it times out on its own */ });
    plexNow = null;
    if (navigator.mediaSession) navigator.mediaSession.metadata = null;
    return Promise.race([Promise.all([told, ended]), new Promise(function (r) { setTimeout(r, 2000); })]);
  }

  function showScreen(which) {
    video.hidden = which !== "plex";
    $("ytPlayer").hidden = which !== "yt";
  }

  function plexWatched() { return !!(plexNow && plexNow.meta.viewCount); }

  function plexNextEpisode() {
    var n = plexNow;
    if (!n || !n.leaves || n.meta.type !== "episode") return null;
    var i = n.leaves.map(function (m) { return String(m.ratingKey); }).indexOf(String(n.meta.ratingKey));
    return i >= 0 ? n.leaves[i + 1] || null : null;
  }

  function plexEpName(m) {
    var se = (m.parentIndex != null ? "S" + m.parentIndex : "") + (m.index != null ? "E" + m.index : "");
    return se + (m.title ? (se ? " · " : "") + m.title : "");
  }

  function updatePlexBar() {
    var n = plexNow;
    if (!n) return;
    var m = n.meta;
    var isEp = m.type === "episode";
    $("playerTitle").textContent = isEp ? m.grandparentTitle || m.title : m.title;
    $("playerMeta").textContent = [isEp ? plexEpName(m) : m.year ? String(m.year) : "", n.srv.name, plexWatched() ? "watched" : ""].filter(Boolean).join(" · ");
    $("playerOpen").textContent = "Open in Plex";
    $("playerOpen").href = plexUrl(m.ratingKey, n.srv.machineId);
    $("playerWatched").textContent = plexWatched() ? "Watched ✓" : "Mark watched";
    $("playerNext").hidden = !plexNextEpisode();
    $("playerNext").textContent = "Next episode";
    $("playerQualityWrap").hidden = false;
    // Names what's playing on the lock screen and in the notification shade.
    if (navigator.mediaSession && window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: $("playerTitle").textContent, artist: $("playerMeta").textContent });
    }
  }

  // Keeps the shelves in step until the next sync brings Plex's own count.
  function plexMarkCard(n, nowWatched) {
    var c = n.card;
    if (!c) return;
    if (c.kind === "show") c.unwatched = Math.max(0, Math.min(c.episodes || 0, (c.unwatched || 0) + (nowWatched ? -1 : 1)));
    else if (String(c.key) === String(n.meta.ratingKey)) { c.watched = nowWatched; if (nowWatched) c.offset = 0; }
  }

  function plexToggleWatched() {
    var n = plexNow;
    if (!n) return;
    var to = !plexWatched();
    if (to && !video.paused) video.pause();
    var url = n.srv.base + (to ? "/:/scrobble?" : "/:/unscrobble?") + plexParams(n.srv, { key: String(n.meta.ratingKey), identifier: "com.plexapp.plugins.library" });
    fetch(url).then(function (res) { if (!res.ok) throw new Error("plex-" + res.status); })
      .then(function () {
        n.meta.viewCount = to ? 1 : 0;
        plexMarkCard(n, to);
        render();
        updatePlexBar();
      }).catch(function () { flash("Couldn't reach " + n.srv.name + " to save that.", true); });
  }

  function plexCountdown() {
    var next = autoplay ? plexNextEpisode() : null;
    if (!next || !plexNow) return;
    var n = plexNow;
    runCountdown(plexEpName(next), function () { startPlex(n.srv, next, n.card, n.leaves); });
  }

  video.addEventListener("pause", function () { if (plexNow && !plexNow.ended) plexReport("paused"); });
  video.addEventListener("playing", function () { if (plexNow) { plexNow.ended = false; plexReport("playing"); } });
  video.addEventListener("ended", function () {
    var n = plexNow;
    if (!n) return;
    n.ended = true;
    plexReport("stopped");
    if (!n.meta.viewCount) { n.meta.viewCount = 1; plexMarkCard(n, true); render(); }
    updatePlexBar();
    plexCountdown();
  });

  // Phones pause a video when you switch tabs or apps. Start it again, once, so it carries on in
  // the background; a pause after that is yours (lock screen, headphones), and so is one in
  // picture-in-picture.
  var HANDOFF_MS = 1500; // how close to leaving the page a pause has to be to count as the phone's
  var leftAt = 0;
  var pausedAt = 0;

  function inPip() { return document.pictureInPictureElement === video || video.webkitPresentationMode === "picture-in-picture"; }

  // YouTube's player lives in its own frame, so all the page can do is ask it to play.
  function isPaused() {
    if (plexNow) return video.paused;
    return !!(playing && player && player.getPlayerState && player.getPlayerState() === window.YT.PlayerState.PAUSED);
  }

  function carryOn() {
    if (plexNow) {
      if (video.ended || inPip()) return;
      leftAt = 0;
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* this browser won't: the lock screen's play button still can */ });
    } else if (playing && player && player.playVideo) {
      leftAt = 0;
      player.playVideo();
    }
  }

  function onPause() {
    pausedAt = Date.now();
    if (document.visibilityState === "hidden" && leftAt && pausedAt - leftAt < HANDOFF_MS) carryOn();
  }

  video.addEventListener("pause", function () { if (plexNow) onPause(); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "hidden") { leftAt = 0; return; }
    leftAt = Date.now();
    // Some phones pause just before the page hears it's hidden.
    if (isPaused() && leftAt - pausedAt < 250) carryOn();
    else if (isPaused()) leftAt = 0;
  });

  // After a show's episode, its next one; otherwise the top of the queue.
  function nextUp() {
    var list = unwatched().filter(function (i) { return i.embeddable && (!playing || i.id !== playing.id); });
    var same = playing && playing.show ? list.filter(function (i) { return i.show === playing.show; }) : [];
    return same[0] || list[0] || null;
  }

  function savePosition(keepalive) {
    if (!player || !playing || !player.getCurrentTime) return;
    var pos = player.getCurrentTime() || 0;
    var dur = player.getDuration ? player.getDuration() || 0 : 0;
    if (playing.watched || Math.abs(pos - (playing.position || 0)) < 3) return;
    var item = playing;
    item.position = Math.round(pos);
    if (dur) item.duration = Math.round(dur);
    api("queue/" + item.id, { method: "PATCH", body: { position: pos, duration: dur }, keepalive: keepalive })
      .catch(function () { /* the next save tries again */ });
  }

  function updatePlayerBar() {
    if (plexNow) return updatePlexBar();
    if (!playing) return;
    $("playerQualityWrap").hidden = true;
    $("playerTitle").textContent = playing.title;
    $("playerMeta").textContent = (playing.channel || "YouTube") + (playing.watched ? " · watched" : "");
    $("playerOpen").textContent = "Open on YouTube";
    $("playerOpen").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(playing.id);
    $("playerWatched").textContent = playing.watched ? "Watched ✓" : "Mark watched";
    $("playerNext").hidden = !playing.watched || !nextUp();
    $("playerNext").textContent = "Play next";
  }

  function closePlayer(save) {
    cancelCountdown();
    stopPlex();
    if (save !== false) savePosition(false);
    clearInterval(saveTimer);
    if (player && player.stopVideo) player.stopVideo();
    $("player").hidden = true;
    playing = null;
    render();
  }

  $("playerWatched").addEventListener("click", function () {
    if (plexNow) return plexToggleWatched();
    if (!playing) return;
    if (player && player.pauseVideo && !playing.watched) player.pauseVideo();
    setWatched(playing, !playing.watched);
  });
  $("playerNext").addEventListener("click", function () {
    if (plexNow) { var e = plexNextEpisode(); if (e) startPlex(plexNow.srv, e, plexNow.card, plexNow.leaves); return; }
    var n = nextUp(); if (n) play(n);
  });
  $("playerQuality").value = loadQuality();
  $("playerQuality").addEventListener("change", function () {
    try { localStorage.setItem("dvr-plex-quality", this.value); } catch (e) { /* not saved */ }
    if (plexNow) startPlex(plexNow.srv, plexNow.meta, plexNow.card, plexNow.leaves, plexTime());
  });
  $("playerClose").addEventListener("click", function () { closePlayer(true); });
  $("playerCancel").addEventListener("click", cancelCountdown);
  $("playerUpNextPlay").addEventListener("click", function () { if (countdown) { var fn = countdown.go; cancelCountdown(); fn(); } });
  $("playerAuto").addEventListener("click", function () { setAutoplay(!autoplay); });
  setAutoplay(autoplay);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { savePosition(true); plexReport(null, true); } });
  window.addEventListener("pagehide", function () { savePosition(true); if (plexNow) plexReport("stopped", true); });

  // Pick up changes from other devices when you come back to the tab (if nothing is playing).
  var lastLoad = Date.now();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !playing && !plexNow && Date.now() - lastLoad > 60000) {
      lastLoad = Date.now();
      load();
    }
  });

  // An open page also looks for new videos (a show going live) without a reload. It redraws only
  // when there is one (or a release date came in), and leaves things alone while something is playing.
  // The server checks a few channels per request, so while it says there are `more` this asks again.
  function lookForNew(rounds) {
    if (document.visibilityState !== "visible" || playing || plexNow) return;
    var before = state.queue;
    api("state").then(function (data) {
      if (playing || plexNow || !data.queue) return;
      // A queue changed here meanwhile (Watched pressed) is newer than this answer.
      if (state.queue === before && !data.queue.items.every(function (i) {
        var have = queueItem(i.id);
        return have && have.published === i.published;
      })) {
        state.queue = data.queue;
        render();
      }
      if (data.more && rounds > 1) lookForNew(rounds - 1);
    }).catch(function () { /* the next check tries again */ });
  }
  setInterval(function () { lookForNew(MAX_ROUNDS); }, 2 * 60 * 1000);

  load();
})();
