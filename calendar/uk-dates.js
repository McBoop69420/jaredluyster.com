/* University of Kentucky breaks, midterms and finals, for calendar.js. Public dates from
 * registrar.uky.edu; UK may change them, and calls the later years projected.
 *
 * The same dates are on the Rebuild page (rebuild/index.html), and
 * tests/calendar-uk-dates.test.mjs fails if the two disagree. As there, "midterms" is the
 * week before UK's midterm date, and from fall 2028 that week is a guess from the pattern.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.UkDates = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // First day, last day, title.
  const RUNS = [
    ["2027-01-18", "2027-01-18", "No UK classes (MLK Day)"],
    ["2027-03-08", "2027-03-12", "UK midterms"],
    ["2027-03-15", "2027-03-20", "UK spring break"],
    ["2027-05-03", "2027-05-06", "UK finals"],
    ["2027-09-06", "2027-09-06", "No UK classes (Labor Day)"],
    ["2027-10-18", "2027-10-22", "UK midterms"],
    ["2027-11-22", "2027-11-23", "UK fall break"],
    ["2027-11-24", "2027-11-27", "UK Thanksgiving break"],
    ["2027-12-13", "2027-12-16", "UK finals"],
    ["2028-01-17", "2028-01-17", "No UK classes (MLK Day)"],
    ["2028-03-06", "2028-03-10", "UK midterms"],
    ["2028-03-13", "2028-03-18", "UK spring break"],
    ["2028-05-01", "2028-05-04", "UK finals"],
    ["2028-09-04", "2028-09-04", "No UK classes (Labor Day)"],
    ["2028-10-16", "2028-10-20", "UK midterms"],
    ["2028-11-07", "2028-11-07", "No UK classes (Election Day)"],
    ["2028-11-20", "2028-11-21", "UK fall break"],
    ["2028-11-22", "2028-11-25", "UK Thanksgiving break"],
    ["2028-12-11", "2028-12-14", "UK finals"],
    ["2029-01-15", "2029-01-15", "No UK classes (MLK Day)"],
    ["2029-03-05", "2029-03-09", "UK midterms"],
    ["2029-03-12", "2029-03-17", "UK spring break"],
    ["2029-04-30", "2029-05-03", "UK finals"],
    ["2029-09-03", "2029-09-03", "No UK classes (Labor Day)"],
    ["2029-10-15", "2029-10-19", "UK midterms"],
    ["2029-11-19", "2029-11-20", "UK fall break"],
    ["2029-11-21", "2029-11-24", "UK Thanksgiving break"],
    ["2029-12-10", "2029-12-13", "UK finals"],
    ["2030-01-21", "2030-01-21", "No UK classes (MLK Day)"],
    ["2030-03-04", "2030-03-08", "UK midterms"],
    ["2030-03-11", "2030-03-16", "UK spring break"],
    ["2030-04-29", "2030-05-02", "UK finals"]
  ];

  function nextDay(s) {
    const d = new Date(s + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  // One calendar event for each day of each run still to come. `lead` is the first day
  // left of a run (today, once it is under way), the one the lists show; its `through`
  // is the run's last day, when there are more to come.
  function events(today) {
    const out = [];
    RUNS.forEach(([start, end, title]) => {
      const first = start < today ? today : start;
      for (let date = first; date <= end; date = nextDay(date)) {
        const lead = date === first;
        out.push({ type: "school", title, date, lead, through: lead && end > date ? end : "" });
      }
    });
    return out;
  }

  return { RUNS, events };
});
