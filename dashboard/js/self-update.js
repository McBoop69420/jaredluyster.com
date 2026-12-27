// Keeps an open board current: every few minutes it fetches its own page and,
// when that names newer scripts or styles than the ones running (their ?v=
// stamps), reloads. So a change must bump a stamp in index.html to be noticed.
(function (root) {
  const CHECK_MS = 3 * 60 * 1000;
  // A version that was reloaded for but didn't arrive isn't tried again for this long.
  const RETRY_MS = 60 * 60 * 1000;
  const TRIED_KEY = 'boardUpdateTried';

  // The stamped files a page's html loads, sorted, as one string. Preloads
  // don't count: they run nothing.
  function versionOf(html) {
    const tags = String(html).match(/<script\b[^>]*>|<link\b[^>]*>/gi) || [];
    const files = tags
      .filter((tag) => /^<script/i.test(tag) || /\brel="stylesheet"/i.test(tag))
      .map((tag) => (tag.match(/\b(?:src|href)="([^"]+\?v=[^"]+)"/i) || [])[1])
      .filter(Boolean);
    return [...new Set(files)].sort().join(' ');
  }

  // Whether to reload. `seen` is the version the check before this one found:
  // two in a row must agree, so a half-finished deploy is left alone.
  // `tried` is the last reload made for an update: { version, at }.
  function shouldReload({ running, served, seen, tried, now, fullscreen }) {
    if (!running || !served || served === running || served !== seen) return false;
    // A browser won't go back to full screen by itself after a reload.
    if (fullscreen) return false;
    return !(tried && tried.version === served && now - tried.at < RETRY_MS);
  }

  function start({ checkMs = CHECK_MS } = {}) {
    const running = versionOf([...document.querySelectorAll('script[src], link[rel="stylesheet"]')]
      .map((el) => el.outerHTML).join('\n'));
    let seen = '';

    async function check() {
      let served = '';
      try {
        const response = await fetch(location.href.split('#')[0], { cache: 'no-store' });
        if (response.ok) served = versionOf(await response.text());
      } catch (error) { /* offline: try again next time */ }

      let tried = null;
      try { tried = JSON.parse(sessionStorage.getItem(TRIED_KEY)); } catch (error) { /* none */ }
      const now = Date.now();
      const fullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
      const reload = shouldReload({ running, served, seen, tried, now, fullscreen });
      seen = served;
      if (!reload) return;
      try {
        sessionStorage.setItem(TRIED_KEY, JSON.stringify({ version: served, at: now }));
      } catch (error) {
        return;   // without a note of the try, a reload could repeat forever
      }
      location.reload();
    }

    return setInterval(check, checkMs);
  }

  const api = { RETRY_MS, versionOf, shouldReload, start };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SelfUpdate = api;
})(typeof self !== 'undefined' ? self : this);
