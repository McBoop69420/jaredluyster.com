// Keyless weather adapter for the dashboard, ported from twc-shim.js (Weatherscan Local XL).
//
// The dashboard's page was written against api.weather.com, which no longer issues keys. This
// answers the handful of endpoints it calls with the same response shapes, backed by free,
// keyless services:
//
//   weather, forecast, UV ......... Open-Meteo
//   severe alerts ................. NWS api.weather.gov (US only)
//   radar frames + tiles .......... RainViewer
//   places, nearby towns .......... a bundled US city list (data/us-cities.json), with
//                                   Nominatim only as a fallback for places far from any city
//   airports ...................... a small embedded table
//
// Anything that can't be sourced comes back as an empty but structurally valid value so the UI
// degrades instead of breaking. Module-scope Maps are per-isolate and best-effort; the shared
// cache is Cloudflare's, applied in api/[[path]].ts.

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const NWS = 'https://api.weather.gov';
const RAINVIEWER = 'https://api.rainviewer.com/public/weather-maps.json';
const UA = 'jaredluyster-dashboard/1.0 (personal dashboard; dashboard.jaredluyster.com)';

// Indirection point for tests.
let fetchImpl = (...args) => globalThis.fetch(...args);
export function __setFetchForTests(mock) { fetchImpl = mock; }
export function __resetFetchForTests() { fetchImpl = (...args) => globalThis.fetch(...args); }

const cache = new Map();
function cached(key, ttlMs, producer) {
  const hit = cache.get(key);
  const now = Date.now();
  // An in-flight entry has no .value yet — hand back the promise FIRST, or a
  // concurrent caller for the same URL gets `undefined` and an empty body.
  if (hit && hit.pending) return hit.pending;
  if (hit && hit.expires > now) return hit.value;
  const pending = Promise.resolve()
    .then(producer)
    .then((value) => {
      cache.set(key, { value, expires: Date.now() + ttlMs });
      return value;
    })
    .catch((err) => {
      cache.delete(key);
      throw err;
    });
  cache.set(key, { pending, expires: now + ttlMs });
  return pending;
}

// Nominatim's usage policy allows 1 request/second. Serialise everything.
let nominatimChain = Promise.resolve();
const nominatimLast = { at: 0 };
function nominatim(path, isReverse) {
  const run = async () => {
    const wait = Math.max(0, 1100 - (Date.now() - nominatimLast.at));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    nominatimLast.at = Date.now();
    const res = await fetchImpl(`${NOMINATIM}${path}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`nominatim ${res.status}`);
    return res.json();
  };
  nominatimChain = nominatimChain.then(run, run);
  return nominatimChain;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// The Weather Company API reports temperatures, humidity, wind and UV as
// whole numbers, and the dashboard prints them as-is. Open-Meteo gives tenths
// (e.g. 42.3), so round anything that stands in for one of those fields.
function int(v) {
  const n = num(v);
  return n === null ? null : Math.round(n);
}

function parseGeocode(v) {
  if (!v) return null;
  const [la, lo] = String(v).split(',');
  const lat = num(la);
  const lon = num(lo);
  return lat === null || lon === null ? null : { lat, lon };
}

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
function cardinal(deg, speed) {
  if (!Number.isFinite(deg) || !speed) return 'CALM';
  return CARDINALS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

// WMO weather code -> the WSI/TWC iconCode the simulator's icon art is built for.
function wmoIcon(code, isDay) {
  const day = isDay !== 0 && isDay !== false;
  const table = {
    0: day ? 32 : 31,
    1: day ? 34 : 33,
    2: day ? 30 : 29,
    3: 26,
    45: 20, 48: 20,
    51: 9, 53: 9, 55: 11,
    56: 8, 57: 8,
    61: 12, 63: 12, 65: 12,
    66: 10, 67: 10,
    71: 13, 73: 14, 75: 16, 77: 14,
    80: day ? 40 : 39,
    81: 11, 82: 12,
    85: day ? 42 : 41,
    86: day ? 42 : 41,
    95: 4, 96: 3, 99: 3,
  };
  return table[code] !== undefined ? table[code] : 26;
}

function wmoPhrase(code, isDay) {
  const day = isDay !== 0 && isDay !== false;
  const table = {
    0: day ? 'Sunny' : 'Clear',
    1: day ? 'Mostly Sunny' : 'Mostly Clear',
    2: 'Partly Cloudy',
    3: 'Cloudy',
    45: 'Fog', 48: 'Fog',
    51: 'Light Drizzle', 53: 'Drizzle', 55: 'Heavy Drizzle',
    56: 'Freezing Drizzle', 57: 'Freezing Drizzle',
    61: 'Light Rain', 63: 'Rain', 65: 'Heavy Rain',
    66: 'Freezing Rain', 67: 'Freezing Rain',
    71: 'Snow Flurries', 73: 'Light Snow', 75: 'Heavy Snow', 77: 'Snow Grains',
    80: 'Light Rain Showers', 81: 'Rain Showers', 82: 'Heavy Rain Showers',
    85: 'Snow Showers', 86: 'Heavy Snow Showers',
    95: 'Thunderstorms', 96: 'Severe Thunderstorms', 99: 'Severe Thunderstorms',
  };
  return table[code] !== undefined ? table[code] : 'Partly Cloudy';
}

function uvWord(uv) {
  if (uv === null || uv === undefined) return '';
  if (uv <= 2) return 'Low';
  if (uv <= 5) return 'Moderate';
  if (uv <= 7) return 'High';
  if (uv <= 10) return 'Very High';
  return 'Extreme';
}
function omUrl(lat, lon, opts = {}) {
  const p = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_speed_10m_max,uv_index_max',
    hourly: 'uv_index,temperature_2m,weather_code,precipitation_probability,is_day',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'auto',
    forecast_days: '6',
  });
  for (const [k, v] of Object.entries(opts)) p.set(k, v);
  return `${OPEN_METEO}?${p.toString()}`;
}

async function openMeteo(lat, lon) {
  const key = `om:${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  return cached(key, 10 * 60 * 1000, async () => {
    const res = await fetchImpl(omUrl(lat, lon), { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`open-meteo ${res.status}`);
    const j = await res.json();
    if (!j || !j.current) throw new Error('open-meteo: empty payload');
    return j;
  });
}

// Build the shape /v3/wx/observations/current returns.
function observationsFrom(om) {
  const c = om.current || {};
  const speed = num(c.wind_speed_10m);
  const hpa = num(c.pressure_msl);
  return {
    wxPhraseLong: wmoPhrase(c.weather_code, c.is_day),
    wxPhraseShort: wmoPhrase(c.weather_code, c.is_day),
    windGust: int(c.wind_gusts_10m),
    relativeHumidity: int(c.relative_humidity_2m),
    iconCode: wmoIcon(c.weather_code, c.is_day),
    pressureAltimeter: hpa === null ? null : Number((hpa * 0.02952998).toFixed(2)),
    pressureMeanSeaLevel: hpa,
    temperature: int(c.temperature_2m),
    temperatureFeelsLike: int(c.apparent_temperature),
    windDirectionCardinal: cardinal(num(c.wind_direction_10m), speed),
    windSpeed: speed === null ? 0 : Math.round(speed),
    validTimeLocal: c.time,
  };
}
// Embedded airport table: enough for the airport slides and IATA lookups.
const AIRPORTS = [
  ['LAX', 33.9422, -118.4036, 'Los Angeles Intl.'],
  ['DEN', 39.8494, -104.6729, 'Denver Intl.'],
  ['DFW', 32.899, -97.0336, 'Dallas/Ft. Worth'],
  ['ORD', 41.9803, -87.909, "Chicago/O'Hare"],
  ['ATL', 33.6324, -84.4333, 'Atlanta Intl.'],
  ['JFK', 40.6446, -73.7797, 'New York/JFK'],
  ['SFO', 37.6191, -122.3816, 'San Francisco Intl.'],
  ['SEA', 47.4484, -122.3086, 'Sea-Tac Intl.'],
  ['LEX', 38.0365, -84.6059, 'Bluegrass Airport'],
  ['CVG', 39.0488, -84.6678, 'Cincinnati/N. Kentucky Intl.'],
  ['SDF', 38.1744, -85.736, 'Louisville Intl.'],
  ['IND', 39.7173, -86.2944, 'Indianapolis Intl.'],
  ['BNA', 36.1263, -86.6774, 'Nashville Intl.'],
  ['CMH', 39.998, -82.8919, 'Columbus Intl.'],
  ['DAY', 39.9024, -84.2194, 'Dayton Intl.'],
  ['STL', 38.7487, -90.37, 'St. Louis/Lambert'],
  ['MCI', 39.2976, -94.7139, 'Kansas City Intl.'],
  ['BOS', 42.3656, -71.0096, 'Boston/Logan'],
  ['LGA', 40.7772, -73.8726, 'New York/LaGuardia'],
  ['EWR', 40.6895, -74.1745, 'Newark Intl.'],
  ['PHL', 39.8744, -75.2424, 'Philadelphia Intl.'],
  ['DCA', 38.8521, -77.0377, 'Washington/National'],
  ['IAD', 38.9531, -77.4565, 'Washington/Dulles'],
  ['CLT', 35.214, -80.9431, 'Charlotte/Douglas'],
  ['RDU', 35.8776, -78.7875, 'Raleigh/Durham'],
  ['MCO', 28.4312, -81.3081, 'Orlando Intl.'],
  ['MIA', 25.7959, -80.287, 'Miami Intl.'],
  ['TPA', 27.9755, -82.5332, 'Tampa Intl.'],
  ['IAH', 29.9844, -95.3414, 'Houston/Bush'],
  ['MSY', 29.9934, -90.258, 'New Orleans Intl.'],
  ['AUS', 30.1975, -97.6664, 'Austin-Bergstrom'],
  ['SAT', 29.5337, -98.4698, 'San Antonio Intl.'],
  ['PHX', 33.4342, -112.0116, 'Phoenix/Sky Harbor'],
  ['LAS', 36.084, -115.1537, 'Las Vegas/McCarran'],
  ['SAN', 32.7338, -117.1933, 'San Diego Intl.'],
  ['OAK', 37.7213, -122.2207, 'Oakland Intl.'],
  ['SJC', 37.3626, -121.929, 'San Jose Intl.'],
  ['SMF', 38.6954, -121.5908, 'Sacramento Intl.'],
  ['PDX', 45.5898, -122.5951, 'Portland Intl.'],
  ['SLC', 40.7884, -111.9778, 'Salt Lake City Intl.'],
  ['MSP', 44.8848, -93.2223, 'Minneapolis/St. Paul'],
  ['DTW', 42.2162, -83.3554, 'Detroit Metro'],
  ['CLE', 41.4117, -81.8498, 'Cleveland/Hopkins'],
  ['PIT', 40.4915, -80.2329, 'Pittsburgh Intl.'],
  ['BWI', 39.1754, -76.6684, 'Baltimore/Washington'],
  ['MDW', 41.786, -87.7524, 'Chicago/Midway'],
  ['HNL', 21.3187, -157.9224, 'Honolulu Intl.'],
  ['ANC', 61.1744, -149.9964, 'Anchorage Intl.'],
];

const AIRPORT_BY_IATA = new Map(AIRPORTS.map((a) => [a[0], a]));
const US_STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico', VI: 'U.S. Virgin Islands', GU: 'Guam',
};

function haversineMi(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function nearbyAirports(lat, lon, n) {
  return AIRPORTS.map((a) => ({ a, d: haversineMi(lat, lon, a[1], a[2]) }))
    .sort((x, y) => x.d - y.d)
    .slice(0, n)
    .map((x) => x.a);
}
/* ------------------------------------------------- precipitation chances */

// Open-Meteo hourly times are local wall-clock strings ("2026-12-14T19:00")
// in the place's own zone; utc_offset_seconds turns them into real instants.
function omHourEpoch(om, localIso) {
  return Date.parse(`${localIso}:00Z`) - (num(om.utc_offset_seconds) || 0) * 1000;
}

function isSnowCode(code) {
  return [71, 73, 75, 77, 85, 86].includes(code);
}

// Highest hourly chance in each calendar day, skipping hours already past.
// Open-Meteo's daily weather code covers the whole calendar day too, so this
// is the chance that matches the 5-day's one-per-day condition and icon.
function dailyPrecipChances(om) {
  const h = om.hourly || {};
  const times = h.time || [];
  const chances = h.precipitation_probability || [];
  const now = Date.now() - 3600 * 1000;
  return ((om.daily && om.daily.time) || []).map((day) => {
    let best = null;
    for (let i = 0; i < times.length; i++) {
      if (!String(times[i]).startsWith(day) || omHourEpoch(om, times[i]) < now) continue;
      const c = num(chances[i]);
      if (c !== null && (best === null || c > best)) best = c;
    }
    return best === null ? null : Math.round(best);
  });
}

// TWC gives each daypart its own precipChance: day 7am-7pm, night 7pm-7am.
// Open-Meteo only has a whole-day maximum, so take the highest hourly chance
// within each daypart, skipping hours already past (so "Today" in the
// afternoon isn't held up by a rainy morning).
function daypartPrecipChances(om, slots) {
  const h = om.hourly || {};
  const times = h.time || [];
  const chances = h.precipitation_probability || [];
  const days = (om.daily && om.daily.time) || [];
  const now = Date.now() - 3600 * 1000;
  const out = [];
  for (let slot = 0; slot < slots; slot++) {
    const day = days[Math.floor(slot / 2)];
    if (!day) {
      out.push(null);
      continue;
    }
    const start = slot % 2 === 0 ? `${day}T07:00` : `${day}T19:00`;
    const startMs = omHourEpoch(om, start);
    const endMs = startMs + 12 * 3600 * 1000;
    let best = null;
    for (let i = 0; i < times.length; i++) {
      const t = omHourEpoch(om, times[i]);
      if (t < startMs || t >= endMs || t < now) continue;
      const c = num(chances[i]);
      if (c !== null && (best === null || c > best)) best = c;
    }
    out.push(best === null ? null : Math.round(best));
  }
  return out;
}

/* --------------------------------------------- route: daily forecast (5 day) */

function daypartNameList(om) {
  const names = [];
  const days = (om.daily && om.daily.time) || [];
  for (let i = 0; i < days.length && names.length < 10; i++) {
    if (i === 0) {
      names.push('Today', 'Tonight');
    } else {
      const d = new Date(`${days[i]}T12:00:00`);
      const wd = isNaN(d) ? '' : d.toLocaleDateString('en-US', { weekday: 'long' });
      names.push(wd, `${wd} Night`);
    }
  }
  while (names.length < 10) names.push('');
  return names;
}

/* ---------------------------------------------------------------- places */

// Local gazetteer of US populated places (GeoNames cities5000), served as a static asset next
// to the page. Keeps "nearby cities" and name lookups instant and offline; the public geocoders
// are rate-limited and slow.
let usCities = null;
let usCitiesLoading = null;
async function loadCities(env) {
  if (usCities) return usCities;
  if (!usCitiesLoading) {
    usCitiesLoading = (async () => {
      try {
        const res = await env.ASSETS.fetch(new URL('/dashboard/data/us-cities.json', env.ORIGIN));
        usCities = res.ok ? await res.json() : [];
      } catch {
        usCities = [];
      }
      return usCities;
    })();
  }
  return usCitiesLoading;
}
export function __setCitiesForTests(list) { usCities = list; }

const placeCache = new Map();
function rememberPlace(lat, lon, info) {
  placeCache.set(`${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`, info);
}

function nominatimToPlace(j) {
  const a = j.address || {};
  const city = a.city || a.town || a.village || a.hamlet || a.suburb || a.county || j.name || '';
  const iso = a['ISO3166-2-lvl4'] || '';
  return {
    displayName: city || j.name || '',
    latitude: Number(j.lat),
    longitude: Number(j.lon),
    adminDistrictCode: iso ? iso.split('-').pop() : '',
    adminDistrict: a.state || '',
    country: a.country_code ? a.country_code.toUpperCase() : '',
  };
}

function cityToPlace(r) {
  return {
    displayName: r.n,
    latitude: r.a,
    longitude: r.b,
    adminDistrictCode: r.s,
    adminDistrict: US_STATES[r.s] || r.s,
    country: 'US',
  };
}

// The nearest listed city within a few miles names the point; Nominatim is only for places
// outside any city (and outside the US, which the list doesn't cover).
const CITY_NAME_RADIUS_MI = 10;
async function reversePlace(env, lat, lon) {
  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (placeCache.has(key)) return placeCache.get(key);
  const cities = await loadCities(env);
  let best = null;
  let bestD = Infinity;
  for (const r of cities) {
    const d = haversineMi(lat, lon, r.a, r.b);
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  if (best && bestD <= CITY_NAME_RADIUS_MI) {
    const place = cityToPlace(best);
    rememberPlace(lat, lon, place);
    return place;
  }
  const j = await nominatim(`/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${lat}&lon=${lon}`);
  const place = nominatimToPlace(j);
  rememberPlace(lat, lon, place);
  if (place.latitude && place.longitude) rememberPlace(place.latitude, place.longitude, place);
  return place;
}

function placePayload(p, extra = {}) {
  return {
    location: {
      displayName: p.displayName,
      latitude: p.latitude,
      longitude: p.longitude,
      adminDistrictCode: p.adminDistrictCode,
      adminDistrict: p.adminDistrict,
      countryCode: p.country,
      ...extra,
    },
  };
}

// Nearest populated places. `excludePrefix` drops the home city and its variants
// (e.g. "Lexington" vs "Lexington-Fayette").
function nearbyPlaces(cities, lat, lon, want, excludePrefix) {
  const skip = (excludePrefix || '').trim().toLowerCase();
  const scored = cities.map((r) => ({ r, d: haversineMi(lat, lon, r.a, r.b) }));
  scored.sort((x, y) => x.d - y.d);
  const out = [];
  const seen = new Set();
  for (const { r, d } of scored) {
    if (out.length >= want) break;
    if (d > 160) break; // nothing sensible within ~160 mi
    if (d < 3) continue; // the home city itself
    const sig = r.n.toLowerCase();
    if (seen.has(sig)) continue;
    if (skip && (sig.startsWith(skip) || skip.startsWith(sig))) continue;
    seen.add(sig);
    out.push(cityToPlace(r));
  }
  return out;
}

/* ----------------------------------------------------------------- routes */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function needGeocode(params) {
  const g = parseGeocode(params.get('geocode'));
  if (!g) throw new HttpError(400, 'geocode required');
  return g;
}

function weekdayName(iso) {
  const dt = new Date(`${iso}T12:00:00`);
  return isNaN(dt) ? '' : dt.toLocaleDateString('en-US', { weekday: 'long' });
}

async function currentObservations(params) {
  const g = needGeocode(params);
  return observationsFrom(await openMeteo(g.lat, g.lon));
}

// aggcommon: one entry per geocode, in order, each wrapped in the product key.
async function aggregateObservations(params) {
  const list = String(params.get('geocodes') || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseGeocode)
    .filter(Boolean);
  if (!list.length) throw new HttpError(400, 'geocodes required');
  return Promise.all(
    list.map(async (g) => {
      try {
        return { 'v3-wx-observations-current': observationsFrom(await openMeteo(g.lat, g.lon)) };
      } catch {
        return { 'v3-wx-observations-current': { iconCode: 44 } };
      }
    }),
  );
}

async function dailyForecast(params) {
  const g = needGeocode(params);
  const om = await openMeteo(g.lat, g.lon);
  const d = om.daily || {};
  const times = d.time || [];
  const names = daypartNameList(om);
  const dayCodes = d.weather_code || [];
  const chances = daypartPrecipChances(om, names.length);

  const build = (isDay) => {
    const daypartName = [];
    const narrative = [];
    const wxPhraseLong = [];
    const iconCode = [];
    const windSpeed = [];
    const precipChance = [];
    const precipType = [];
    for (let slot = 0; slot < names.length; slot++) {
      const di = Math.floor(slot / 2);
      const hi = num((d.temperature_2m_max || [])[di]);
      const lo = num((d.temperature_2m_min || [])[di]);
      const phrase = wmoPhrase(dayCodes[di], isDay);
      daypartName.push(names[slot]);
      wxPhraseLong.push(phrase);
      iconCode.push(wmoIcon(dayCodes[di], isDay));
      windSpeed.push(int((d.wind_speed_10m_max || [])[di]) || 0);
      precipChance.push(chances[slot]);
      precipType.push(isSnowCode(dayCodes[di]) ? 'snow' : 'rain');
      const range = hi !== null && lo !== null ? ` with a high of ${Math.round(hi)} and a low of ${Math.round(lo)}` : '';
      narrative.push(
        slot % 2 === 0 ? `${phrase}${range}.` : `${phrase}${lo !== null ? ` with a low of ${Math.round(lo)}` : ''}.`,
      );
    }
    return { daypartName, narrative, wxPhraseLong, iconCode, windSpeed, precipChance, precipType };
  };

  return {
    dayOfWeek: times.map(weekdayName),
    daypartName: names,
    temperatureMax: (d.temperature_2m_max || []).map((v) => int(v)),
    temperatureMin: (d.temperature_2m_min || []).map((v) => int(v)),
    sunriseTimeLocal: d.sunrise || [],
    sunsetTimeLocal: d.sunset || [],
    uvIndex: (d.uv_index_max || []).map((v) => int(v)),
    // Not in TWC's response: a whole-calendar-day chance (see above).
    precipChance: dailyPrecipChances(om),
    // Nor is this: the sky for each whole day. The dayparts stop a day sooner.
    iconCode: times.map((t, i) => wmoIcon(dayCodes[i], 1)),
    narrative: times.map((t, i) => `${wmoPhrase(dayCodes[i], 1)}.`),
    daypart: [build(1), build(0)],
    validTimeLocal: times,
  };
}

// Same arrays TWC's /v3/wx/forecast/hourly/2day returns, starting at the current hour.
async function hourlyForecast(params) {
  const g = needGeocode(params);
  const om = await openMeteo(g.lat, g.lon);
  const h = om.hourly || {};
  const times = h.time || [];
  const hourAgo = Date.now() - 3600 * 1000;
  let first = times.findIndex((t) => omHourEpoch(om, t) > hourAgo);
  if (first < 0) first = times.length;
  const idx = [];
  for (let i = first; i < times.length && idx.length < 48; i++) idx.push(i);
  const pick = (arr, fn) => idx.map((i) => fn((arr || [])[i], i));
  const codes = h.weather_code || [];
  const isDay = h.is_day || [];
  return {
    validTimeLocal: pick(times, (t) => t),
    validTimeUtc: pick(times, (t) => Math.round(omHourEpoch(om, t) / 1000)),
    dayOfWeek: pick(times, (t) => new Date(`${t}:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })),
    dayOrNight: pick(isDay, (v) => (v === 0 ? 'N' : 'D')),
    temperature: pick(h.temperature_2m, (v) => int(v)),
    iconCode: pick(codes, (c, i) => wmoIcon(c, isDay[i])),
    wxPhraseLong: pick(codes, (c, i) => wmoPhrase(c, isDay[i])),
    precipChance: pick(h.precipitation_probability, (v) => int(v)),
    precipType: pick(codes, (c) => (isSnowCode(c) ? 'snow' : 'rain')),
  };
}

async function locationPoint(env, params) {
  const iataCode = params.get('iataCode');
  const postalKey = params.get('postalKey');
  if (iataCode) {
    const a = AIRPORT_BY_IATA.get(String(iataCode).toUpperCase());
    if (!a) throw new HttpError(404, 'unknown iataCode');
    return {
      location: {
        displayName: a[3],
        latitude: a[1],
        longitude: a[2],
        adminDistrictCode: '',
        adminDistrict: '',
        airportName: a[3],
        iataCode: a[0],
      },
    };
  }
  if (postalKey) {
    const [code, country] = String(postalKey).split(':');
    const j = await nominatim(
      `/search?format=jsonv2&addressdetails=1&limit=1&postalcode=${encodeURIComponent(code)}${
        country ? `&countrycodes=${country.toLowerCase()}` : ''
      }`,
    );
    if (!Array.isArray(j) || !j.length) throw new HttpError(404, 'postal not found');
    return placePayload(nominatimToPlace(j[0]));
  }
  const g = needGeocode(params);
  return placePayload(await reversePlace(env, g.lat, g.lon));
}

async function locationSearch(params) {
  const q = String(params.get('query') || '').trim();
  if (!q) throw new HttpError(400, 'query required');
  const j = await cached(`search:${q.toLowerCase()}`, 24 * 3600 * 1000, () =>
    nominatim(`/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(q)}`),
  );
  const places = (Array.isArray(j) ? j : []).map(nominatimToPlace);
  places.forEach((p) => rememberPlace(p.latitude, p.longitude, p));
  return {
    location: {
      displayName: places.map((p) => p.displayName),
      latitude: places.map((p) => p.latitude),
      longitude: places.map((p) => p.longitude),
      adminDistrictCode: places.map((p) => p.adminDistrictCode),
      adminDistrict: places.map((p) => p.adminDistrict),
    },
  };
}

async function locationNear(env, params) {
  const g = needGeocode(params);
  const product = String(params.get('product') || 'observation');
  if (product === 'airport') {
    const list = nearbyAirports(g.lat, g.lon, 6);
    return {
      location: {
        latitude: list.map((a) => a[1]),
        longitude: list.map((a) => a[2]),
        airportName: list.map((a) => a[3]),
        iataCode: list.map((a) => a[0]),
      },
    };
  }
  const cities = await loadCities(env);
  const main = await reversePlace(env, g.lat, g.lon).catch(() => null);
  const places = nearbyPlaces(cities, g.lat, g.lon, 8, main && main.displayName);
  // Index each place so the client's immediate /location/point follow-ups are cache hits.
  places.forEach((p) => rememberPlace(p.latitude, p.longitude, p));
  return {
    location: {
      latitude: places.map((p) => p.latitude),
      longitude: places.map((p) => p.longitude),
      stationName: places.map((p) => p.displayName),
      displayName: places.map((p) => p.displayName),
      adminDistrictCode: places.map((p) => p.adminDistrictCode),
      adminDistrict: places.map((p) => p.adminDistrict),
    },
  };
}

async function nwsAlerts(lat, lon) {
  const key = `alerts:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
  return cached(key, 5 * 60 * 1000, async () => {
    const res = await fetchImpl(`${NWS}/alerts/active?point=${lat},${lon}`, {
      headers: { 'User-Agent': UA, Accept: 'application/geo+json' },
    });
    if (!res.ok) throw new Error(`nws ${res.status}`);
    const j = await res.json();
    return (j.features || []).map((f) => f.properties || {});
  });
}

async function alertHeadlines(params) {
  const g = needGeocode(params);
  try {
    const alerts = await nwsAlerts(g.lat, g.lon);
    return {
      alerts: alerts.map((a) => ({
        detailKey: a.id,
        eventDescription: a.event,
        severity: a.severity,
        certainty: a.certainty,
        urgency: a.urgency,
        messageType: a.messageType,
        headlineText: a.headline,
      })),
    };
  } catch {
    return { alerts: [] };
  }
}

async function alertDetail(params) {
  const id = String(params.get('alertId') || '');
  if (!id) throw new HttpError(400, 'alertId required');
  const j = await cached(`alert:${id}`, 30 * 60 * 1000, async () => {
    const r = await fetchImpl(`${NWS}/alerts/${encodeURIComponent(id)}`, {
      headers: { 'User-Agent': UA, Accept: 'application/geo+json' },
    });
    if (!r.ok) throw new Error(`nws ${r.status}`);
    return r.json();
  });
  const p = (j && j.properties) || {};
  return {
    alertDetail: {
      eventDescription: p.event,
      texts: [{ description: p.description || p.headline || '' }],
      significance: p.severity || p.certainty,
      messageType: p.messageType || 'Alert',
      headlineText: p.headline || p.event,
      effectiveTimeLocal: p.effective,
      expireTimeLocal: p.expires,
      // `expires` is only when this message goes stale; `ends` is when the weather event is
      // over. An all-zero VTEC end (river floods) means the end isn't known yet.
      endTimeLocal: p.ends || (/-000000T0000Z/.test(p.parameters?.VTEC?.[0] || '') ? null : p.expires),
      areaName: p.areaDesc,
      severity: p.severity,
    },
  };
}

async function uvCurrent(params) {
  const g = needGeocode(params);
  const om = await openMeteo(g.lat, g.lon);
  const hourly = om.hourly || {};
  const times = hourly.time || [];
  const uvs = hourly.uv_index || [];
  const now = Date.now();
  let best = null;
  let bestDelta = Infinity;
  for (let i = 0; i < times.length; i++) {
    const delta = Math.abs(omHourEpoch(om, times[i]) - now);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = i;
    }
  }
  const uv = best === null ? null : num(uvs[best]);
  return { uvIndexCurrent: { uvIndex: uv === null ? 0 : Math.round(uv), uvDesc: uvWord(uv) } };
}

async function uvHourly(params) {
  const g = needGeocode(params);
  const om = await openMeteo(g.lat, g.lon);
  const hourly = om.hourly || {};
  const times = (hourly.time || []).slice(0, 48);
  const uvs = (hourly.uv_index || []).slice(0, 48);
  return {
    uvIndex1hour: {
      fcstValidLocal: times,
      uvIndex: uvs.map((v) => (num(v) === null ? 0 : Math.round(num(v)))),
      uvDesc: uvs.map((v) => uvWord(num(v))),
    },
  };
}

/* ------------------------------------------------------------------ radar */

// RainViewer publishes opaque per-frame paths (e.g. /v2/radar/ae116da3e5d3), not
// timestamp-derived URLs, so keep a ts -> path index built from the manifest.
const rainviewerPaths = new Map(); // epoch ms -> path
let rainviewerLatestPath = null;
let rainviewerHost = 'https://tilecache.rainviewer.com';

async function rainviewer() {
  return cached('rainviewer', 60 * 1000, async () => {
    const r = await fetchImpl(RAINVIEWER, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`rainviewer ${r.status}`);
    const j = await r.json();
    if (j.host) rainviewerHost = j.host;
    const remember = (list) =>
      (list || []).forEach((f) => {
        if (f && f.time && f.path) rainviewerPaths.set(f.time * 1000, f.path);
      });
    remember(j.radar && j.radar.past);
    remember(j.radar && j.radar.nowcast);
    remember(j.satellite && j.satellite.infrared);
    const past = (j.radar && j.radar.past) || [];
    if (past.length) rainviewerLatestPath = past[past.length - 1].path;
    return j;
  });
}

async function radarSeries(params) {
  const filter = String(params.get('filter') || 'twcRadarMosaic');
  try {
    const rv = await rainviewer();
    const past = (rv.radar && rv.radar.past) || [];
    // The client reads ts as epoch milliseconds (it checks for >10 digit values).
    const frames = past.map((f) => ({ ts: f.time * 1000, path: f.path }));
    if (filter === 'sat') return { seriesInfo: { sat: { series: frames } } };
    return { seriesInfo: { twcRadarMosaic: { series: frames } } };
  } catch {
    return { seriesInfo: { twcRadarMosaic: { series: [] }, sat: { series: [] } } };
  }
}

// RainViewer rate-limits tile requests per IP and answers 429 past that. A frame's tiles never
// change (each frame has its own path), so the response is cached hard by Cloudflare in the
// router; this only has to stop asking while RainViewer says to wait.
let rainviewerBlockedUntil = 0;

async function radarTile(params) {
  const ts = String(params.get('ts') || '');
  const m = String(params.get('xyz') || '').match(/^(\d+):(\d+):(\d+)$/);
  if (!m) return new Response('bad xyz', { status: 400 });
  const [, x, y, z] = m;
  // RainViewer serves only a grey "Zoom Level Not Supported" placeholder above z=7.
  if (Number(z) > 7) return new Response(null, { status: 404 });
  try {
    await rainviewer();
    const ms = ts.length > 10 ? Number(ts) : Number(ts) * 1000;
    const known = rainviewerPaths.has(ms);
    const path = rainviewerPaths.get(ms) || rainviewerLatestPath;
    if (!path) return new Response(null, { status: 404 });
    if (Date.now() < rainviewerBlockedUntil) {
      return new Response(null, {
        status: 503,
        headers: { 'Retry-After': String(Math.ceil((rainviewerBlockedUntil - Date.now()) / 1000)) },
      });
    }
    const r = await fetchImpl(`${rainviewerHost}${path}/256/${z}/${x}/${y}/4/1_1.png`, { headers: { 'User-Agent': UA } });
    if (r.status === 429) {
      const retryAfterSec = Number(r.headers.get('retry-after')) || 60;
      rainviewerBlockedUntil = Date.now() + retryAfterSec * 1000;
      return new Response(null, { status: 503, headers: { 'Retry-After': String(retryAfterSec) } });
    }
    if (!r.ok) return new Response(null, { status: 404 });
    return new Response(await r.arrayBuffer(), {
      headers: {
        'Content-Type': r.headers.get('content-type') || 'image/png',
        // Only requested ts values map to a frame path; an unknown ts falls back to the latest
        // frame, so keep that case short-lived.
        'Cache-Control': known ? 'public, max-age=86400, immutable' : 'public, max-age=60',
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}

/* ----------------------------------------------------------------- router */

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

// How long a response may be reused (by Cloudflare's cache, and by the browser) per route.
export const TWC_TTL_SECONDS = {
  '/v3/wx/observations/current': 300,
  '/v3/aggcommon/v3-wx-observations-current': 300,
  '/v3/wx/forecast/daily/5day': 600,
  '/v3/wx/forecast/hourly/2day': 600,
  '/v3/location/point': 86400,
  '/v3/location/search': 86400,
  '/v3/location/near': 86400,
  '/v3/alerts/headlines': 120,
  '/v3/alerts/detail': 600,
  '/v2/indices/uv/current': 600,
  '/v2/indices/uv/hourly/48hour': 600,
  '/v3/TileServer/series/productSet/PPAcore': 60,
};

// `subpath` is what follows /dashboard/api/twc, e.g. "/v3/wx/observations/current". `env` needs
// ASSETS (the Pages static-asset binding) and ORIGIN (a URL on this deployment).
export async function handleTwc(subpath, params, env) {
  try {
    if (subpath.startsWith('/v3/TileServer/tile/')) return await radarTile(params);
    let body;
    switch (subpath) {
      case '/v3/wx/observations/current': body = await currentObservations(params); break;
      case '/v3/aggcommon/v3-wx-observations-current': body = await aggregateObservations(params); break;
      case '/v3/wx/forecast/daily/5day': body = await dailyForecast(params); break;
      case '/v3/wx/forecast/hourly/2day': body = await hourlyForecast(params); break;
      case '/v3/location/point': body = await locationPoint(env, params); break;
      case '/v3/location/search': body = await locationSearch(params); break;
      case '/v3/location/near': body = await locationNear(env, params); break;
      case '/v3/alerts/headlines': body = await alertHeadlines(params); break;
      case '/v3/alerts/detail': body = await alertDetail(params); break;
      case '/v2/indices/uv/current': body = await uvCurrent(params); break;
      case '/v2/indices/uv/hourly/48hour': body = await uvHourly(params); break;
      case '/v3/TileServer/series/productSet/PPAcore': body = await radarSeries(params); break;
      default: return jsonResponse({ error: 'not found' }, 404);
    }
    return jsonResponse(body);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 502;
    return jsonResponse({ error: String((err && err.message) || err) }, status);
  }
}
