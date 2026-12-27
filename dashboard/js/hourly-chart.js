// The board's hourly forecast: the next 12 hours as a temperature line, with
// the times above it and the chance of rain or snow as bars under it. Used by js/board.js.
(function (root) {
  const HOURS = 12;
  const LABEL_EVERY = 4;
  const MIN_CHANCE = 20;      // below this all night, say it is dry instead of drawing bars
  const MIN_SPAN = 12;        // degrees the line's height covers at least, so a flat night looks flat
  const LEFT = 50, RIGHT = 400, TOP = 102, BOTTOM = 167, BASE = 310, BAR = 50;

  const isNumber = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

  // The hour from the string: the forecast place's own clock.
  function hourLabel(localIso) {
    const hour = Number(String(localIso || '').slice(11, 13));
    return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  // Where each hour goes on the 450x316 chart, or null when there isn't enough forecast.
  function layout(hourly) {
    const times = hourly?.validTimeLocal || [];
    const hours = [];
    for (let i = 0; i <= HOURS && i < times.length; i++) {
      if (!isNumber(hourly.temperature?.[i])) break;
      const chance = hourly.precipChance?.[i];
      hours.push({ temp: Math.round(Number(hourly.temperature[i])), chance: isNumber(chance) ? Math.round(Number(chance)) : 0, time: times[i] });
    }
    if (hours.length < 2) return null;
    const temps = hours.map((h) => h.temp);
    const low = Math.min(...temps), high = Math.max(...temps);
    const spare = Math.max(0, MIN_SPAN - (high - low)) / 2;
    const span = high - low + spare * 2;
    hours.forEach((h, i) => {
      h.x = LEFT + (i * (RIGHT - LEFT)) / (hours.length - 1);
      h.y = TOP + ((high + spare - h.temp) / span) * (BOTTOM - TOP);
    });
    // A label sits clear of the line over its own width: above it or below it,
    // whichever is nearer its point.
    const size = temps.some((t) => String(t).length > 2) ? 44 : 48;
    const labels = [];
    for (let i = 0; i < hours.length; i += LABEL_EVERY) {
      const near = hours.slice(Math.max(0, i - 2), i + 3).map((h) => h.y);
      const above = Math.min(...near), below = Math.max(...near);
      const up = hours[i].y - above <= below - hours[i].y;
      labels.push({ hour: hours[i], first: i === 0, y: up ? above - 22 : below + 20 + size * 0.73 });
    }
    const wettest = hours.reduce((a, b) => (b.chance > a.chance ? b : a));
    return { hours, labels, size, wettest: wettest.chance >= MIN_CHANCE ? wettest : null };
  }

  function hourlyChart(hourly) {
    const chart = layout(hourly);
    if (!chart) return '';
    const n = (v) => Math.round(v * 10) / 10;
    const text = (x, y, cls, words) => `<text x="${n(x)}" y="${n(y)}" class="${cls}">${words}</text>`;
    const bars = chart.wettest
      ? `<line x1="30" x2="420" y1="${BASE}" y2="${BASE}"/>` + chart.hours.map((h) => `<rect x="${n(h.x - 11)}" y="${n(BASE - (h.chance / 100) * BAR)}" width="22" height="${n((h.chance / 100) * BAR)}"/>`).join('') +
        text(chart.wettest.x, BASE - (chart.wettest.chance / 100) * BAR - 8, 'chart-chance', `${chart.wettest.chance}%`)
      : text((LEFT + RIGHT) / 2, 288, 'chart-dry', 'No rain or snow expected');
    return `<svg class="board-chart" viewBox="0 0 450 316" style="--temp-size:${chart.size}px">
      <polyline points="${chart.hours.map((h) => `${n(h.x)},${n(h.y)}`).join(' ')}"/>
      ${chart.labels.map((l) => `<circle cx="${n(l.hour.x)}" cy="${n(l.hour.y)}" r="11"/>` +
        text(l.hour.x, l.y, 'chart-temp', `${l.hour.temp}°`) +
        text(l.hour.x, 26, 'chart-time', l.first ? 'Now' : hourLabel(l.hour.time))).join('')}
      ${bars}
    </svg>`;
  }

  const api = { layout, hourlyChart };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HourlyChart = api;
})(typeof self !== 'undefined' ? self : this);
