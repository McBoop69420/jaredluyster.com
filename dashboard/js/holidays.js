// The holidays marked on the board's 5-day forecast. Used by js/board.js.
// (The tiny world's holidayOn is another thing: it dresses the yard for weeks at a time.)
(function (root) {
  // By month and day. Each name is two lines of seven letters or
  // fewer, to be readable in a day's narrow column.
  const FIXED = {
    '1-1': ['New', "Year's"],
    '2-14': ['Valen-', "tine's"],
    '3-17': ['St.', "Pat's"],
    '6-19': ['June-', 'teenth'],
    '7-4': ['July', '4th'],
    '10-31': ['Hallo-', 'ween'],
    '11-11': ['Vet-', 'erans'],
    '12-24': ['Xmas', 'Eve'],
    '12-25': ['Xmas', 'Day'],
    '12-31': ['New Yr', 'Eve']
  };

  // Month, weekday (0 is Sunday), which one in the month (-1 is the last).
  const FLOATING = [
    [1, 1, 3, ['MLK', 'Day']],
    [2, 1, 3, ['Presi-', "dents'"]],
    [5, 6, 1, ['Derby', 'Day']],
    [5, 0, 2, ["Mom's", 'Day']],
    [5, 1, -1, ['Memo-', 'rial']],
    [6, 0, 3, ["Dad's", 'Day']],
    [9, 1, 1, ['Labor', 'Day']],
    [10, 1, 2, ['Colum-', 'bus']],
    [11, 4, 4, ['Thanks-', 'giving']]
  ];

  // Western Easter, by the anonymous Gregorian algorithm.
  function easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114;
    return `${Math.floor(n / 31)}-${(n % 31) + 1}`;
  }

  // The holiday's name in two lines (the second may be empty), or null.
  function holidayName(date) {
    const month = date.getMonth() + 1, day = date.getDate();
    const key = `${month}-${day}`;
    if (FIXED[key]) return FIXED[key];
    if (key === easter(date.getFullYear())) return ['Easter', ''];
    const last = day + 7 > new Date(date.getFullYear(), month, 0).getDate();
    const found = FLOATING.find(([m, weekday, nth]) => m === month && weekday === date.getDay() &&
      (nth === -1 ? last : nth === Math.ceil(day / 7)));
    return found ? found[3] : null;
  }

  const api = { holidayName };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Holidays = api;
})(typeof self !== 'undefined' ? self : this);
