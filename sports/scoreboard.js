/* Sports — scoreboard card parts shared by Games (sports.js) and Brief (brief.js).
 * Scores are drawn as a 5x7 dot-matrix sign. Lit and unlit dots are one
 * <path> each, so a card costs two SVG nodes per score, not seventy.
 */
(function (root) {
  "use strict";

  const LED_FONT = {
    0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    6: ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  };

  function ledSvg(value, slots) {
    const str = String(value).padStart(slots, " ");
    let on = "", off = "";
    [...str].forEach((ch, i) => {
      const glyph = LED_FONT[ch];
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 5; x++) {
          const d = "M" + ((i * 6 + x) * 10 + 1.3) + " " + (y * 10 + 5) + "a3.7 3.7 0 1 0 7.4 0a3.7 3.7 0 1 0-7.4 0";
          if (glyph && glyph[y][x] === "1") on += d; else off += d;
        }
      }
    });
    return '<svg class="led" viewBox="0 0 ' + ((str.length * 6 - 1) * 10) + ' 70" aria-hidden="true">' +
      '<path class="led-off" d="' + off + '"/><path class="led-on" d="' + on + '"/></svg>';
  }

  // ESPN's team color, for the team's bar. The card is black, so a near-black
  // color swaps to the team's alternate, or to grey if that is dark too.
  function colorLum(hex) {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  }
  function teamColor(team) {
    const hex = v => /^[0-9a-f]{6}$/i.test(v || "") ? "#" + v : null;
    const main = hex(team && team.color), alt = hex(team && team.alternateColor);
    if (main && colorLum(main) >= 25) return main;
    if (alt && colorLum(alt) >= 25) return alt;
    return "#4a4a4a";
  }
  // Readable text on a team's bar.
  const inkOn = color => colorLum(color) > 150 ? "#131113" : "#fff";

  const api = { LED_FONT, ledSvg, colorLum, teamColor, inkOn };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Scoreboard = api;
})(typeof self !== "undefined" ? self : this);
