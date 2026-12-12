// DVR: one place to keep up with what to watch. YouTube videos you paste play here in YouTube's
// own player (with your place saved); shows on YouTube you follow put their next episode in the
// queue; Plex movies and shows come from a snapshot the server syncs, and open in Plex. Nothing is recorded. Talks to /dvr/api/* (functions/dvr/api/[[path]].ts).
(function () {
  "use strict";

  var API = "/dvr/api/";
  var SAVE_EVERY_MS = 15000;
  var state = { queue: { items: [], shows: [] }, plex: null, playlist: null, shows: [] };
  var filters = loadFilters(); // per Plex library: "unwatched" | "all"
  var expanded = {}; // Plex libraries and show playlists showing everything, not just the first page
  var PAGE = 60;
  var player = null; // YT.Player
  var playing = null; // the queue item now in the player
  var saveTimer = null;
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

  function load() {
    return api("state").then(function (data) {
      state.queue = data.queue || { items: [] };
      state.plex = data.plex || null;
      state.playlist = data.playlist || null;
      state.shows = Array.isArray(data.shows) ? data.shows : [];
      statusEl.textContent = "";
      render();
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
  function unwatched() { return state.queue.items.filter(function (i) { return !i.watched; }); }
  function watched() {
    return state.queue.items.filter(function (i) { return i.watched; })
      .sort(function (a, b) { return (b.watchedAt || "").localeCompare(a.watchedAt || ""); });
  }
  function inProgress(i) { return !i.watched && i.position > 5; }

  function render() {
    content.replaceChildren(renderContinue(), renderShows(), renderYouTube(), renderPlex());
    renderNav();
  }

  function renderNav() {
    var nav = $("nav");
    var links = [h("a", { href: "#continue", text: "Continue" })];
    state.shows.forEach(function (show) {
      var followed = follows().some(function (f) { return f.key === show.key; });
      links.push(h("a", { href: followed ? "#show-" + show.key : "#shows-new", text: show.title }));
    });
    links.push(h("a", { href: "#youtube", text: "Queue" }));
    var libs = state.plex && Array.isArray(state.plex.libraries) ? state.plex.libraries : [];
    if (!libs.length) links.push(h("a", { href: "#plex", text: "Plex" }));
    libs.forEach(function (lib) { links.push(h("a", { href: "#lib-" + lib.key, text: libLabel(lib) })); });
    nav.replaceChildren.apply(nav, links);
  }

  function section(id, title, count, tools) {
    var head = h("div", { class: "head" },
      h("h2", null, title, count === null ? null : h("span", { class: "count", text: String(count) })),
      tools || null);
    return h("section", { class: "block", id: id }, head);
  }

  // Continue watching: YouTube videos you started, and Plex's On Deck.
  function renderContinue() {
    var yt = unwatched().filter(inProgress);
    var deck = state.plex && Array.isArray(state.plex.onDeck) ? state.plex.onDeck : [];
    var sec = section("continue", "Continue watching", yt.length + deck.length || null);
    if (!yt.length && !deck.length) {
      sec.appendChild(h("p", { class: "empty", text: "Nothing in progress. Start something below." }));
      return sec;
    }
    var grid = h("div", { class: "grid wide" });
    yt.forEach(function (item) { grid.appendChild(ytCard(item)); });
    deck.forEach(function (item) { grid.appendChild(plexCard(item, true)); });
    sec.appendChild(grid);
    return sec;
  }

  // ---------- shows ----------
  function follows() { return Array.isArray(state.queue.shows) ? state.queue.shows : []; }
  function queueItem(id) { return state.queue.items.filter(function (i) { return i.id === id; })[0] || null; }
  function epName(ep) { return ep.label + (ep.title ? " · " + ep.title : ""); }

  // Each show you follow gets its own section: a card for the episode that's up (play, watched,
  // skip, jump), then the show's own playlist, every episode still to come, in order. Shows you
  // don't follow yet sit together in a "Shows" section with a starting episode to pick.
  var SHOW_PAGE = 12;
  function renderShows() {
    var wrap = h("div", { id: "shows" });
    var unfollowed = [];
    state.shows.forEach(function (show) {
      var f = follows().filter(function (x) { return x.key === show.key; })[0];
      if (f) wrap.appendChild(renderShow(show, f));
      else unfollowed.push(show);
    });
    if (unfollowed.length) {
      var sec = section("shows-new", "Shows", null);
      unfollowed.forEach(function (show) {
        var eps = show.episodes || [];
        var picker = episodePicker(show, 0);
        sec.appendChild(h("div", { class: "show unfollowed" },
          h("span", { class: "thumb" }, h("img", { src: ytThumb((eps[0] || {}).id), alt: "", loading: "lazy" })),
          h("div", { class: "show-info" },
            showTitle(show),
            h("p", { class: "meta", text: eps.length + " episodes on YouTube. Pick where to start." }),
            h("div", { class: "actions" }, picker,
              h("button", { type: "button", class: "btn small primary", text: "Follow", onclick: function () { follow(show.key, picker.value); } })))));
      });
      wrap.appendChild(sec);
    }
    return wrap;
  }

  function renderShow(show, f) {
    var eps = show.episodes || [];
    var idx = eps.findIndex(function (e) { return e.id === f.current; });
    var ep = idx >= 0 ? eps[idx] : null;
    var item = ep ? queueItem(ep.id) : null;
    var caughtUp = !ep || (item && item.watched && idx === eps.length - 1);
    var upcoming = caughtUp ? [] : eps.slice(idx);
    var sec = section("show-" + show.key, show.title, upcoming.length ? upcoming.length + " to go" : null,
      h("div", { class: "tools" },
        h("button", { type: "button", class: "btn small danger", text: "Stop following", onclick: function () {
          if (window.confirm("Stop following " + show.title + "? Your place will be forgotten.")) unfollow(show.key);
        } })));

    var picker = episodePicker(show, Math.max(0, idx));
    var actions = h("div", { class: "actions" });
    if (item && !item.watched) {
      actions.appendChild(h("button", { type: "button", class: "btn small primary", text: inProgress(item) ? "Resume" : "Play", onclick: function () { play(item); } }));
      actions.appendChild(h("button", { type: "button", class: "btn small", text: "Watched", onclick: function () { setWatched(item, true); } }));
      actions.appendChild(h("button", { type: "button", class: "btn small", text: "Skip", onclick: function () { remove(item); } }));
    }
    actions.appendChild(picker);
    actions.appendChild(h("button", { type: "button", class: "btn small", text: "Jump", onclick: function () { if (picker.value !== f.current || caughtUp) follow(show.key, picker.value); } }));
    var info = h("div", { class: "show-info" },
      showTitle(show),
      h("p", { class: "up", text: caughtUp ? "You're caught up. New episodes land here when they're added." : "Up next: " + epName(ep) }),
      !caughtUp ? h("p", { class: "meta", text: (item && inProgress(item) ? clock(item.position) + " in · " : "") + (ep.duration ? length(ep.duration) : "") }) : null,
      actions);
    var thumb = item && !item.watched
      ? h("button", { type: "button", class: "thumb", "aria-label": "Play " + show.title + " " + epName(ep), onclick: function () { play(item); } },
        h("img", { src: ytThumb(ep.id), alt: "", loading: "lazy" }),
        h("span", { class: "play" }),
        h("span", { class: "tag", text: ep.label }),
        item.duration ? h("span", { class: "dur", text: clock(item.duration) }) : null,
        item.duration && item.position ? h("span", { class: "bar" }, h("span", { style: "width:" + Math.min(100, (item.position / item.duration) * 100).toFixed(1) + "%" })) : null)
      : h("span", { class: "thumb" }, h("img", { src: ytThumb((ep || eps[0] || {}).id), alt: "", loading: "lazy" }));
    sec.appendChild(h("div", { class: "show" }, thumb, info));

    // The playlist: this episode and everything after it. Playing a later one jumps there.
    if (upcoming.length) {
      var open = expanded["show-" + show.key];
      var list = h("ol", { class: "playlist", "aria-label": show.title + " playlist" });
      (open ? upcoming : upcoming.slice(0, SHOW_PAGE)).forEach(function (e, n) {
        var isUp = n === 0;
        list.appendChild(h("li", { class: isUp ? "up" : null },
          h("button", { type: "button", class: "pl-thumb", "aria-label": "Play " + epName(e), onclick: function () { playEpisode(show, f, e); } },
            h("img", { src: ytThumb(e.id), alt: "", loading: "lazy" })),
          h("span", { class: "pl-label", text: e.label }),
          h("span", { class: "pl-title", text: e.title || "" }),
          h("span", { class: "meta pl-meta", text: isUp ? "Up next" + (item && inProgress(item) ? " · " + clock(item.position) + " in" : "") : (e.duration ? length(e.duration) : "") }),
          h("button", { type: "button", class: "btn small" + (isUp ? " primary" : ""), text: isUp && item && inProgress(item) ? "Resume" : "Play", onclick: function () { playEpisode(show, f, e); } })));
      });
      sec.appendChild(list);
      if (!open && upcoming.length > SHOW_PAGE) {
        sec.appendChild(h("p", { class: "more" }, h("button", {
          type: "button", class: "btn", text: "Show all " + upcoming.length,
          onclick: function () { expanded["show-" + show.key] = true; render(); },
        })));
      }
    }
    return sec;
  }

  function showTitle(show) {
    return h("h3", null, show.channelUrl ? h("a", { href: show.channelUrl, target: "_blank", rel: "noopener", text: show.title }) : show.title);
  }
  function episodePicker(show, selected) {
    var picker = h("select", { "aria-label": "Episode of " + show.title });
    (show.episodes || []).forEach(function (e, n) { picker.appendChild(h("option", { value: e.id, text: epName(e), selected: n === selected })); });
    return picker;
  }
  function ytThumb(id) { return "https://i.ytimg.com/vi/" + encodeURIComponent(id || "") + "/mqdefault.jpg"; }

  // Plays an episode from a show's playlist. The one that's up just plays; a later one becomes the
  // one that's up first (the episodes before it are skipped), then plays.
  function playEpisode(show, f, ep) {
    var item = queueItem(ep.id);
    if (ep.id === f.current && item && !item.watched) { play(item); return; }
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

  // The queue below leaves out show episodes: each show's card above holds its one.
  function renderYouTube() {
    var list = unwatched().filter(function (i) { return !i.show; });
    var sec = section("youtube", "YouTube queue", list.length);
    var pl = state.playlist;
    sec.appendChild(h("p", { class: "meta source" }, pl
      ? "Videos you save to your YouTube playlist “" + pl.title + "” land here too. Checked " + ago(pl.syncedAt) + "."
      : "Paste links here. Videos saved to a private YouTube playlist named “DVR” will land here once its sync is set up."));
    if (!list.length) {
      sec.appendChild(h("p", { class: "empty", text: "Your queue is empty. Paste a YouTube link above, or anywhere on this page." }));
    } else {
      var grid = h("div", { class: "grid wide" });
      list.forEach(function (item) { grid.appendChild(ytCard(item)); });
      sec.appendChild(grid);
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
        " · added " + ago(item.addedAt)),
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
    var url = plexUrl(item.key, server || item.server);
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
      h("a", { class: "thumb", href: url, target: "_blank", rel: "noopener", "aria-label": "Open " + heading + " in Plex" },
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
      var sec = section("plex-empty", "Plex", null);
      sec.appendChild(h("p", { class: "note", text: "Plex hasn't synced yet. The sync job on JARED-SERVER sends your libraries here every 15 minutes." }));
      wrap.appendChild(sec);
      return wrap;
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
      "Plex synced " + ago(plex.syncedAt) + ". Plex items open in Plex; outside your home network that needs Plex remote access."));
    return wrap;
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
    if (playing && playing.id !== item.id) savePosition(false);
    playing = item;
    var start = item.position > 5 && (!item.duration || item.position < item.duration - 15) ? Math.floor(item.position) : 0;
    $("player").hidden = false;
    updatePlayerBar();
    window.scrollTo({ top: 0, behavior: "smooth" });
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
          onError: function () { flash("YouTube won't play this one here. Use Open on YouTube.", true); },
        },
      });
    }).catch(function () {
      flash("Couldn't load YouTube's player. Opening the video on YouTube instead.", true);
      window.open(watchUrl(item), "_blank", "noopener");
    });
  }

  function onState(ev) {
    var YT = window.YT;
    clearInterval(saveTimer);
    if (ev.data === YT.PlayerState.PLAYING) {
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
    } else if (ev.data === YT.PlayerState.ENDED) {
      if (playing && !playing.watched) setWatched(playing, true);
      $("playerNext").hidden = !nextUp();
    }
  }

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
    if (!playing) return;
    $("playerTitle").textContent = playing.title;
    $("playerMeta").textContent = (playing.channel || "YouTube") + (playing.watched ? " · watched" : "");
    $("playerOpen").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(playing.id);
    $("playerWatched").textContent = playing.watched ? "Watched ✓" : "Mark watched";
    $("playerNext").hidden = !playing.watched || !nextUp();
  }

  function closePlayer(save) {
    if (save !== false) savePosition(false);
    clearInterval(saveTimer);
    if (player && player.stopVideo) player.stopVideo();
    $("player").hidden = true;
    playing = null;
    render();
  }

  $("playerWatched").addEventListener("click", function () {
    if (!playing) return;
    if (player && player.pauseVideo && !playing.watched) player.pauseVideo();
    setWatched(playing, !playing.watched);
  });
  $("playerNext").addEventListener("click", function () { var n = nextUp(); if (n) play(n); });
  $("playerClose").addEventListener("click", function () { closePlayer(true); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") savePosition(true); });
  window.addEventListener("pagehide", function () { savePosition(true); });

  // Pick up changes from other devices when you come back to the tab (if nothing is playing).
  var lastLoad = Date.now();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !playing && Date.now() - lastLoad > 60000) {
      lastLoad = Date.now();
      load();
    }
  });

  load();
})();
