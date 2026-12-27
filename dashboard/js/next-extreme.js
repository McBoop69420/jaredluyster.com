// Which of the day's two temperatures is still to come: the high from early
// morning until late afternoon, then the overnight low. Used by js/board.js.
(function (root) {
  const HIGH_FROM_HOUR = 5;
  const LOW_FROM_HOUR = 16;
  const NIGHT_ENDS_HOUR = 9;   // in winter the coldest hour is around 8

  const isNumber = (v) => v !== null && v !== '' && Number.isFinite(Number(v));

  // hour: the hour now, 0-23. temp: the temperature now. high: today's forecast high.
  // hourly: { validTimeLocal, temperature }, from this hour on.
  // Returns { label, temp }, or null when the forecast isn't in yet.
  function nextExtreme({ hour, temp, high, hourly }) {
    if (hour >= HIGH_FROM_HOUR && hour < LOW_FROM_HOUR) {
      // A day can beat its forecast; never show a high below the reading beside it.
      return isNumber(high) ? { label: 'High', temp: Math.max(Number(high), isNumber(temp) ? Number(temp) : -Infinity) } : null;
    }
    // The daily forecast's low is by calendar day, so in the evening it can be
    // this morning's. Take the coldest hour from now until the night is over.
    const times = hourly?.validTimeLocal || [];
    const night = [];
    for (let i = 0; i < times.length; i++) {
      // The hour from the string: the forecast place's own clock.
      if (i > 0 && Number(String(times[i]).slice(11, 13)) === NIGHT_ENDS_HOUR) break;
      if (isNumber(hourly.temperature?.[i])) night.push(Number(hourly.temperature[i]));
    }
    if (!night.length) return null;
    return { label: 'Low', temp: Math.min(...night, isNumber(temp) ? Number(temp) : Infinity) };
  }

  const api = { nextExtreme };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NextExtreme = api;
})(typeof self !== 'undefined' ? self : this);
