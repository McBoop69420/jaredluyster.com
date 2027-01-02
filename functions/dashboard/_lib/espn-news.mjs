// ESPN scoreboards and RSS headlines for the dashboard board, ported from the Express app it
// came from (Weatherscan Local XL). Everything here is plain fetch + parsing so it runs in a
// Pages Function: no filesystem, no Node-only modules. State kept in module scope (rate-limit
// cooldowns, last-good RSS items, MLB details) lasts as long as the isolate does, which is a
// best-effort optimisation only; the HTTP caching lives in index.ts.

import { AI_SECURITY, NAMES_KENTUCKY, TABLETOP_NEWS, TEAM_FEEDS, interleave, pickBig, pickLocal, pickTeams, pickTopics } from './board-news.mjs';

const DEFAULT_FETCH_TIMEOUT_MS = 15 * 1000;
const DEFAULT_FETCH_HEADERS = { 'User-Agent': 'Mozilla/5.0' };

// Indirection point for tests: swap in a fake fetch, then reset.
let fetchImpl = (...args) => globalThis.fetch(...args);
export function __setFetchForTests(mock) { fetchImpl = mock; }
export function __resetFetchForTests() { fetchImpl = (...args) => globalThis.fetch(...args); }

// Upstream feeds occasionally hang instead of failing; the abort timer spans the body read too.
async function fetchUpstreamBody(url, options, consume) {
  const { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, headers, ...fetchOptions } = options || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      ...fetchOptions,
      headers: { ...DEFAULT_FETCH_HEADERS, ...headers },
      signal: controller.signal,
    });
    if (!response.ok) {
      const httpError = new Error(`Request to ${url} failed with HTTP ${response.status}`);
      httpError.status = response.status;
      throw httpError;
    }
    return await consume(response);
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error(`Request to ${url} timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function fetchJson(url, options = {}) {
  return fetchUpstreamBody(url, options, (response) => response.json());
}

function fetchText(url, options = {}) {
  return fetchUpstreamBody(url, options, (response) => response.text());
}

const MLB_FINAL_DETAILS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MLB_FINAL_DETAILS_CACHE_MAX_ENTRIES = 500;
const mlbFinalDetailsCache = new Map();

// Single definition of "not expired", shared by reads and writes so the two
// can't drift apart.
function isMlbCacheEntryFresh(entry, now = Date.now()) {
  return !!entry && (now - entry.fetchedAt) < MLB_FINAL_DETAILS_CACHE_TTL_MS;
}

// Returns the cached details for a key, or null when absent or expired (also
// evicting the expired entry on the way out).
function getMlbFinalDetailsCacheEntry(cacheKey) {
  const entry = mlbFinalDetailsCache.get(cacheKey);
  if (!entry) {
    return null;
  }

  if (!isMlbCacheEntryFresh(entry)) {
    mlbFinalDetailsCache.delete(cacheKey);
    return null;
  }

  return entry.details;
}

// The server runs for days at a time in kiosk setups, so the cache needs
// eviction: drop expired entries on every write and cap total size
// (Map iteration order is insertion order, so the first key is the oldest).
function setMlbFinalDetailsCacheEntry(cacheKey, details) {
  const now = Date.now();

  // Delete first so a re-write moves the key to the newest insertion position;
  // otherwise a freshly refreshed entry would keep its stale spot and be the
  // next cap-eviction victim, and re-writing at capacity would needlessly
  // evict an unrelated entry.
  mlbFinalDetailsCache.delete(cacheKey);

  for (const [key, entry] of mlbFinalDetailsCache) {
    if (!isMlbCacheEntryFresh(entry, now)) {
      mlbFinalDetailsCache.delete(key);
    }
  }

  while (mlbFinalDetailsCache.size >= MLB_FINAL_DETAILS_CACHE_MAX_ENTRIES) {
    mlbFinalDetailsCache.delete(mlbFinalDetailsCache.keys().next().value);
  }

  mlbFinalDetailsCache.set(cacheKey, { details, fetchedAt: now });
}
function parseLocalNewsSourceHints(rawSourceHints) {
  if (!rawSourceHints) {
    return { preferredDomains: [], preferredSourceLabels: [], preferredKeywords: [] };
  }

  try {
    const parsed = JSON.parse(rawSourceHints);
    return {
      preferredDomains: Array.isArray(parsed?.preferredDomains) ? parsed.preferredDomains : [],
      preferredSourceLabels: Array.isArray(parsed?.preferredSourceLabels) ? parsed.preferredSourceLabels : [],
      preferredKeywords: Array.isArray(parsed?.preferredKeywords) ? parsed.preferredKeywords : []
    };
  } catch (_) {
    return { preferredDomains: [], preferredSourceLabels: [], preferredKeywords: [] };
  }
}
function getEasternReferenceDate(offsetDays = 0) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const easternParts = formatter.formatToParts(new Date()).reduce((parts, part) => {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
    return parts;
  }, {});
  const easternDate = new Date(Date.UTC(
    Number(easternParts.year),
    Number(easternParts.month) - 1,
    Number(easternParts.day),
    12,
    0,
    0
  ));

  easternDate.setUTCDate(easternDate.getUTCDate() + offsetDays);

  return easternDate;
}

function formatScoreboardDate(date = new Date()) {
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
}

function getEasternScoreboardDate(offsetDays = 0) {
  return formatScoreboardDate(getEasternReferenceDate(offsetDays));
}

function buildScoreboardUrl(baseUrl, scoreboardDate) {
  return String(baseUrl || '').replace(/dates=\d{8}(?:-\d{8})?/i, `dates=${scoreboardDate}`);
}

// ─── College basketball's top 40 ───
// The polls stop at 25, so the cut uses the NCAA's own NET rankings, which cover
// every Division I team, men and women. The page is a plain HTML table.
const TOP_40 = 40;
const TOP_40_TTL_MS = 3 * 60 * 60 * 1000;
const TOP_40_RETRY_MS = 10 * 60 * 1000;
// NET starts about a month into the season; until then the page still shows
// last season's final table.
const NET_MAX_AGE_MS = 21 * 24 * 60 * 60 * 1000;
const top40Cache = new Map(); // league name -> { isTop40, until }

// ncaa.com's school names that aren't ESPN's, once both are through schoolKey.
const NET_TO_ESPN = {
  'A&M-Corpus Christi': 'Texas A&M-Corpus Christi', 'Alcorn': 'Alcorn State', 'American': 'American University',
  'Ark.-Pine Bluff': 'Arkansas-Pine Bluff', 'Army West Point': 'Army', 'Boston U.': 'Boston University',
  'CSU Bakersfield': 'Cal State Bakersfield', 'CSUN': 'Cal State Northridge', 'Cal St. Fullerton': 'Cal State Fullerton',
  'Central Ark.': 'Central Arkansas', 'Central Conn. St.': 'Central Connecticut', 'Central Mich.': 'Central Michigan',
  'Charleston So.': 'Charleston Southern', 'Col. of Charleston': 'Charleston', 'ETSU': 'East Tennessee State',
  'Eastern Ill.': 'Eastern Illinois', 'Eastern Ky.': 'Eastern Kentucky', 'Eastern Mich.': 'Eastern Michigan',
  'Eastern Wash.': 'Eastern Washington', 'FDU': 'Fairleigh Dickinson', 'FGCU': 'Florida Gulf Coast',
  'FIU': 'Florida International', 'Fla. Atlantic': 'Florida Atlantic', 'Ga. Southern': 'Georgia Southern',
  'IU Indy': 'IU Indianapolis', 'LIU': 'Long Island University', 'LMU (CA)': 'Loyola Marymount',
  'Lamar University': 'Lamar', 'Miami (FL)': 'Miami', 'Middle Tenn.': 'Middle Tennessee',
  'Mississippi Val.': 'Mississippi Valley State', 'N.C. A&T': 'North Carolina A&T', 'N.C. Central': 'North Carolina Central',
  'NIU': 'Northern Illinois', 'North Ala.': 'North Alabama', 'Northern Ariz.': 'Northern Arizona',
  'Northern Colo.': 'Northern Colorado', 'Northern Ky.': 'Northern Kentucky', 'Penn': 'Pennsylvania',
  'Prairie View': 'Prairie View A&M', 'Queens (NC)': 'Queens University', 'SFA': 'Stephen F. Austin',
  'SIUE': 'SIU Edwardsville', "Saint Mary's (CA)": "Saint Mary's", 'South Fla.': 'South Florida',
  'Southeast Mo. St.': 'Southeast Missouri State', 'Southeastern La.': 'SE Louisiana', 'Southern California': 'USC',
  'Southern Ill.': 'Southern Illinois', 'Southern Ind.': 'Southern Indiana', 'Southern U.': 'Southern',
  "St. John's (NY)": "St. John's", 'St. Thomas (MN)': 'St. Thomas', 'UIW': 'Incarnate Word',
  'ULM': 'UL Monroe', 'UMES': 'Maryland Eastern Shore', 'UNCW': 'UNC Wilmington', 'UNI': 'Northern Iowa',
  'USC Upstate': 'South Carolina Upstate', 'UTRGV': 'UT Rio Grande Valley', 'West Ga.': 'West Georgia',
  'Western Caro.': 'Western Carolina', 'Western Ill.': 'Western Illinois', 'Western Ky.': 'Western Kentucky',
  'Western Mich.': 'Western Michigan'
};

function schoolKey(name) {
  return String(name || '').normalize('NFD').toLowerCase()
    .replace(/\bst\.?$/, 'state')
    .replace(/[^a-z0-9]/g, '');
}

// The school names on ncaa.com's NET page in rank order, as ESPN has them.
// Throws when the page has no current table.
export function parseNetRankings(html, now = Date.now()) {
  const through = /Through Games\s+([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(html);
  const date = through ? Date.parse(`${through[1].slice(0, 3)} ${through[2]}, ${through[3]} UTC`) : NaN;
  if (!(now - date < NET_MAX_AGE_MS)) throw new Error('NET rankings are missing or out of date');
  const teams = [];
  for (const [row] of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]));
    const rank = Number(cells[0]);
    if (rank >= 1 && cells[1]) teams.push({ rank, name: NET_TO_ESPN[cells[1]] || cells[1] });
  }
  if (teams.length < TOP_40) throw new Error(`NET rankings had only ${teams.length} teams`);
  return teams;
}

// A test for whether an ESPN team is in the top 40. Without NET it goes by the
// poll: its 25 plus the others receiving votes, which comes to 30 to 40 teams.
// With neither, nobody is, so an outage doesn't put every game on the board.
async function getTop40Test(league) {
  const cached = top40Cache.get(league.name);
  if (cached && Date.now() < cached.until) return cached.isTop40;
  let isTop40;
  let ttl = TOP_40_TTL_MS;
  try {
    const names = new Set(parseNetRankings(await fetchText(league.netUrl))
      .filter(({ rank }) => rank <= TOP_40).map(({ name }) => schoolKey(name)));
    isTop40 = (team) => names.has(schoolKey(team?.location));
  } catch (error) {
    console.log(`${league.name}: ${error.message}; using the poll`);
    ttl = TOP_40_RETRY_MS;
    try {
      const poll = (await fetchJson(league.rankingsUrl)).rankings?.[0];
      const ids = new Set([...(poll?.ranks || []), ...(poll?.others || [])]
        .slice(0, TOP_40).map((entry) => String(entry.team?.id)));
      isTop40 = (team) => ids.has(String(team?.id));
    } catch (pollError) {
      console.log(`${league.name}: ${pollError.message}; no rankings`);
      if (cached) return cached.isTop40;
      return () => false;
    }
  }
  top40Cache.set(league.name, { isTop40, until: Date.now() + ttl });
  return isTop40;
}
export function __resetTop40ForTests() { top40Cache.clear(); }

// Out-of-market packages. ESPN calls these national too, and ESPN+ carries
// nearly every NHL game, so on their own they don't make a game a national one.
const OUT_OF_MARKET = /^(ESPN\+|NBA League Pass|NHL Center Ice)$/i;

function isNationalGame(event) {
  return (event?.competitions?.[0]?.broadcasts || []).some((broadcast) =>
    broadcast.market === 'national' && (broadcast.names || []).some((name) => !OUT_OF_MARKET.test(name)));
}

async function fetchLeagueScoreboardData(league, scoreboardDate, options = {}) {
  const applyDisplayFilters = options.applyDisplayFilters !== false;
  const referenceDate = options.referenceDate || new Date();
  const top40Only = league.top40Only && applyDisplayFilters;
  // ESPN's default college basketball slate is a fraction of the day's games;
  // groups=50 is all of Division I.
  const data = await fetchJson(buildScoreboardUrl(league.url, scoreboardDate) + (top40Only ? '&groups=50&limit=500' : ''));
  const logo = data.leagues && data.leagues[0] && data.leagues[0].logos && data.leagues[0].logos[0] ? data.leagues[0].logos[0].href : null;
  let events = Array.isArray(data?.events) ? data.events : [];
  const total = events.length;
  const logPrefix = applyDisplayFilters ? league.name : `${league.name} (${scoreboardDate})`;

  if (top40Only) {
    // Both teams have to be in the top 40. The NCAA tournament shows in full.
    const isTop40 = await getTop40Test(league);
    events = events.filter((event) => {
      const competitors = event.competitions?.[0]?.competitors || [];
      return (competitors.length === 2 && competitors.every(({ team }) => isTop40(team)))
        || isMarchMadnessEvent(league.name, event);
    });
    console.log(`${logPrefix}: ${total} total, ${events.length} top-40 matchup(s) or NCAA tournament`);
  } else if (league.nationalOnly && applyDisplayFilters) {
    events = events.filter(isNationalGame);
    console.log(`${logPrefix}: ${total} total, ${events.length} on national TV`);
  } else if (league.top25Only && league.rankingsUrl && applyDisplayFilters) {
    let top25Ids = new Set();
    try {
      const rankData = await fetchJson(league.rankingsUrl);
      const poll = rankData.rankings && rankData.rankings[0];
      if (poll && poll.ranks) {
        poll.ranks.slice(0, 25).forEach((rank) => {
          if (rank.team && rank.team.id) {
            top25Ids.add(String(rank.team.id));
          }
        });
      }
    } catch (error) {
      console.log(`${logPrefix}: rankings fetch failed, including all games`);
    }

    if (top25Ids.size > 0) {
      events = events.filter((event) => {
        const competition = event.competitions && event.competitions[0];
        if (!competition) return false;
        return competition.competitors.some((competitor) => competitor.team && top25Ids.has(String(competitor.team.id)))
          || (league.name === 'NCAAF' && event.season?.type === 3);
      });
    }

    console.log(`${logPrefix}: ${total} total, ${events.length} with top-25 team`);
  } else {
    console.log(`${logPrefix}: ${total} event(s)`);
  }

  const hasMarchMadnessSlate = ['NCAAB', 'NCAAW'].includes(league.name)
    && events.some((event) => isMarchMadnessEvent(league.name, event));
  if (applyDisplayFilters && hasMarchMadnessSlate) {
    const supplementalEvents = await fetchSupplementalMarchMadnessEvents(league, scoreboardDate, events);
    if (supplementalEvents.length > 0) {
      events = [...events, ...supplementalEvents];
      console.log(`${logPrefix}: added ${supplementalEvents.length} supplemental March Madness event(s)`);
    }
  }

  if (league.name === 'MLB') {
    await enrichMlbEvents(events, referenceDate);
  }

  return {
    logo,
    seasonType: data.leagues && data.leagues[0] && data.leagues[0].season ? data.leagues[0].season.type || null : null,
    events
  };
}
async function fetchSupplementalMarchMadnessEvents(league, today, existingEvents = []) {
  const start = getEasternScoreboardDate(-7);
  const end = getEasternScoreboardDate(7);
  const seenEventIds = new Set(
    (Array.isArray(existingEvents) ? existingEvents : [])
      .map((event) => String(event?.id || ''))
      .filter(Boolean)
  );

  try {
    const rangeUrl = league.url.replace(`dates=${today}`, `dates=${start}-${end}`);
    const data = await fetchJson(rangeUrl);
    return (Array.isArray(data?.events) ? data.events : []).filter((event) => {
      const eventId = String(event?.id || '');
      if (eventId && seenEventIds.has(eventId)) {
        return false;
      }

      return isMarchMadnessEvent(league.name, event);
    });
  } catch (error) {
    console.log(`${league.name}: supplemental March Madness fetch failed - ${error.message}`);
    return [];
  }
}
function getCompetitionText(event) {
  const competition = event?.competitions?.[0];
  const notes = Array.isArray(competition?.notes) ? competition.notes : [];
  return [
    event?.name,
    ...notes.map((note) => note?.headline || note?.text || '')
  ].filter(Boolean).join(' ');
}

function isMarchMadnessEvent(leagueName, event) {
  if (!['NCAAB', 'NCAAW'].includes(leagueName)) {
    return false;
  }

  const competitionText = getCompetitionText(event);
  // Every round's headline starts "NCAA Men's Basketball Championship". The round
  // alone won't do: conference tournaments, the NIT and the WBIT have those too.
  return /ncaa (men'?s |women'?s )?basketball championship|march madness/i.test(competitionText);
}

function getEasternDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  return parts.reduce((map, part) => {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
    return map;
  }, {});
}

function getMlbStatsScheduleDate(date = new Date()) {
  const { month, day, year } = getEasternDateParts(date);
  return `${month}/${day}/${year}`;
}

function getMlbStatsOfficialDate(date = new Date()) {
  const { year, month, day } = getEasternDateParts(date);
  return `${year}-${month}-${day}`;
}

function getMlbTvUrl(gamePk) {
  const normalizedGamePk = String(gamePk || '').trim();
  if (!/^\d+$/.test(normalizedGamePk)) {
    return '';
  }

  return `https://www.mlb.com/tv/g${normalizedGamePk}`;
}

function getEspnGameTeams(event) {
  const competitors = Array.isArray(event?.competitions?.[0]?.competitors)
    ? event.competitions[0].competitors
    : [];
  const home = competitors.find((competitor) => String(competitor?.homeAway || '').toLowerCase() === 'home');
  const away = competitors.find((competitor) => String(competitor?.homeAway || '').toLowerCase() === 'away');

  return {
    homeAbbreviation: home?.team?.abbreviation || '',
    awayAbbreviation: away?.team?.abbreviation || '',
    homeName: home?.team?.displayName || [home?.team?.location, home?.team?.name].filter(Boolean).join(' '),
    awayName: away?.team?.displayName || [away?.team?.location, away?.team?.name].filter(Boolean).join(' ')
  };
}

function normalizeMlbTeamName(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
}

function findMatchingMlbScheduleGame(event, scheduleGames = []) {
  if (!event || !Array.isArray(scheduleGames) || scheduleGames.length === 0) {
    return null;
  }

  const { homeName, awayName } = getEspnGameTeams(event);
  const normalizedHomeName = normalizeMlbTeamName(homeName);
  const normalizedAwayName = normalizeMlbTeamName(awayName);
  if (!normalizedHomeName || !normalizedAwayName) {
    return null;
  }

  const candidates = scheduleGames.filter((game) => (
    normalizeMlbTeamName(game?.teams?.home?.team?.name) === normalizedHomeName
    && normalizeMlbTeamName(game?.teams?.away?.team?.name) === normalizedAwayName
  ));

  if (candidates.length === 0) {
    return null;
  }

  if (candidates.length === 1) {
    return candidates[0];
  }

  const eventTime = new Date(event?.date || event?.competitions?.[0]?.date || 0).getTime();
  if (!Number.isFinite(eventTime)) {
    return candidates[0];
  }

  return candidates
    .slice()
    .sort((gameA, gameB) => {
      const gameATime = new Date(gameA?.gameDate || 0).getTime();
      const gameBTime = new Date(gameB?.gameDate || 0).getTime();
      return Math.abs(gameATime - eventTime) - Math.abs(gameBTime - eventTime);
    })[0];
}

function extractMlbFinalDetailsFromLiveFeed(feed, teamContext = null, gamePk = null) {
  const decisions = feed?.liveData?.decisions || {};
  const homeAbbreviation = teamContext?.homeAbbreviation || '';
  const awayAbbreviation = teamContext?.awayAbbreviation || '';
  const allPlays = Array.isArray(feed?.liveData?.plays?.allPlays) ? feed.liveData.plays.allPlays : [];
  const homeRunsByHitter = new Map();
  const rbisByHitter = new Map();

  function accumulateBatterStat(statMap, play, count = 1) {
    const batter = play?.matchup?.batter;
    const batterName = batter?.fullName || batter?.name || '';
    if (!batterName) {
      return;
    }

    const parsedCount = Number(count);
    if (!Number.isFinite(parsedCount) || parsedCount <= 0) {
      return;
    }

    const teamAbbreviation = play?.about?.isTopInning ? awayAbbreviation : homeAbbreviation;
    const batterId = batter?.id ? String(batter.id) : batterName;
    const key = `${teamAbbreviation || 'TEAM'}::${batterId}`;
    const existing = statMap.get(key);

    if (existing) {
      existing.count += parsedCount;
      return;
    }

    statMap.set(key, {
      athleteId: batter?.id ? String(batter.id) : '',
      name: batterName,
      teamAbbreviation,
      count: parsedCount
    });
  }

  allPlays.forEach((play) => {
    if (String(play?.result?.eventType || '').toLowerCase() === 'home_run') {
      accumulateBatterStat(homeRunsByHitter, play, 1);
    }

    const rbiCount = Number(play?.result?.rbi);
    if (Number.isFinite(rbiCount) && rbiCount > 0) {
      accumulateBatterStat(rbisByHitter, play, rbiCount);
    }
  });

  const details = {
    gamePk: gamePk || null,
    decisions: {
      winner: decisions?.winner?.fullName ? { name: decisions.winner.fullName } : null,
      loser: decisions?.loser?.fullName ? { name: decisions.loser.fullName } : null,
      save: decisions?.save?.fullName ? { name: decisions.save.fullName } : null
    },
    homeRuns: Array.from(homeRunsByHitter.values()),
    rbis: Array.from(rbisByHitter.values())
  };

  const hasDecision = details.decisions.winner || details.decisions.loser || details.decisions.save;
  return (hasDecision || details.homeRuns.length > 0 || details.rbis.length > 0) ? details : null;
}

function extractMlbFinalDetailsFromEspnSummary(summary) {
  const playerGroups = Array.isArray(summary?.boxscore?.players) ? summary.boxscore.players : [];
  const decisions = {
    winner: null,
    loser: null,
    save: null
  };

  playerGroups.forEach((group) => {
    const pitchingStats = (Array.isArray(group?.statistics) ? group.statistics : []).find((statGroup) => (
      String(statGroup?.type || statGroup?.name || '').toLowerCase() === 'pitching'
    ));
    const athletes = Array.isArray(pitchingStats?.athletes) ? pitchingStats.athletes : [];

    athletes.forEach((entry) => {
      const name = entry?.athlete?.displayName || entry?.athlete?.fullName || entry?.athlete?.shortName || '';
      if (!name) {
        return;
      }

      const decisionText = (Array.isArray(entry?.notes) ? entry.notes : [])
        .map((note) => String(note?.text || '').trim())
        .find((text) => /^[WLS]\b/i.test(text));

      if (!decisionText) {
        return;
      }

      if (/^W\b/i.test(decisionText) && !decisions.winner) {
        decisions.winner = { name };
        return;
      }

      if (/^L\b/i.test(decisionText) && !decisions.loser) {
        decisions.loser = { name };
        return;
      }

      if (/^S\b/i.test(decisionText) && !decisions.save) {
        decisions.save = { name };
      }
    });
  });

  const hasDecision = decisions.winner || decisions.loser || decisions.save;
  return hasDecision ? {
    gamePk: null,
    decisions,
    homeRuns: [],
    rbis: []
  } : null;
}

function mergeMlbFinalDetails(primaryDetails = null, secondaryDetails = null) {
  if (!primaryDetails && !secondaryDetails) {
    return null;
  }

  const merged = {
    gamePk: primaryDetails?.gamePk || secondaryDetails?.gamePk || null,
    decisions: {
      winner: primaryDetails?.decisions?.winner || secondaryDetails?.decisions?.winner || null,
      loser: primaryDetails?.decisions?.loser || secondaryDetails?.decisions?.loser || null,
      save: primaryDetails?.decisions?.save || secondaryDetails?.decisions?.save || null
    },
    homeRuns: Array.isArray(primaryDetails?.homeRuns) && primaryDetails.homeRuns.length > 0
      ? primaryDetails.homeRuns
      : (Array.isArray(secondaryDetails?.homeRuns) ? secondaryDetails.homeRuns : []),
    rbis: Array.isArray(primaryDetails?.rbis) && primaryDetails.rbis.length > 0
      ? primaryDetails.rbis
      : (Array.isArray(secondaryDetails?.rbis) ? secondaryDetails.rbis : [])
  };

  const hasDecision = merged.decisions.winner || merged.decisions.loser || merged.decisions.save;
  return (hasDecision || merged.homeRuns.length > 0 || merged.rbis.length > 0) ? merged : null;
}

async function fetchEspnMlbSummaryDetails(eventId) {
  if (!eventId) {
    return null;
  }

  const cacheKey = `espn:${eventId}`;
  const cached = getMlbFinalDetailsCacheEntry(cacheKey);
  if (cached) {
    return cached;
  }

  const summary = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary?event=${encodeURIComponent(eventId)}`);
  const details = extractMlbFinalDetailsFromEspnSummary(summary);

  if (details) {
    setMlbFinalDetailsCacheEntry(cacheKey, details);
  }

  return details;
}

async function fetchMlbFinalDetails(gamePk, officialDate, teamContext = null) {
  const cacheKey = `${officialDate || 'unknown'}:${gamePk}`;
  const cached = getMlbFinalDetailsCacheEntry(cacheKey);
  if (cached) {
    return cached;
  }

  const feed = await fetchJson(`https://statsapi.mlb.com/api/v1.1/game/${gamePk}/feed/live`);
  const details = extractMlbFinalDetailsFromLiveFeed(feed, teamContext, gamePk);

  if (details) {
    setMlbFinalDetailsCacheEntry(cacheKey, details);
  }

  return details;
}

async function enrichMlbEvents(events = [], referenceDate = new Date()) {
  if (!Array.isArray(events) || events.length === 0) {
    return events;
  }

  let scheduleGames = [];
  const officialDate = getMlbStatsOfficialDate(referenceDate);

  try {
    const statsDate = getMlbStatsScheduleDate(referenceDate);
    const scheduleData = await fetchJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${encodeURIComponent(statsDate)}`);
    scheduleGames = Array.isArray(scheduleData?.dates)
      ? scheduleData.dates.flatMap((dateEntry) => Array.isArray(dateEntry?.games) ? dateEntry.games : [])
      : [];
  } catch (error) {
    console.log(`[MLB] schedule enrich failed - ${error.message}`);
  }

  const mappedEvents = events.map((event) => ({
    event,
    teamContext: getEspnGameTeams(event),
    scheduleGame: findMatchingMlbScheduleGame(event, scheduleGames)
  }));

  mappedEvents.forEach(({ event, scheduleGame }) => {
    if (scheduleGame?.gamePk) {
      event.mlbGamePk = String(scheduleGame.gamePk);
      event.mlbTvUrl = getMlbTvUrl(scheduleGame.gamePk);
    }
  });

  const finalEvents = mappedEvents.filter(({ event }) => String(event?.status?.type?.state || '') === 'post');

  await Promise.all(finalEvents.map(async ({ event, scheduleGame, teamContext }) => {
    try {
      const [espnDetails, statsDetails] = await Promise.all([
        fetchEspnMlbSummaryDetails(event?.id),
        scheduleGame?.gamePk
          ? fetchMlbFinalDetails(scheduleGame.gamePk, scheduleGame.officialDate || officialDate, teamContext)
          : null
      ]);
      const details = mergeMlbFinalDetails(espnDetails, statsDetails);

      if (details) {
        event.baseballFinalDetails = details;
      }
    } catch (error) {
      console.log(`[MLB] final game enrich failed for ${event?.shortName || event?.name || 'game'} - ${error.message}`);
    }
  }));

  return events;
}

// ─── Stale-while-revalidate response cache ──────────────────────────────────
// The kiosk polls these aggregation endpoints continuously. Caching the last
// good payload lets us answer instantly, collapse duplicate concurrent requests
// into a single upstream fan-out, and keep serving the last good data when an
// upstream is momentarily down instead of blanking a panel.

// ─── /sports ───
const OFF_SEASON_RETRY_MS = 6 * 60 * 60 * 1000;
const offSeasonLeagues = new Map(); // league name -> retry-after timestamp

function isLeagueParkedOffSeason(leagueName, now = Date.now()) {
  const retryAt = offSeasonLeagues.get(leagueName);
  if (retryAt === undefined) return false;
  if (now >= retryAt) {
    offSeasonLeagues.delete(leagueName);
    return false;
  }
  return true;
}

export async function produceSports(snapshot) {
  const query = snapshot.query || {};
  const parsedOffset = Number.parseInt(String(query.dateOffset || '0'), 10);
  const dateOffset = Number.isFinite(parsedOffset) ? parsedOffset : 0;
  const scoreboardDate = getEasternScoreboardDate(dateOffset);
  const referenceDate = getEasternReferenceDate(dateOffset);
  const requestedLeagueNames = new Set(
    String(query.leagues || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
  );
  const rawMode = ['1', 'true', 'yes'].includes(String(query.raw || '').trim().toLowerCase());
  const allLeagues = [
    { name: 'NFL',   url: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${scoreboardDate}` },
    // groups=80 is all of FBS; ESPN's default leaves games out. The top-25 cut
    // applies in the regular season only, so every bowl shows.
    { name: 'NCAAF', url: `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=${scoreboardDate}&groups=80&limit=100`, top25Only: true, rankingsUrl: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings' },
    { name: 'NBA',   url: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${scoreboardDate}`, nationalOnly: true },
    { name: 'MLB',   url: `https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard?dates=${scoreboardDate}` },
    { name: 'College Baseball', url: `https://site.api.espn.com/apis/site/v2/sports/baseball/college-baseball/scoreboard?dates=${scoreboardDate}` },
    { name: 'NHL',   url: `https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${scoreboardDate}`, nationalOnly: true },
    { name: 'EPL',       url: `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'La Liga',   url: `https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'Bundesliga',url: `https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'Serie A',   url: `https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'Ligue 1',   url: `https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'UEFA CL',   url: `https://site.api.espn.com/apis/site/v2/sports/soccer/UEFA.CHAMPIONS/scoreboard?dates=${scoreboardDate}` },
    { name: 'World Cup', url: `https://site.api.espn.com/apis/site/v2/sports/soccer/FIFA.WORLD/scoreboard?dates=${scoreboardDate}` },
    { name: 'UEFA EL',   url: `https://site.api.espn.com/apis/site/v2/sports/soccer/UEFA.EUROPA/scoreboard?dates=${scoreboardDate}` },
    { name: 'UEFA Conference League', url: `https://site.api.espn.com/apis/site/v2/sports/soccer/UEFA.EUROPA.CONF/scoreboard?dates=${scoreboardDate}` },
    { name: 'Concacaf Champions Cup', url: `https://site.api.espn.com/apis/site/v2/sports/soccer/concacaf.champions/scoreboard?dates=${scoreboardDate}` },
    { name: 'FA Cup',    url: `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.fa/scoreboard?dates=${scoreboardDate}` },
    { name: 'MLS',       url: `https://site.api.espn.com/apis/site/v2/sports/soccer/usa.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'NWSL',      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/usa.nwsl/scoreboard?dates=${scoreboardDate}` },
    { name: 'USL',       url: `https://site.api.espn.com/apis/site/v2/sports/soccer/USA.USL.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'USL Super League', url: `https://site.api.espn.com/apis/site/v2/sports/soccer/usa.w.usl.1/scoreboard?dates=${scoreboardDate}` },
    { name: 'NCAAB', url: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${scoreboardDate}`, top40Only: true, netUrl: 'https://www.ncaa.com/rankings/basketball-men/d1/ncaa-mens-basketball-net-rankings', rankingsUrl: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/rankings' },
    { name: 'NCAAW', url: `https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/scoreboard?dates=${scoreboardDate}`, top40Only: true, netUrl: 'https://www.ncaa.com/rankings/basketball-women/d1/ncaa-womens-basketball-net-rankings', rankingsUrl: 'https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/rankings' },
    { name: 'College Softball', url: `https://site.api.espn.com/apis/site/v2/sports/softball/college-softball/scoreboard?dates=${scoreboardDate}` },
    { name: 'WNBA',  url: `https://site.api.espn.com/apis/site/v2/sports/basketball/wnba/scoreboard?dates=${scoreboardDate}` },
    { name: 'PWHL',  url: `https://site.api.espn.com/apis/site/v2/sports/hockey/pwhl/scoreboard?dates=${scoreboardDate}` },
    { name: 'WBC',   url: `https://site.api.espn.com/apis/site/v2/sports/baseball/wbc/scoreboard?dates=${scoreboardDate}` },
  ];
  const leagues = requestedLeagueNames.size > 0
    ? allLeagues.filter((league) => requestedLeagueNames.has(league.name))
    : allLeagues;
  // Fetch every league concurrently; sequential fetches made this endpoint
  // take tens of seconds when all ~25 leagues were requested.
  return Promise.all(leagues.map(async (league) => {
    if (isLeagueParkedOffSeason(league.name)) {
      return { league: league.name, events: [] };
    }

    try {
      const payload = await fetchLeagueScoreboardData(league, scoreboardDate, {
        applyDisplayFilters: !rawMode,
        referenceDate
      });
      return {
        league: league.name,
        logo: payload.logo,
        seasonType: payload.seasonType,
        events: payload.events
      };
    } catch (err) {
      if (err && err.status === 400) {
        offSeasonLeagues.set(league.name, Date.now() + OFF_SEASON_RETRY_MS);
        console.log(`${league.name}: no scoreboard available (HTTP 400), skipping for ${OFF_SEASON_RETRY_MS / 3600000}h`);
      } else {
        console.log(`${league.name}: fetch failed - ${err.message}`);
      }
      return { league: league.name, events: [] };
    }
  }));
}

// ─── RSS ───
const GOOGLE_NEWS_TOP_URL = 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en';
const newestFirst = (a, b) => (Date.parse(b.pubDate) || 0) - (Date.parse(a.pubDate) || 0);
function buildGoogleNewsSearchUrl(query) {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
}

// Last good items per feed URL, so a failed fetch shows the previous
// headlines instead of an empty panel. Bounded like the other caches.
const RSS_LAST_GOOD_MAX_ENTRIES = 100;
const rssLastGoodItems = new Map(); // url -> items

function rememberRssItems(url, items) {
  rssLastGoodItems.delete(url);
  rssLastGoodItems.set(url, items);
  while (rssLastGoodItems.size > RSS_LAST_GOOD_MAX_ENTRIES) {
    rssLastGoodItems.delete(rssLastGoodItems.keys().next().value);
  }
}

// When an RSS host answers 429 (Google News does when polled too often), stop
// asking it for a while rather than digging the rate-limit hole deeper.
const RSS_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;
const rssHostCooldownUntil = new Map(); // hostname -> timestamp

// Fetch a set of RSS feeds concurrently. A feed that fails falls back to its
// last good items (or an empty list). `itemsPerFeed` and `transform` may be
// functions of the feed so a single call can mix per-feed limits and
// post-processing (e.g. local news).
async function fetchRssFeeds(feeds, { itemsPerFeed = 8, transform } = {}) {
  const results = {};

  await Promise.all(feeds.map(async (feed) => {
    const hostname = extractHostname(feed.url) || 'unknown';
    try {
      if ((rssHostCooldownUntil.get(hostname) || 0) > Date.now()) {
        throw new Error(`${hostname} is cooling down after a rate limit`);
      }
      const limit = typeof itemsPerFeed === 'function' ? itemsPerFeed(feed) : itemsPerFeed;
      const xml = await fetchText(feed.url);
      const parsed = (feed.parse || parseRSSItems)(xml, limit);
      const items = typeof transform === 'function' ? transform(feed, parsed) : parsed;
      if (items.length > 0) {
        rememberRssItems(feed.url, items);
      }
      results[feed.id] = { name: feed.name, items };
    } catch (e) {
      if (e && e.status === 429) {
        rssHostCooldownUntil.set(hostname, Date.now() + RSS_RATE_LIMIT_COOLDOWN_MS);
        console.log(`[rss] ${hostname} rate-limited us; pausing it for ${RSS_RATE_LIMIT_COOLDOWN_MS / 60000} min`);
      }
      results[feed.id] = { name: feed.name, items: rssLastGoodItems.get(feed.url) || [] };
    }
  }));

  return results;
}

function extractRSSTag(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].trim().replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim() : '';
}

function decodeBasicEntities(str = '') {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (match, code) => {
      const value = Number.parseInt(code, 10);
      if (!Number.isFinite(value) || value < 0 || value > 0x10FFFF) {
        return match;
      }

      try {
        return String.fromCodePoint(value);
      } catch (_) {
        return match;
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => {
      const value = Number.parseInt(code, 16);
      if (!Number.isFinite(value) || value < 0 || value > 0x10FFFF) {
        return match;
      }

      try {
        return String.fromCodePoint(value);
      } catch (_) {
        return match;
      }
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractTagAttribute(xml, tag, attr) {
  const re = new RegExp(`<${tag}[^>]*\\s${attr}=(["'])(.*?)\\1[^>]*>`, 'i');
  const m = xml.match(re);
  return m ? decodeBasicEntities(m[2].trim()) : '';
}

function stripHtml(html = '') {
  return decodeBasicEntities(String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function extractFirstImageUrl(rawItem, descriptionHtml = '') {
  const candidates = [
    extractTagAttribute(rawItem, 'media:content', 'url'),
    extractTagAttribute(rawItem, 'media:thumbnail', 'url'),
    extractTagAttribute(rawItem, 'enclosure', 'url'),
    extractTagAttribute(rawItem, 'img', 'src'),
    extractTagAttribute(descriptionHtml, 'img', 'src'),
  ].filter(Boolean);

  const match = candidates.find((candidate) => /^https?:\/\//i.test(candidate));
  return match || '';
}

function parseRSSItems(xml, max = 8) {
  const items = [];
  // RSS items, or Atom entries (The Verge).
  const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(xml)) !== null && items.length < max) {
    const raw = m[2];
    const descriptionHtml = extractRSSTag(raw, 'description');
    const source = decodeBasicEntities(extractRSSTag(raw, 'source') || extractRSSTag(raw, 'dc:creator') || '');
    items.push({
      title: decodeBasicEntities(extractRSSTag(raw, 'title')),
      description: stripHtml(descriptionHtml).slice(0, 200),
      pubDate: decodeBasicEntities(extractRSSTag(raw, 'pubDate') || extractRSSTag(raw, 'published')),
      source,
      sourceUrl: extractTagAttribute(raw, 'source', 'url'),
      link: decodeBasicEntities(extractRSSTag(raw, 'link')) || extractTagAttribute(raw, 'link', 'href'),
      imageUrl: extractFirstImageUrl(raw, descriptionHtml),
    });
  }
  return items;
}

function normalizeNewsQueryValue(value = '') {
  return decodeBasicEntities(String(value || '')
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
}

function normalizeNewsText(value = '') {
  return normalizeNewsQueryValue(value).toLowerCase();
}

function escapeRegex(value = '') {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractHostname(candidate = '') {
  if (!candidate) {
    return '';
  }

  try {
    return new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase();
  } catch (_) {
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate)
      ? String(candidate).replace(/^www\./i, '').toLowerCase()
      : '';
  }
}

function containsWholeWord(text = '', term = '') {
  const normalizedTerm = String(term || '').trim();
  if (!text || !normalizedTerm) {
    return false;
  }

  return new RegExp(`(^|[^a-z])${escapeRegex(normalizedTerm.toLowerCase())}([^a-z]|$)`, 'i').test(String(text || '').toLowerCase());
}

function containsLocationPair(text = '', city = '', region = '') {
  const normalizedCity = normalizeNewsQueryValue(city);
  const normalizedRegion = normalizeNewsQueryValue(region);
  if (!normalizedCity || !normalizedRegion) {
    return false;
  }

  const cityPattern = escapeRegex(normalizedCity).replace(/\s+/g, '\\s+');
  const regionPattern = escapeRegex(normalizedRegion).replace(/\s+/g, '\\s+');
  return new RegExp(`${cityPattern}(?:\\s*,\\s*|\\s+)${regionPattern}`, 'i').test(String(text || ''));
}

function buildLocalNewsContext({ city = '', state = '', stateFull = '', sourceHints = '' } = {}) {
  const rawCity = normalizeNewsQueryValue(city);
  const cityParts = rawCity.split(',').map((part) => part.trim()).filter(Boolean);
  const normalizedCity = cityParts[0] || rawCity;
  const trailingRegion = cityParts.length > 1 ? cityParts.slice(1).join(' ') : '';

  let normalizedState = normalizeNewsQueryValue(state);
  let normalizedStateFull = normalizeNewsQueryValue(stateFull);

  if (!normalizedState && trailingRegion && /^[A-Za-z]{2}$/.test(trailingRegion)) {
    normalizedState = trailingRegion.toUpperCase();
  } else if (!normalizedStateFull && trailingRegion) {
    normalizedStateFull = trailingRegion;
  }

  if (normalizedState && normalizedState.length > 2 && !normalizedStateFull) {
    normalizedStateFull = normalizedState;
    normalizedState = '';
  }

  normalizedState = /^[A-Za-z]{2}$/.test(normalizedState) ? normalizedState.toUpperCase() : '';

  const hints = parseLocalNewsSourceHints(sourceHints);

  return {
    city: normalizedCity,
    stateCode: normalizedState,
    stateFull: normalizedStateFull,
    preferredDomains: hints.preferredDomains || [],
    preferredSourceLabels: hints.preferredSourceLabels || [],
    preferredKeywords: hints.preferredKeywords || []
  };
}

function buildLocalNewsSearchQuery(context = {}) {
  const city = normalizeNewsQueryValue(context.city);
  if (!city) {
    return '';
  }

  return [
    city,
    context.stateFull || context.stateCode || '',
    'local news',
    // Without a date limit Google ranks by relevance and returns stories that
    // are weeks or months old.
    'when:3d'
  ].filter(Boolean).join(' ');
}

function scoreLocalNewsItem(item = {}, context = {}) {
  const rawText = [item.title, item.description, item.source].filter(Boolean).join(' ');
  const normalizedText = normalizeNewsText(rawText);
  const normalizedTitle = normalizeNewsText(item.title);
  const normalizedSource = normalizeNewsText(item.source);
  const sourceDomain = extractHostname(item.sourceUrl) || extractHostname(item.link);
  const city = normalizeNewsQueryValue(context.city);
  const cityText = normalizeNewsText(city);
  let score = 0;

  if (cityText && normalizedTitle.includes(cityText)) {
    score += 20;
  } else if (cityText && normalizedText.includes(cityText)) {
    score += 10;
  }

  if (city && context.stateCode && containsLocationPair(rawText, city, context.stateCode)) {
    score += 35;
  }

  if (city && context.stateFull && containsLocationPair(rawText, city, context.stateFull)) {
    score += 35;
  }

  if (context.stateFull && containsWholeWord(rawText, context.stateFull)) {
    score += 10;
  }

  if (context.stateCode && containsWholeWord(rawText, context.stateCode)) {
    score += 8;
  }

  if (cityText && normalizedSource.includes(cityText)) {
    score += 25;
  }

  if (containsWholeWord(rawText, 'local')) {
    score += 6;
  }

  if (sourceDomain) {
    const matchedPreferredDomain = context.preferredDomains.some((domain) => sourceDomain === domain || sourceDomain.endsWith(`.${domain}`));
    if (matchedPreferredDomain) {
      score += 70;
    }
  }

  if (context.preferredSourceLabels.some((label) => normalizedSource.includes(normalizeNewsText(label)) || normalizedTitle.includes(normalizeNewsText(label)))) {
    score += 45;
  }

  context.preferredKeywords.forEach((keyword) => {
    if (normalizedText.includes(normalizeNewsText(keyword))) {
      score += 14;
    }
  });

  return score;
}

function selectLocalNewsItems(items = [], context = {}, limit = 8) {
  const scoredItems = (Array.isArray(items) ? items : [])
    .map((item, index) => ({
      item,
      index,
      score: scoreLocalNewsItem(item, context)
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index);
  const preferredItems = scoredItems.filter(({ score }) => score >= 40);
  const candidateItems = preferredItems.length >= Math.min(4, limit) ? preferredItems : scoredItems;

  const selectedItems = [];
  const seenTitles = new Set();
  const sourceCounts = new Map();
  const deferredItems = [];

  for (const { item } of candidateItems) {
    const titleKey = normalizeNewsText(item?.title);
    if (!titleKey || seenTitles.has(titleKey)) {
      continue;
    }

    const sourceKey = normalizeNewsText(item?.source || extractHostname(item?.sourceUrl) || extractHostname(item?.link));
    const sourceCount = sourceKey ? (sourceCounts.get(sourceKey) || 0) : 0;
    if (sourceKey && sourceCount >= 3) {
      deferredItems.push(item);
      continue;
    }

    seenTitles.add(titleKey);
    selectedItems.push(item);

    if (sourceKey) {
      sourceCounts.set(sourceKey, sourceCount + 1);
    }

    if (selectedItems.length >= limit) {
      return selectedItems;
    }
  }

  for (const item of deferredItems) {
    const titleKey = normalizeNewsText(item?.title);
    if (!titleKey || seenTitles.has(titleKey)) {
      continue;
    }

    seenTitles.add(titleKey);
    selectedItems.push(item);

    if (selectedItems.length >= limit) {
      break;
    }
  }

  return selectedItems;
}

// ─── /news ───
// Listings that match a city search but aren't news.
const LOCAL_NEWS_NOISE = /\bobituar(y|ies)\b|\bfuneral (home|service)|\bMaxPreps\b/i;

// The stations' own feeds, by "city, state". They come first: they are fresher
// than a Google News search, which often won't answer Cloudflare's servers.
// Google stands in when they give nothing, and for cities not listed here.
const LOCAL_STATIONS = {
  'lexington, ky': [
    { id: 'lex18', name: 'LEX 18', url: 'https://www.lex18.com/news/covering-kentucky.rss' },
    { id: 'wkyt',  name: 'WKYT',   url: 'https://www.wkyt.com/arc/outboundfeeds/rss/category/news/?outputType=xml' },
    { id: 'fox56', name: 'FOX 56', url: 'https://fox56news.com/news/local/feed/' },
    { id: 'weku',  name: 'WEKU',   url: 'https://www.weku.org/news.rss' },
    { id: 'uknow', name: 'UKNow',  url: 'https://uknow.uky.edu/rss.xml' },
    // `state`: also carries national stories. The ones about Kentucky are local; the rest are national.
    { id: 'wuky',    name: 'WUKY',             url: 'https://www.wuky.org/news.rss', state: true },
    { id: 'kytoday', name: 'Kentucky Today',   url: 'https://www.kentuckytoday.com/search/?f=rss&t=article&l=25&s=start_time&sd=desc', state: true },
    { id: 'lantern', name: 'Kentucky Lantern', url: 'https://kentuckylantern.com/feed/', state: true },
  ],
};

// The headline or the summary says so. A feed's own name, and the "appeared first on"
// line some add under the summary, don't count.
function aboutKentucky(item, outlet) {
  const summary = String(item.description || '').replace(/The post\b.*$/s, '').replaceAll(outlet, '');
  // Any case: datelines are often all capitals.
  return new RegExp(NAMES_KENTUCKY.source, 'i').test(`${item.title} ${summary}`);
}

// Government news, by "city, state", for the board only. Each post stays up two days.
const GOVERNMENT_HOURS = 48;
const LOCAL_GOVERNMENT = {
  'lexington, ky': [
    { id: 'civiclex', name: 'CivicLex', url: 'https://news.civiclex.org/latest/rss/', lexington: true },
    // A web page, not a feed.
    { id: 'lrc', name: 'Kentucky Legislature', url: 'https://apps.legislature.ky.gov/publicservices/pio/release.html', parse: parseLrcReleases },
  ],
};

// The Legislative Research Commission's releases. They are dated but not timed.
export function parseLrcReleases(html, max = 8) {
  const re = /<h2 class="blog-post-title">([\s\S]*?)<\/h2>[\s\S]*?<time datetime="(\d{4}-\d\d-\d\d)"/g;
  return [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(re)].slice(0, max).map(([, title, day]) => ({
    title: decodeBasicEntities(stripHtml(title)).replace(/\s+/g, ' ').trim(),
    pubDate: `${day}T12:00:00Z`,
    dateOnly: true,
  }));
}

async function fetchGovernmentNews(feeds) {
  const results = await fetchRssFeeds(feeds, {
    transform: (feed, items) => items.map((item) => ({
      ...item, source: feed.name, government: true, lexington: Boolean(feed.lexington), state: true, hours: GOVERNMENT_HOURS,
    })),
  });
  // Two apiece, so they don't crowd out the stations.
  return Object.values(results).flatMap((feed) => [...feed.items].sort(newestFirst).slice(0, 2));
}

// Everything recent from each station, split into local and national; the board picks from both.
async function fetchStationNews(stations) {
  const results = await fetchRssFeeds(stations, {
    itemsPerFeed: (feed) => feed.state ? 25 : 40,
    transform: (feed, items) => items
      .filter((item) => !LOCAL_NEWS_NOISE.test(item.title))
      .sort(newestFirst)
      .map((item) => ({ ...item, source: feed.name, state: Boolean(feed.state), national: Boolean(feed.state) && !aboutKentucky(item, feed.name) }))
  });
  const feeds = Object.values(results);
  return {
    local: feeds.map((feed) => feed.items.filter((item) => !item.national)),
    national: feeds.map((feed) => ({ name: feed.name, items: feed.items.filter((item) => item.national) })),
  };
}

// Sources only the board's headlines use (board-news.mjs). A Worker on the free plan gets 50
// fetches a request, and /news makes about 45: take one out before adding another.
const BOARD_FEEDS = [
  { id: 'cbs',       name: 'CBS News',     url: 'https://www.cbsnews.com/latest/rss/main' },
  { id: 'bbc',       name: 'BBC',          url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'abc',       name: 'ABC News',     url: 'https://abcnews.com/abcnews/topstories' },
  { id: 'nbc',       name: 'NBC News',     url: 'https://feeds.nbcnews.com/nbcnews/public/news' },
  { id: 'pbs',       name: 'PBS News',     url: 'https://www.pbs.org/newshour/feeds/rss/headlines' },
  { id: 'hill',      name: 'The Hill',     url: 'https://thehill.com/homenews/feed/' },
  { id: 'aljazeera', name: 'Al Jazeera',   url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { id: 'verge',     name: 'The Verge',    url: 'https://www.theverge.com/rss/index.xml' },
  { id: 'phys',      name: 'Phys.org',     url: 'https://phys.org/rss-feed/breaking/' },
  { id: 'ign',       name: 'IGN',          url: 'https://feeds.feedburner.com/ign/games-all' },
  { id: 'ars',       name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { id: 'bleeping',  name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { id: 'eurogamer', name: 'Eurogamer',    url: 'https://www.eurogamer.net/feed/news' },
  { id: 'wargamer',  name: 'Wargamer',     url: 'https://www.wargamer.com/feed' },
];

// Team pages from news outlets, beside ESPN's. No fan sites: Jared doesn't want them.
const TEAM_SITES = [
  { id: 'bbcliv', label: 'Liverpool', name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/teams/liverpool/rss.xml' },
];

const teamNewsLastGood = new Map(); // "path/id" -> articles

async function fetchTeamNews() {
  return Promise.all(TEAM_FEEDS.map(async (team) => {
    const key = `${team.path}/${team.id}`;
    try {
      const body = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/${team.path}/news?team=${team.id}&limit=6`);
      teamNewsLastGood.set(key, body?.articles || []);
    } catch (error) {
      console.log(`[news] ${key}: ${error.message}`);
    }
    return { team, articles: teamNewsLastGood.get(key) || [] };
  }));
}

export async function produceNews(snapshot) {
  const query = snapshot.query || {};
  const localNewsContext = buildLocalNewsContext({
    city: query.city,
    state: query.state,
    stateFull: query.stateFull,
    sourceHints: query.sourceHints
  });

  const feeds = [
    { id: 'national',   name: 'National Headlines', url: 'https://feeds.npr.org/1001/rss.xml' },
    { id: 'science',    name: 'Science',             url: 'https://feeds.npr.org/1007/rss.xml' },
  ];

  const localName = `${localNewsContext.city} Local News`;
  const googleLocal = {
    id: 'local',
    name: localName,
    url: buildGoogleNewsSearchUrl(buildLocalNewsSearchQuery(localNewsContext)),
  };
  const stations = LOCAL_STATIONS[`${query.city}, ${query.state}`.toLowerCase()];
  if (localNewsContext.city && !stations) feeds.push(googleLocal);

  // NPR's feed can sit for hours on the morning's stories, so national is Google
  // News' top stories, newest first; NPR stands in when Google gives nothing.
  feeds.push({ id: 'top', name: 'National Headlines', url: GOOGLE_NEWS_TOP_URL });

  const options = {
    itemsPerFeed: (feed) => feed.id === 'local' ? 60 : feed.id === 'top' ? 40 : 8,
    transform: (feed, items) => feed.id === 'local'
      // Score picks which stories are local enough; show those newest first.
      ? selectLocalNewsItems(items.filter((item) => !LOCAL_NEWS_NOISE.test(item.title)), localNewsContext, 8)
        .sort(newestFirst)
      : items
  };
  const government = LOCAL_GOVERNMENT[`${query.city}, ${query.state}`.toLowerCase()];
  const [results, stationNews, extra, teamNews, governmentItems] = await Promise.all([
    fetchRssFeeds(feeds, options),
    stations ? fetchStationNews(stations) : { local: [], national: [] },
    fetchRssFeeds([...BOARD_FEEDS, ...TEAM_SITES], { itemsPerFeed: 30 }),
    fetchTeamNews(),
    government ? fetchGovernmentNews(government) : [],
  ]);
  // The latest few from each station, so one that posts a lot doesn't fill the list.
  const stationItems = stationNews.local.flatMap((items) => items.slice(0, 3)).sort(newestFirst).slice(0, 8);
  const topItems = results.top.items;
  const nprItems = results.national.items;
  if (topItems.length) results.national = { name: 'National Headlines', items: [...topItems].sort(newestFirst).slice(0, 8) };
  delete results.top;
  if (stationItems.length) results.local = { name: localName, items: stationItems };
  else if (stations) Object.assign(results, await fetchRssFeeds([googleLocal], options));

  const now = Date.now();
  const localItems = stationItems.length ? stationNews.local.flat() : results.local?.items || [];
  results.board = {
    name: 'Board',
    items: interleave([
      { label: 'Local', items: pickLocal([...localItems, ...governmentItems], now) },
      { label: 'Big news', items: pickBig([
        { name: 'Google', items: topItems },
        { name: 'NPR', items: nprItems },
        { name: 'CBS News', items: extra.cbs.items },
        ...['bbc', 'abc', 'nbc', 'pbs', 'hill', 'aljazeera'].map((id) => extra[id]),
        ...stationNews.national,
      ], now) },
      { label: 'Teams', items: pickTeams(teamNews, now, TEAM_SITES.map((site) => ({ ...site, items: extra[site.id].items }))) },
      { label: 'Tech', items: pickTopics([
        { name: 'Ars Technica', label: 'Tech', items: extra.ars.items, max: 1, only: AI_SECURITY },
        { name: 'The Verge', label: 'Tech', items: extra.verge.items, max: 1, only: AI_SECURITY },
        { name: 'BleepingComputer', label: 'Tech', items: extra.bleeping.items, max: 2, only: AI_SECURITY },
        { name: 'Phys.org', label: 'Science', items: extra.phys.items, max: 1 },
        { name: 'NPR', label: 'Science', items: results.science.items, max: 1 },
        { name: 'Eurogamer', label: 'Games', items: extra.eurogamer.items, max: 2 },
        { name: 'IGN', label: 'Games', items: extra.ign.items, max: 1 },
        { name: 'Wargamer', label: 'Games', items: extra.wargamer.items, max: 1, only: TABLETOP_NEWS },
      ], now) },
    ]),
  };
  return results;
}
