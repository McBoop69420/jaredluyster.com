// Tests for dashboard.jaredluyster.com's API (functions/dashboard/).
// Run: node --test tests/*.test.mjs
//
// Upstreams (Open-Meteo, NWS, RainViewer, ESPN, NPR) are replaced with canned responses, so
// nothing here touches the network.

import test from "node:test";
import assert from "node:assert/strict";

import * as twc from "../functions/dashboard/_lib/twc.mjs";
import * as espn from "../functions/dashboard/_lib/espn-news.mjs";
import * as picks from "../functions/dashboard/_lib/board-news.mjs";
import { onRequest } from "../functions/dashboard/api/[[path]].ts";

const OPEN_METEO_BODY = {
  utc_offset_seconds: -18000,
  current: {
    time: "2026-12-17T15:00",
    temperature_2m: 35.6,
    relative_humidity_2m: 69.4,
    apparent_temperature: 26.2,
    is_day: 1,
    weather_code: 3,
    pressure_msl: 1018.8,
    wind_speed_10m: 9.6,
    wind_direction_10m: 180,
    wind_gusts_10m: 19.9,
  },
  daily: {
    time: ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"],
    weather_code: [73, 3, 3, 1, 1, 0],
    temperature_2m_max: [39.4, 35.1, 39.2, 48.3, 52.7, 55],
    temperature_2m_min: [30.2, 32.4, 26.1, 29.9, 35.2, 38],
    sunrise: [],
    sunset: [],
    wind_speed_10m_max: [10, 12, 8, 9, 7, 6],
    uv_index_max: [1, 1, 2, 2, 2, 3],
  },
  hourly: {
    time: Array.from({ length: 60 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 17, 0, 0) + i * 3600 * 1000);
      return d.toISOString().slice(0, 13) + ":00";
    }),
    temperature_2m: Array(60).fill(36),
    weather_code: Array(60).fill(3),
    precipitation_probability: Array(60).fill(20),
    is_day: Array(60).fill(1),
    uv_index: Array(60).fill(1.2),
  },
};

const CITIES = [
  { n: "Lexington", s: "KY", a: 38.0406, b: -84.5037, p: 300000 },
  { n: "Lexington-Fayette", s: "KY", a: 38.0406, b: -84.4997, p: 300000 },
  { n: "Nicholasville", s: "KY", a: 37.8806, b: -84.573, p: 30000 },
  { n: "Georgetown", s: "KY", a: 38.2098, b: -84.5588, p: 35000 },
];

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    for (const [needle, make] of routes) {
      if (String(url).includes(needle)) return make(String(url));
    }
    return new Response("nope", { status: 404 });
  };
  impl.calls = calls;
  return impl;
}

const jsonOk = (body) => () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const env = { ASSETS: { fetch: async () => new Response(JSON.stringify(CITIES)) }, ORIGIN: "https://dashboard.example" };

async function callTwc(subpath, query = "") {
  const res = await twc.handleTwc(subpath, new URLSearchParams(query), env);
  return { res, body: await res.json().catch(() => null) };
}

test.beforeEach(() => twc.__setFetchForTests(fakeFetch([["api.open-meteo.com", jsonOk(OPEN_METEO_BODY)]])));
test.afterEach(() => {
  twc.__resetFetchForTests();
  espn.__resetFetchForTests();
  espn.__resetTop40ForTests();
});

test("current observations come back in the TWC shape with whole-number readings", async () => {
  const { res, body } = await callTwc("/v3/wx/observations/current", "geocode=37.1,-84.1");
  assert.equal(res.status, 200);
  assert.equal(body.temperature, 36);
  assert.equal(body.relativeHumidity, 69);
  assert.equal(body.windDirectionCardinal, "S");
  assert.equal(body.wxPhraseLong, "Cloudy");
  assert.equal(body.pressureAltimeter, 30.09);
});

test("a missing geocode is a 400, not a crash", async () => {
  const { res, body } = await callTwc("/v3/wx/observations/current", "");
  assert.equal(res.status, 400);
  assert.match(body.error, /geocode/);
});

test("the daily forecast has ten dayparts and one hi/lo per day", async () => {
  const { body } = await callTwc("/v3/wx/forecast/daily/5day", "geocode=37.2,-84.2");
  assert.equal(body.daypartName.length, 10);
  assert.deepEqual(body.daypartName.slice(0, 2), ["Today", "Tonight"]);
  assert.equal(body.temperatureMax[0], 39);
  assert.equal(body.temperatureMin[0], 30);
  assert.equal(body.daypart[0].precipType[0], "snow"); // WMO 73
  assert.equal(body.iconCode.length, body.temperatureMax.length); // the sky for every day, not just the dayparts'
  assert.equal(body.iconCode[0], body.daypart[0].iconCode[0]);
});

test("the hourly forecast starts at the current hour and is capped at 48", async () => {
  const { body } = await callTwc("/v3/wx/forecast/hourly/2day", "geocode=37.3,-84.3");
  assert.ok(body.temperature.length <= 48);
  assert.equal(body.temperature.length, body.iconCode.length);
});

test("a point is named from the bundled city list without asking Nominatim", async () => {
  const fetchSpy = fakeFetch([]);
  twc.__setFetchForTests(fetchSpy);
  const { body } = await callTwc("/v3/location/point", "geocode=38.0406,-84.5037");
  assert.equal(body.location.displayName, "Lexington");
  assert.equal(body.location.adminDistrict, "Kentucky");
  assert.equal(fetchSpy.calls.length, 0);
});

test("nearby cities leave out the home city and its Lexington-Fayette variant", async () => {
  twc.__setCitiesForTests(CITIES);
  const { body } = await callTwc("/v3/location/near", "geocode=38.0406,-84.5037&product=observation");
  assert.deepEqual(body.location.displayName.sort(), ["Georgetown", "Nicholasville"]);
});

test("nearby airports come from the embedded table", async () => {
  const { body } = await callTwc("/v3/location/near", "geocode=38.0365,-84.6059&product=airport");
  assert.equal(body.location.iataCode[0], "LEX");
});

test("unknown twc paths are a 404", async () => {
  const { res } = await callTwc("/v3/nothing");
  assert.equal(res.status, 404);
});

test("radar tiles above RainViewer's max zoom are refused instead of proxied", async () => {
  const fetchSpy = fakeFetch([]);
  twc.__setFetchForTests(fetchSpy);
  const res = await twc.handleTwc("/v3/TileServer/tile/twcRadarMosaic", new URLSearchParams("ts=1&xyz=1:2:8"), env);
  assert.equal(res.status, 404);
  assert.equal(fetchSpy.calls.length, 0);
});

test("a known radar frame is cached for a day, an unknown one only briefly", async () => {
  const now = Math.floor(Date.now() / 1000);
  twc.__setFetchForTests(
    fakeFetch([
      ["weather-maps.json", jsonOk({ host: "https://tiles.example", radar: { past: [{ time: now, path: "/v2/radar/abc" }] } })],
      ["tiles.example", () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } })],
    ]),
  );
  const known = await twc.handleTwc("/v3/TileServer/tile/x", new URLSearchParams(`ts=${now * 1000}&xyz=1:2:3`), env);
  assert.match(known.headers.get("cache-control"), /immutable/);
  const unknown = await twc.handleTwc("/v3/TileServer/tile/x", new URLSearchParams("ts=1&xyz=1:2:3"), env);
  assert.match(unknown.headers.get("cache-control"), /max-age=60/);
});

test("news falls back to a feed's last good items when it fails", async () => {
  const rss = (title) =>
    `<rss><channel><item><title>${title}</title><link>https://x.example/${title}</link><pubDate>Thu, 17 Dec 2026 12:00:00 GMT</pubDate><description>d</description></item></channel></rss>`;
  espn.__setFetchForTests(fakeFetch([["feeds.npr.org", () => new Response(rss("First"))]]));
  const first = await espn.produceNews({ query: {} });
  assert.equal(first.national.items[0].title, "First");
  espn.__setFetchForTests(fakeFetch([["feeds.npr.org", () => new Response("boom", { status: 500 })]]));
  const second = await espn.produceNews({ query: {} });
  assert.equal(second.national.items[0].title, "First");
});

test("national news is Google's top stories, newest first", async () => {
  const item = (title, hour) =>
    `<item><title>${title}</title><pubDate>Mon, 21 Dec 2026 ${hour}:00:00 GMT</pubDate></item>`;
  espn.__setFetchForTests(fakeFetch([
    ["news.google.com", () => new Response(`<rss>${item("Older", "10")}${item("Newer", "15")}</rss>`)],
    ["feeds.npr.org", () => new Response(`<rss>${item("Npr", "09")}</rss>`)],
  ]));
  const news = await espn.produceNews({ query: {} });
  assert.deepEqual(news.national.items.map((i) => i.title), ["Newer", "Older"]);
  assert.equal(news.top, undefined);
});

test("local news comes from the stations, and from Google when they give none", async () => {
  const item = (title, hour) =>
    `<item><title>${title}</title><pubDate>Mon, 21 Dec 2026 ${hour}:00:00 GMT</pubDate></item>`;
  const google = ["news.google.com", () => new Response(`<rss>${item("From Google", "16")}</rss>`)];
  const npr = ["feeds.npr.org", () => new Response("<rss></rss>")];
  const down = () => new Response("boom", { status: 500 });
  const query = { city: "Lexington", state: "KY", stateFull: "Kentucky" };
  const local = async (q) => (await espn.produceNews({ query: q })).local.items.map((i) => [i.title, i.source]);

  // Before any station has answered, so there are no last good items to show.
  espn.__setFetchForTests(fakeFetch([google, npr, ["lex18.com", down], ["wkyt.com", down], ["fox56news.com", down]]));
  assert.deepEqual((await local(query)).map(([title]) => title), ["From Google"]);

  espn.__setFetchForTests(fakeFetch([
    google,
    npr,
    ["lex18.com", () => new Response(`<rss>${["08", "14", "12", "10"].map((h) => item(`Lex ${h}`, h)).join("")}</rss>`)],
    ["wkyt.com", () => new Response(`<rss>${item("Wkyt", "13")}${item("Smith obituary", "15")}</rss>`)],
    ["fox56news.com", down],
  ]));
  assert.deepEqual(await local(query), [["Lex 14", "LEX 18"], ["Wkyt", "WKYT"], ["Lex 12", "LEX 18"], ["Lex 10", "LEX 18"]]);
  assert.deepEqual((await local({ city: "Dayton", state: "OH", stateFull: "Ohio" })).map(([title]) => title), ["From Google"]);
});

const NOW = Date.parse("2026-12-29T15:00:00Z");
const story = (title, hoursAgo = 1, extra = {}) =>
  ({ title, pubDate: new Date(NOW - hoursAgo * 3600e3).toISOString(), source: "", ...extra });
const titles = (items) => items.map((i) => i.title);

test("a statewide outlet's stories are local when they mention Kentucky, and national when not", async () => {
  const item = (title, summary = "") =>
    `<item><title>${title}</title><description>${summary}</description><pubDate>${new Date().toUTCString()}</pubDate></item>`;
  espn.__setFetchForTests(fakeFetch([
    ["kentuckylantern.com", () => new Response(`<rss>${item("House passes school funding bill", "FRANKFORT lawmakers voted Friday.")}`
      + `${item("Senate passes budget bill", "The post Senate passes budget bill appeared first on Kentucky Lantern.")}</rss>`)],
    ["thehill.com", () => new Response(`<rss>${item("Budget bill passes Senate")}</rss>`)],
  ]));
  const news = await espn.produceNews({ query: { city: "Lexington", state: "KY", stateFull: "Kentucky" } });
  const board = (label) => news.board.items.filter((i) => i.label === label).map((i) => i.title);
  assert.deepEqual(board("Local"), ["House passes school funding bill"]);
  assert.equal(board("Big news").length, 1);
  assert.match(board("Big news")[0], /budget bill/i);
});

test("board local news is useful things nearby, not crime, crashes or funerals", () => {
  assert.deepEqual(titles(picks.pickLocal([
    story("Harrodsburg 18-year-old accused of shooting, killing teen"),
    story("Funeral announced for longtime Wilmore leader"),
    story("Driver charged with DUI following 4-vehicle crash on I-75"),
    story("I-75 lanes closed after crash near Georgetown", 2),
    story("Middlesboro residents to see some billing changes"),
    story("Lexington Public Library shows free movies over winter break", 3),
    story("Snow closes schools", 60),
  ], NOW)), ["Lexington Public Library shows free movies over winter break", "I-75 lanes closed after crash near Georgetown"]);
});

test("board headlines have no human interest stories, even on a slow day", () => {
  assert.deepEqual(picks.pickLocal([
    story("Residents share hopes for Lexington in 2027"),
    story("Son runs 61 miles to honor his mother", 1, { state: true }),
    story("Lexington man collects old bottle caps"),
  ], NOW), []);
  const items = [story("Heartwarming reunion at the airport"), story("Senate passes budget bill")];
  assert.deepEqual(titles(picks.pickBig([{ name: "NPR", items }], NOW)), ["Senate passes budget bill"]);
});

test("government news stays up two days, questions and police budgets included", () => {
  const gov = { government: true, hours: 48, state: true };
  assert.deepEqual(titles(picks.pickLocal([
    story("Council weighs police budget. What's next?", 40, { ...gov, lexington: true }),
    story("Housing reform highlighted during committee meeting", 20, gov),
    story("Council rejects zone change", 60, gov),
    story("Lexington road construction starts", 20),
  ], NOW)), ["Council weighs police budget. What's next?", "Housing reform highlighted during committee meeting"]);
});

test("the legislature's releases are read from its page", () => {
  const post = (title, day) => `<h2 class="blog-post-title">${title}</h2>\n<p class="blog-post-meta"><time datetime="${day}">x</time></p>`;
  assert.deepEqual(espn.parseLrcReleases(`<!-- ${post("Draft", "2027-01-01")} -->${post("Lawmakers to\n convene", "2026-12-21")}`),
    [{ title: "Lawmakers to convene", pubDate: "2026-12-21T12:00:00Z", dateOnly: true }]);
});

test("board local news puts state news after useful things nearby, without commentary", () => {
  assert.deepEqual(titles(picks.pickLocal([
    story("Kentucky lawmakers plan to tackle data centers", 1, { state: true }),
    story("Commentary: Kentucky cards kids at the vape counter", 1, { state: true }),
    story("Man brings old playground pieces back to life"),
    story("Lexington road construction starts", 5),
  ], NOW)), ["Lexington road construction starts", "Kentucky lawmakers plan to tackle data centers"]);
});

test("board big news is what several outlets run, once each, without programs or advice", () => {
  const big = picks.pickBig([
    { name: "NPR", items: [story("Morning news brief"), story("U.N. Security Council to hold emergency meeting on Cuba", 5), story("Snails are selective"), story("Quake strikes Chile coast", 4)] },
    { name: "CBS News", items: [story("Security Council holds emergency meeting after Cuba strikes", 2), story("Exclusive discounts from Mornings Deals"), story("Senate passes budget bill", 3)] },
    { name: "BBC", items: [story("Budget bill passes US Senate", 1), story("Chile coast hit by strong quake", 6)] },
  ], NOW);
  assert.deepEqual(titles(big), ["Security Council holds emergency meeting after Cuba strikes", "Quake strikes Chile coast", "Budget bill passes US Senate"]);
});

test("board big news leaves out crime, however one outlet words it, but not wars, storms or rulings", () => {
  const same = ["Several dead as powerful storm hits East Coast", "Supreme Court strikes down tariff law", "Airstrikes kill dozens in Sudan"];
  const outlet = (name, crime) => ({ name, items: [story(crime), ...same.map((title) => story(title))] });
  const big = picks.pickBig([
    outlet("NPR", "Brooklyn family crash: man impersonated brother, DA says"),
    outlet("CBS News", "Rape suspect impersonated brother before Brooklyn family crash"),
  ], NOW);
  assert.deepEqual(titles(big), same);
});

test("board headlines keep AI and security stories and drop consumer tech", () => {
  const items = [story("OpenAI releases a new model", 1), story("Ransomware shuts a hospital network", 2), story("Apple patches iPhone security flaw", 3), story("Samsung shows AI smart glasses at CES", 1), story("4 accessories for adding extra USB ports", 1), story("A nicer keyboard", 1)];
  assert.deepEqual(titles(picks.pickTopics([{ name: "Ars Technica", label: "Tech", items, max: 9, only: picks.AI_SECURITY }], NOW)),
    ["OpenAI releases a new model", "Ransomware shuts a hospital network", "Apple patches iPhone security flaw"]);
  assert.deepEqual(titles(picks.pickBig([{ name: "NPR", items: [story("Apple unveils a thinner iPhone"), story("Senate passes budget bill")] }], NOW)), ["Senate passes budget bill"]);
});

test("board team news mixes in other outlets, two stories a team, without their regular columns", () => {
  const items = [story("Burrow returns", 1), story("Bengals News: Tuesday links", 1), story("Bengals sign a guard", 2), story("Bengals lose a tackle", 3)];
  const got = picks.pickTeams([], NOW, [{ name: "BBC Sport", label: "Bengals", items }]);
  assert.deepEqual(got.map((i) => [i.source, i.title]), [["BBC Sport", "Burrow returns"], ["BBC Sport", "Bengals sign a guard"]]);
});

test("Atom feeds are read, and videos are not news", async () => {
  const iso = new Date().toISOString();
  const entry = (title) => `<entry><title type="html"><![CDATA[${title}]]></title><link rel="alternate" href="https://x.example/a" /><published>${iso}</published></entry>`;
  espn.__setFetchForTests(fakeFetch([
    ["theverge.com", () => new Response(`<feed>${entry("Wooting makes a new keyboard")}${entry("Hackers steal hospital records")}${entry("WATCH: A keyboard")}</feed>`)],
    ["", () => new Response("no", { status: 500 })],
  ]));
  const news = await espn.produceNews({ query: { city: "Dayton", state: "OH", stateFull: "Ohio" } });
  assert.deepEqual(news.board.items.filter((i) => i.source === "The Verge").map((i) => [i.label, i.title]), [["Tech", "Hackers steal hospital records"]]);
});

test("no board section shows a story over 12 hours old", () => {
  const items = [story("Lexington library opens late", 11), story("Lexington library opens early", 13)];
  const articles = items.map((i) => ({ headline: i.title, type: "Story", published: i.pubDate, categories: [{ type: "team", teamId: 4 }] }));
  const fresh = ["Lexington library opens late"];
  assert.deepEqual(titles(picks.pickLocal(items, NOW)), fresh);
  assert.deepEqual(titles(picks.pickBig([{ name: "NPR", items }], NOW)), fresh);
  assert.deepEqual(titles(picks.pickTeams([{ team: { label: "Bengals", id: 4 }, articles }], NOW)), fresh);
  assert.deepEqual(titles(picks.pickTopics([{ name: "NPR", label: "Science", items, max: 5 }], NOW)), fresh);
});

test("board team news leaves out videos and league-wide lists", () => {
  const article = (headline, type, ids) => ({ headline, type, published: new Date(NOW - 3600e3).toISOString(), categories: ids.map((teamId) => ({ type: "team", teamId })) });
  const team = { label: "Bengals", id: 4 };
  const got = picks.pickTeams([{ team, articles: [
    article("Power rankings", "Story", [4, 5, 6, 7]),
    article("Highlights", "Media", [4]),
    article("Burrow returns", "HeadlineNews", [4, 4]),
  ] }], NOW);
  assert.deepEqual(got.map((i) => [i.label, i.title]), [["Bengals", "Burrow returns"]]);
});

test("board sections take turns and Google's publisher suffix goes", () => {
  const out = picks.interleave([
    { label: "Local", items: [story("A"), story("B")] },
    { label: "Big news", items: [story("C - Reuters", 1, { source: "Reuters" })] },
  ]);
  assert.deepEqual(out.map((i) => [i.label, i.title]), [["Local", "A"], ["Big news", "C"], ["Local", "B"]]);
});

test("a league that answers HTTP 400 is parked and not asked again", async () => {
  const fetchSpy = fakeFetch([["scoreboard", () => new Response("no", { status: 400 })]]);
  espn.__setFetchForTests(fetchSpy);
  const query = { leagues: "WBC" };
  assert.deepEqual((await espn.produceSports({ query }))[0].events, []);
  const callsAfterFirst = fetchSpy.calls.length;
  await espn.produceSports({ query });
  assert.equal(fetchSpy.calls.length, callsAfterFirst);
});

// ── the Function itself ────────────────────────────────────────────────────

function installCache() {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (req) => store.get(req.url)?.clone(),
      put: async (req, res) => void store.set(req.url, res),
    },
  };
  return store;
}

function ctx(url, { method = "GET", path } = {}) {
  const waits = [];
  return {
    waits,
    request: new Request(url, { method }),
    env,
    params: { path },
    waitUntil: (p) => void waits.push(p),
  };
}

// A NET page ranking `names` first, padded out to 60 teams.
function netPage(names, through = new Date()) {
  const all = [...names, ...Array.from({ length: 60 - names.length }, (_, i) => `Filler ${i}`)];
  const date = `${through.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}. ${through.getUTCDate()} ${through.getUTCFullYear()}`;
  return `<figure>Through Games ${date}</figure><table><tr><th>Rank</th><th>School</th></tr>${
    all.map((n, i) => `<tr><td>${i + 1}</td><td>${n}</td></tr>`).join("")}</table>`;
}
const cbbGame = (id, away, home, headline) => ({
  id,
  competitions: [{ notes: headline ? [{ headline }] : [], competitors: [away, home].map((location) => ({ team: { id: `id-${location}`, location } })) }],
});
const CBB_SLATE = { events: [
  cbbGame("both", "Miami", "Michigan State"),
  cbbGame("one", "Miami", "Miami (OH)"),
  cbbGame("conf", "Nobody", "Nowhere", "SEC Tournament - 2nd Round"),
  cbbGame("ncaa", "Nobody", "Michigan State", "NCAA Men's Basketball Championship - South Region - 1st Round"),
] };
const cbbIds = async (query = {}) =>
  (await espn.produceSports({ query: { leagues: "NCAAB", ...query } }))[0].events.map((e) => e.id);

test("college basketball shows only top-40 matchups and the NCAA tournament", async () => {
  const spy = fakeFetch([
    ["ncaa.com", () => new Response(netPage(["Miami (FL)", "Michigan St."]))],
    ["scoreboard", jsonOk(CBB_SLATE)],
  ]);
  espn.__setFetchForTests(spy);
  // The supplemental tournament fetch returns the same slate, so nothing is added twice.
  assert.deepEqual(await cbbIds(), ["both", "ncaa"]);
  assert.ok(spy.calls.some((u) => u.includes("groups=50")), "asks for all of Division I");
  assert.deepEqual(await cbbIds({ raw: "1" }), ["both", "one", "conf", "ncaa"]);
});

test("41st in NET is not top 40", async () => {
  const names = ["Miami (FL)", ...Array.from({ length: 39 }, (_, i) => `Other ${i}`), "Michigan St."];
  espn.__setFetchForTests(fakeFetch([["ncaa.com", () => new Response(netPage(names))], ["scoreboard", jsonOk(CBB_SLATE)]]));
  assert.deepEqual(await cbbIds(), ["ncaa"]);
});

test("without a current NET table the poll and its vote-getters stand in", async () => {
  const poll = { rankings: [{ ranks: [{ team: { id: "id-Miami" } }], others: [{ team: { id: "id-Michigan State" } }] }] };
  const lastSeason = new Date(Date.now() - 200 * 24 * 3600 * 1000);
  espn.__setFetchForTests(fakeFetch([
    ["ncaa.com", () => new Response(netPage(["Miami (OH)", "Miami (FL)"], lastSeason))],
    ["/rankings", jsonOk(poll)],
    ["scoreboard", jsonOk(CBB_SLATE)],
  ]));
  assert.deepEqual(await cbbIds(), ["both", "ncaa"]);
});

test("with no rankings at all, college basketball stays off rather than showing everything", async () => {
  espn.__setFetchForTests(fakeFetch([["scoreboard", jsonOk(CBB_SLATE)]]));
  assert.deepEqual(await cbbIds(), ["ncaa"]);
});

test("the NBA and NHL show only national games, and ESPN+ alone isn't national", async () => {
  const game = (id, ...broadcasts) => ({ id, competitions: [{ broadcasts: broadcasts.map(([market, ...names]) => ({ market, names })) }] });
  const slate = { events: [
    game("tnt", ["national", "TNT", "truTV"]),
    game("both", ["national", "ESPN+"], ["national", "NHL Net"]),
    game("plus", ["national", "ESPN+"], ["home", "MSG"]),
    game("local", ["home", "MSG"]),
    game("none"),
  ] };
  espn.__setFetchForTests(fakeFetch([["scoreboard", jsonOk(slate)]]));
  const ids = async (query) => (await espn.produceSports({ query })).map((l) => l.events.map((e) => e.id));
  assert.deepEqual(await ids({ leagues: "NBA,NHL" }), [["tnt", "both"], ["tnt", "both"]]);
  assert.equal((await ids({ leagues: "NHL", raw: "1" }))[0].length, 5);
});

test("only GET and HEAD are served", async () => {
  installCache();
  const res = await onRequest(ctx("https://dashboard.example/dashboard/api/sports", { method: "POST", path: ["sports"] }));
  assert.equal(res.status, 405);
});

test("a response is cached at the edge, and apiKey / _ do not split the cache", async () => {
  const store = installCache();
  twc.__setFetchForTests(fakeFetch([["api.open-meteo.com", jsonOk(OPEN_METEO_BODY)]]));
  const path = ["twc", "v3", "wx", "observations", "current"];
  const base = "https://dashboard.example/dashboard/api/twc/v3/wx/observations/current?geocode=37.4,-84.4";

  const c1 = ctx(`${base}&apiKey=abc&_=1`, { path });
  const first = await onRequest(c1);
  assert.equal(first.status, 200);
  await Promise.all(c1.waits);
  assert.equal(store.size, 1);
  assert.match([...store.values()][0].headers.get("cache-control"), /s-maxage=300/);

  const spy = fakeFetch([]);
  twc.__setFetchForTests(spy);
  const second = await onRequest(ctx(`${base}&apiKey=different&_=2`, { path }));
  assert.equal(second.status, 200);
  assert.equal(spy.calls.length, 0, "served from cache, no upstream call");
});

test("failures are not cached", async () => {
  const store = installCache();
  twc.__setFetchForTests(fakeFetch([["api.open-meteo.com", () => new Response("down", { status: 500 })]]));
  const c = ctx("https://dashboard.example/dashboard/api/twc/v3/wx/observations/current?geocode=37.5,-84.5", {
    path: ["twc", "v3", "wx", "observations", "current"],
  });
  const res = await onRequest(c);
  assert.equal(res.status, 502);
  await Promise.all(c.waits);
  assert.equal(store.size, 0);
});

test("an unknown route is a 404 and is not cached", async () => {
  const store = installCache();
  const c = ctx("https://dashboard.example/dashboard/api/whatever", { path: ["whatever"] });
  const res = await onRequest(c);
  assert.equal(res.status, 404);
  await Promise.all(c.waits);
  assert.equal(store.size, 0);
});
