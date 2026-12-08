// Light / dark mode for the hub. Loaded in <head> so the right colors are set before the page
// paints. Follows the device setting until the visitor picks one with the button, then remembers
// the pick on that device.
(function () {
  "use strict";
  var KEY = "fhcondos.theme";
  var root = document.documentElement;
  var system = window.matchMedia("(prefers-color-scheme: light)");

  function saved() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : null;
    } catch (e) {
      return null; // storage blocked: just follow the device
    }
  }

  function apply(theme) {
    root.setAttribute("data-theme", theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f3ede0" : "#131113");
    var button = document.getElementById("themeToggle");
    if (button) {
      var other = theme === "light" ? "dark" : "light";
      button.textContent = other === "light" ? "☀ Light" : "☾ Dark";
      button.setAttribute("aria-label", "Switch to " + other + " mode");
    }
  }

  function current() {
    return saved() || (system.matches ? "light" : "dark");
  }

  apply(current());

  document.addEventListener("DOMContentLoaded", function () {
    var button = document.getElementById("themeToggle");
    apply(root.getAttribute("data-theme"));
    button.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
      try { localStorage.setItem(KEY, next); } catch (e) { /* not remembered, still switches */ }
      apply(next);
    });
  });

  system.addEventListener("change", function () { apply(current()); });
})();
