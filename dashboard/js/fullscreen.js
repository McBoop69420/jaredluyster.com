// Hides the mouse cursor once it has been still for a couple of seconds, until it moves again.
// Runs from page load, since a board reloads itself with the cursor sitting wherever it was left.
(function () {
  var HIDE_AFTER_MS = 2500;
  var root = document.documentElement;
  var timer = null;
  var last = '';

  function wake() {
    root.classList.remove('mouse-idle');
    clearTimeout(timer);
    timer = setTimeout(function () { root.classList.add('mouse-idle'); }, HIDE_AFTER_MS);
  }

  document.addEventListener('mousemove', function (event) {
    // Browsers also send mousemove when the page moves under a still mouse, and the board always is.
    var at = event.screenX + ',' + event.screenY;
    if (at === last) return;
    last = at;
    wake();
    document.dispatchEvent(new Event('mousewake'));
  });
  document.addEventListener('mousedown', wake);
  wake();
})();

// Fullscreen button for the board. Sits in the corner of the window (not the scaled stage), shows
// when the mouse moves and fades after a couple of seconds, so it never covers the screen on a
// wall display. The F key does the same. Nothing is added where the browser has no Fullscreen API.
(function () {
  var root = document.documentElement;
  var request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!request) return;

  var HIDE_AFTER_MS = 2500;
  var EXPAND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  var COLLAPSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

  var button = document.createElement('button');
  button.id = 'fullscreen-button';
  button.type = 'button';
  document.body.appendChild(button);

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function render() {
    var on = isFullscreen();
    button.innerHTML = on ? COLLAPSE : EXPAND;
    button.title = on ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
    button.setAttribute('aria-label', button.title);
  }

  function toggle() {
    if (isFullscreen()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      var result = request.call(root);
      if (result && result.catch) result.catch(function () {});
    }
  }

  var hideTimer = null;
  function reveal() {
    button.classList.add('visible');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (!button.matches(':focus-visible')) button.classList.remove('visible');
    }, HIDE_AFTER_MS);
  }

  button.addEventListener('click', toggle);
  document.addEventListener('mousewake', reveal);
  document.addEventListener('touchstart', reveal, { passive: true });
  document.addEventListener('fullscreenchange', render);
  document.addEventListener('webkitfullscreenchange', render);
  document.addEventListener('keydown', function (event) {
    if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey && !event.altKey) toggle();
  });

  render();
})();
