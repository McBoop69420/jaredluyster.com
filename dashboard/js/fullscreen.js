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
      if (!button.matches(':hover, :focus-visible')) button.classList.remove('visible');
    }, HIDE_AFTER_MS);
  }

  button.addEventListener('click', toggle);
  document.addEventListener('mousemove', reveal);
  document.addEventListener('touchstart', reveal, { passive: true });
  document.addEventListener('fullscreenchange', render);
  document.addEventListener('webkitfullscreenchange', render);
  document.addEventListener('keydown', function (event) {
    if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey && !event.altKey) toggle();
  });

  render();
})();
