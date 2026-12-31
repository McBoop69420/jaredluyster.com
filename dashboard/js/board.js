// Board: everything on one screen at once, instead of cycling panels.
//
// Served at /board (the same page as /). It uses the same data the slideshow
// does - weatherData (data.js), sportsRawData (dashboard-sports.js) and
// newsData (dashboard-news.js) - and the same radar view (mountRadarView in
// dashboard-weather.js), but lays it out in a fixed grid and only redraws a
// tile when what it shows has changed.

var BOARD_REFRESH_MS = 15 * 1000;
var BOARD_SPORTS_REFRESH_MS = 30 * 1000;
var BOARD_SPORTS_ROTATE_MS = 15 * 1000;
var BOARD_OUTLOOK_ROTATE_MS = 15 * 1000;   // how long each slide in the column stays up
// The layout changes with the time of day: morning from midnight, midday from
// BOARD_MIDDAY_START_HOUR and evening from BOARD_EVENING_START_HOUR. Headlines
// give way to sports as the day goes on. /board?layout=evening (or morning, midday)
// holds one layout, for checking it at any hour.
var BOARD_MIDDAY_START_HOUR = 11;
var BOARD_EVENING_START_HOUR = 18;
var BOARD_TODAY_GAMES_HOUR = 12;    // before this, the board shows yesterday's finals
var BOARD_SPORTS_MAX_PER_LEAGUE = 6;   // the sports tile scrolls, so this only keeps the loop short
var BOARD_SPORTS_SKIP = ['PWHL'];   // leagues the board never shows
// Close late games pinned above the scroll, by layout: the tile is shorter early in the day.
var BOARD_CLOSE_MAX = { morning: 2, midday: 2, evening: 3 };
var BOARD_LAYOUTS = { morning: 1, midday: 1, evening: 1 };   // the layout names
var BOARD_STORY_MS = 12 * 1000;       // how long each headline stays up
var BOARD_NEWS_REFRESH_MS = 5 * 60 * 1000;
var BOARD_SCROLL_PX_PER_SEC = 30;    // how fast the sports tile scrolls
var BOARD_MIN_CHANCE = 20;           // the 5-day shows a chance of rain or snow from here up
var BOARD_HOURLY_REFRESH_MS = 10 * 60 * 1000;

// The page is always the board (the slideshow and the cycling 4-box layout are gone).
function isBoardMode() {
  return true;
}

function boardLayout() {
  const held = new URLSearchParams(window.location.search).get('layout');
  if (held in BOARD_LAYOUTS) return held;
  const hour = new Date().getHours();
  if (hour >= BOARD_EVENING_START_HOUR) return 'evening';
  return hour >= BOARD_MIDDAY_START_HOUR ? 'midday' : 'morning';
}

// Until the afternoon the board shows yesterday's finals, not today's games.
// A held layout (?layout=) previews the morning's content with 'morning'.
function boardShowsYesterday() {
  const held = new URLSearchParams(window.location.search).get('layout');
  if (held in BOARD_LAYOUTS) return held === 'morning';
  return new Date().getHours() < BOARD_TODAY_GAMES_HOUR;
}

function boardEscape(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function boardHas(value) {
  return value !== undefined && value !== null && value !== '' && value !== 'noreport';
}

function boardIcon(code) {
  return boardHas(code) ? `<img class="board-icon" src="images/icons/${boardEscape(code)}.png" alt="">` : '';
}

// ESPN logos are 500px; ask its image combiner for the size shown, so the Pi
// isn't decoding big images (see dashboard-news.js getStoryPhotoUrl).
function boardTeamLogo(url, size) {
  const match = String(url || '').match(/^https:\/\/a\.espncdn\.com(\/i\/teamlogos\/[^?]+\.png)$/);
  if (!match) return url || '';
  return `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(match[1])}&w=${size * 2}&h=${size * 2}`;
}

// Replace a tile's content only when it changed: an unchanged tile isn't
// re-laid-out, and its images aren't decoded again. The data is reloaded in
// place (data.js empties its lists, then refills them), so an empty state
// never replaces content a tile already has.
// An upright phone: the tiles stack in one column (PHONE in board.css).
var BOARD_PHONE = '(max-width: 600px) and (orientation: portrait)';
function boardPhone() {
  return window.matchMedia(BOARD_PHONE).matches;
}

// How far each tile, by the width it was designed at, is zoomed to fill the screen.
var boardWidth = 0;
function fitBoardPhone() {
  const width = document.documentElement.clientWidth;
  // A phone's address bar coming and going changes only the height.
  if (width === boardWidth) return false;
  boardWidth = width;
  [790, 900, 1000, 1130].forEach((design) => {
    document.documentElement.style.setProperty(`--zoom-${design}`, width / design);
  });
  return true;
}

function boardSet(selector, html) {
  const el = document.querySelector(selector);
  if (!el || el.__boardHtml === html) return;
  const empty = html.includes('class="board-empty"');
  if (empty && el.__boardHtml && !el.__boardEmpty) return;
  el.innerHTML = html;
  el.__boardHtml = html;
  el.__boardEmpty = empty;
}

// A tile that scrolls. Its content is drawn once, and when it is taller than the
// tile a second copy follows it, so the loop has no seam. A redraw (a score
// changed) carries on from where the scroll had got to
// instead of jumping back to the top. `fit` runs on the first copy before it
// is cloned, so the copy has the same sizing.
function boardSetScroll(selector, html, gap, fit) {
  const el = document.querySelector(selector);
  if (!el || el.__boardHtml === html) return;
  const empty = html.includes('class="board-empty"');
  if (empty && el.__boardHtml && !el.__boardEmpty) return;
  // Hidden: draw it again next time.
  if (!el.clientHeight) return;
  const old = el.querySelector('.board-track.is-scrolling');
  const offset = old ? -new DOMMatrixReadOnly(getComputedStyle(old).transform).m42 : 0;
  el.classList.add('board-scroll');
  el.innerHTML = `<div class="board-track" style="row-gap:${gap}px"><div class="board-track-copy" style="row-gap:${gap}px">${html}</div></div>`;
  el.__boardHtml = html;
  el.__boardEmpty = empty;
  if (fit) fit();
  const track = el.firstElementChild;
  const copy = track.firstElementChild;
  if (boardPhone() || copy.offsetHeight <= el.clientHeight) return;
  track.appendChild(copy.cloneNode(true));
  const loop = copy.offsetHeight + gap;
  track.style.setProperty('--loop', `${loop}px`);
  track.style.setProperty('--dur', `${loop / BOARD_SCROLL_PX_PER_SEC}s`);
  track.style.setProperty('--delay', `${-(offset % loop) / BOARD_SCROLL_PX_PER_SEC}s`);
  track.classList.add('is-scrolling');
}

// data.js lists an alert, by name, before the rest of it has arrived. Keep what
// has already been seen for the same alert, and leave out one with no name.
var boardAlertText = {};

function boardAlerts() {
  return (weatherData?.alerts?.warnings || []).map((alert) => {
    if (alert.warningdesc) return (boardAlertText[alert.key] = alert);
    return boardAlertText[alert.key] || alert;
  }).filter((alert) => alert.warningtitle);
}

// The alert bar at the foot of the clock: red for warnings, gold for watches,
// advisories and statements. The clock and date shrink to make room for it.
function renderBoardHeader() {
  const warnings = boardAlerts();
  const alert = warnings[0];
  const title = alert ? alert.warningtitle || alert.headline : '';
  const until = alert ? alertEndLabel(alert.endTime) : '';
  const more = warnings.length > 1 ? `+${warnings.length - 1}` : '';
  boardSet('.board-alert', alert
    ? `<span class="board-alert-text">${boardEscape([title, until].filter(Boolean).join(' · '))}</span>` +
      (more ? `<span class="board-alert-more">${more}</span>` : '')
    : '');
  const header = document.querySelector('.board-header');
  header?.classList.toggle('has-alert', !!alert);
  header?.classList.toggle('is-warning', !!alert && /warning/i.test(title));
}

function renderBoardClock() {
  const now = new Date();
  const part = (options) => now.toLocaleDateString('en-US', options);
  boardSet('.board-time', now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).split(/\s/)[0]);
  boardSet('.board-date', `${part({ weekday: 'short' })}<span>${part({ month: 'short', day: 'numeric' })}</span>`);
}

function renderBoardCurrent() {
  const cc = weatherData?.currentConditions || {};
  if (!boardHas(cc.temp)) {
    boardSet('.board-current .board-body', '<div class="board-empty">Loading conditions…</div>');
    return;
  }
  const next = NextExtreme.nextExtreme({
    hour: new Date().getHours(),
    temp: cc.temp,
    high: weatherData?.extendedForecast?.days?.[0]?.high,
    hourly: boardHourly
  });
  const details = [
    ['Feels like', boardHas(cc.feels) ? `${cc.feels}°` : ''],
    ['Humidity', cc.humidity],
    ['Wind', cc.wind],
    ['Pressure', cc.pressure]
  ].filter(([, v]) => boardHas(v));
  // Three characters (100°, -12°) are set smaller, to leave room for the high or low.
  const wide = String(cc.temp).length > 2 ? ' is-wide' : '';
  boardSet('.board-current .board-body', `
    <div class="board-current-main">
      <div class="board-current-temp${wide}">${boardEscape(cc.temp)}°</div>
      ${next ? `<div class="board-current-next is-${next.label.toLowerCase()}"><span>${next.label}</span>${next.temp}°</div>` : ''}
    </div>
    <div class="board-current-cond">${boardIcon(cc.icon)}<span>${boardEscape(cc.cond)}</span></div>
    <dl class="board-current-details">
      ${details.map(([k, v]) => `<div><dt>${k}</dt><dd>${boardEscape(v)}</dd></div>`).join('')}
    </dl>
  `);
}

var boardHourly = null;

function renderBoardHourly() {
  boardSet('.board-hourly .board-body', HourlyChart.hourlyChart(boardHourly) ||
    '<div class="board-empty">Loading hourly forecast…</div>');
}

async function refreshBoardHourly() {
  const city = typeof locationConfig !== 'undefined' ? locationConfig?.mainCity : null;
  if (!city || !boardHas(city.lat) || !boardHas(city.lon)) {
    // The location isn't known yet; try again shortly.
    setTimeout(refreshBoardHourly, 5 * 1000);
    return;
  }
  try {
    const response = await fetch(`${twcBase()}/v3/wx/forecast/hourly/2day?geocode=${city.lat},${city.lon}&format=json&units=e&language=en-US&apiKey=${api_key}`);
    if (response.ok) boardHourly = await response.json();
  } catch (error) {
    console.warn('[Board] hourly forecast refresh failed:', error);
  }
  renderBoardHourly();
  renderBoardCurrent();   // tonight's low comes from the hourly forecast
}

// The five days after today: today is in the tiles above. Weekends and holidays
// (js/holidays.js) are marked. When one of the days is a holiday they all make room
// for its name, so the icons and temperatures stay in line.
function renderBoardForecast() {
  const today = new Date().toLocaleDateString('en-CA');   // 2026-12-26
  const days = (weatherData?.extendedForecast?.outlook || []).filter((d) => d.date > today && boardHas(d.high)).slice(0, 5)
    .map((d) => {
      const date = new Date(`${d.date}T12:00`);
      return { ...d, name: date.toLocaleDateString('en-US', { weekday: 'short' }), weekend: date.getDay() % 6 === 0, holiday: Holidays.holidayName(date) };
    });
  const holidays = days.some((d) => d.holiday);
  const holidayLines = (lines) => {
    // As large as the column allows.
    const size = Math.min(27, Math.floor(138 / Math.max(...lines.map((line) => line.length))));
    return `<div class="board-day-holiday" style="font-size:${size}px">${lines.map(boardEscape).join('<br>')}</div>`;
  };
  boardSet('.board-forecast .board-body', days.length
    ? days.map((d) => `
      <div class="board-day${d.weekend ? ' is-weekend' : ''}${d.holiday ? ' is-holiday' : ''}">
        <div class="board-day-name">${d.name}</div>
        ${holidays ? holidayLines(d.holiday || ['', '']) : ''}
        ${boardIcon(d.icon)}
        <div class="board-day-pop">${Number(d.precip) >= BOARD_MIN_CHANCE ? `${Math.round(d.precip)}%` : ''}</div>
        <div class="board-day-temp">${boardEscape(d.high)}°</div>
        <div class="board-day-temp is-low">${boardEscape(d.low)}°</div>
      </div>`).join('')
    : '<div class="board-empty">Loading forecast…</div>');
}

// The word and bird of the day (js/daily.js). The bird's photos are the
// ones listed for it in js/bird-photos.js, or failing that the one on its Wikipedia
// page, looked up once a day; until they are here, or if they can't be had, the name
// stands alone.
// The Pi may have no Japanese font, so the Japanese word brings its own. Added from
// here so the board never waits for them. It is in the next of these each time it comes
// round: a card of its own (board.css) for each font, all with the shapes that are taught.
var BOARD_KANA_LOOKS = [
  { look: 'curtain', family: "'Noto Sans JP'", weight: 800 },
  { look: 'notebook', family: "'Zen Kurenaido'", weight: 400 },
  { look: 'game', family: "'DotGothic16'", weight: 400 },
  { look: 'poster', family: "'Rampart One'", weight: 400 }
];
var boardKanaTurn = 0;   // which look is up; moves on each time the word has had its turns
document.head.insertAdjacentHTML('beforeend',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@800&family=Zen+Kurenaido&family=DotGothic16&family=Rampart+One&display=swap">' +
  `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kosugi+Maru&text=${encodeURIComponent('そぞ')}&display=swap">`);

var BOARD_BIRD_RETRY_MS = 5 * 60 * 1000;
var boardBird = { name: null, photos: [], askedAt: 0 };
var boardBirdTurn = Math.floor(Math.random() * 1000);   // which photo is up; moves on each time the bird has had its turns

async function fetchBoardBirdPhotos(name) {
  const ask = async (params) => {
    const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', redirects: 1, ...params });
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`);
    return (await response.json()).query.pages;
  };
  let files = (typeof BirdPhotos === 'object' && BirdPhotos[name]) || [];
  if (!files.length) {
    const [page] = await ask({ prop: 'pageimages', piprop: 'name', titles: name });
    if (!page.pageimage) return [];
    files = [page.pageimage];
  }
  const pages = await ask({
    prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 960, iiextmetadatafilter: 'Artist|LicenseShortName',
    titles: files.map((file) => `File:${file}`).join('|')
  });
  // One that has since been deleted or renamed has no imageinfo.
  return pages.filter((page) => page.imageinfo?.[0]?.thumburl).map(({ imageinfo: [info] }) => {
    const about = info.extmetadata || {};
    // The photographer comes as html, often a link.
    const artist = new DOMParser().parseFromString(about.Artist?.value || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
    return {
      url: info.thumburl,
      credit: ['Photo', artist, about.LicenseShortName?.value, 'Wikipedia'].filter(Boolean).join(' · ')
    };
  });
}

function renderBoardDaily() {
  const { word, part, meaning } = Daily.wordOn(new Date());
  // As large as the width allows.
  const fit = (text, most, room) => `style="font-size:${Math.min(most, Math.floor(room / text.length))}px"`;
  boardSet('.board-word .board-body', `
    ${boardTag('Word of the day')}
    <div class="board-word-card">
      <b ${fit(word, 84, 640)}>${boardEscape(word)}</b><i>${part}</i><span>${boardEscape(meaning)}</span>
    </div>`);

  // Each glyph over its own sound, and the word's meaning. All of it at once: this one
  // is for picking up by eye, not a quiz. Only hiragana, never the kanji.
  const japanese = Daily.japaneseOn(new Date());
  const { look, family, weight } = BOARD_KANA_LOOKS[boardKanaTurn % BOARD_KANA_LOOKS.length];
  // Fetched now, while the card is out of sight, so it doesn't change font in view.
  document.fonts?.load(`${weight} 100px ${family}`, japanese.kana).catch(() => {});
  boardSet('.board-japanese .board-body', `
    <div class="board-kana board-kana-${look}" style="--kana:${family};--kana-weight:${weight}"><div class="board-kana-glyphs" style="font-size:${Math.min(134, Math.floor(424 / japanese.kana.length))}px">
      ${Daily.glyphSounds(japanese.kana).map(({ glyphs, sound }) => `<div style="flex-grow:${glyphs.length}"><b lang="ja">${boardEscape(glyphs)}</b><span>${boardEscape(sound)}</span></div>`).join('')}
    </div>
    <span class="board-kana-meaning" ${fit(japanese.meaning, 58, 860)}>${boardEscape(japanese.meaning)}</span></div>`);

  const { name } = Daily.birdOn(new Date());
  if (boardBird.name !== name) boardBird = { name, photos: [], askedAt: 0 };
  if (!boardBird.photos.length && Date.now() - boardBird.askedAt > BOARD_BIRD_RETRY_MS) {
    const bird = boardBird;
    bird.askedAt = Date.now();
    fetchBoardBirdPhotos(name).then((photos) => {
      bird.photos = photos;
      renderBoardDaily();
    }).catch((error) => console.warn('[Board] bird photos failed:', error));
  }
  const photo = boardBird.photos[boardBirdTurn % boardBird.photos.length];
  boardSet('.board-bird .board-body', `
    ${photo ? `<img src="${boardEscape(photo.url)}" alt="">` : ''}
    <div class="board-bird-label"><i>Bird of the day</i><b ${fit(name, 56, 780)}>${boardEscape(name)}</b>${photo ? `<small>${boardEscape(photo.credit)}</small>` : ''}</div>`);
}

// Two places, one set of slides: each goes through all of them in this order. The lower
// one is two or three slides apart from the upper and changes half a turn out of step,
// so they never show the same slide or change together. The radar is in the set only
// while it shows rain or snow.
var BOARD_SLIDES = ['hourly', 'forecast', 'radar', 'word', 'bird', 'japanese'];
var boardRadarUp = false;   // see setBoardDry
function renderBoardOutlook() {
  const slides = BOARD_SLIDES.filter((name) => name !== 'radar' || boardRadarUp);
  const turns = Date.now() / BOARD_OUTLOOK_ROTATE_MS;
  // A phone has the forecasts and the radar up all the time, and one place for the
  // words and the bird.
  const phone = boardPhone();
  const daily = ['word', 'bird', 'japanese'];
  const upper = phone ? daily[Math.floor(turns) % daily.length] : slides[Math.floor(turns) % slides.length];
  const lower = phone ? null : slides[(Math.floor(turns + 0.5) + Math.floor((slides.length - 1) / 2)) % slides.length];
  const shown = phone ? slides.filter((name) => !daily.includes(name) || name === upper) : [upper, lower];
  // The bird's next photo and the Japanese word's next look go in as each leaves the
  // upper place, so they have loaded by the next turn, and both places show the same
  // one each time through.
  const left = [];
  BOARD_SLIDES.forEach((name) => {
    const slide = document.querySelector(`.board-${name}`);
    if (!slide.hidden && !slide.classList.contains('is-lower') && name !== upper) left.push(name);
    slide.hidden = !shown.includes(name);
    slide.classList.toggle('is-lower', name === lower);
  });
  if (left.includes('bird')) boardBirdTurn++;
  if (left.includes('japanese')) boardKanaTurn++;
  if (left.includes('bird') || left.includes('japanese')) renderBoardDaily();
}

// Followed teams' leagues, fetched unfiltered: the main feed keeps only top-25
// college games, which can leave out a followed team. Yesterday's is for the
// morning.
var boardFollowedData = { today: [], yesterday: [], yesterdayMain: [] };

function boardIsFollowed(event, leagueName, followed) {
  const competitors = event?.competitions?.[0]?.competitors || [];
  return followed.some((team) => (team.league || 'MLB') === leagueName &&
    competitors.some((c) => isMatchingTeam(c.team, team)));
}

// Long names don't fit beside the time.
var BOARD_CHANNEL_SHORT = {
  'SEC Network': 'SECN',
  'ACC Network': 'ACCN',
  'Big Ten Network': 'BTN',
  'CBS Sports Network': 'CBSSN',
  'NFL Network': 'NFLN',
  'NHL Network': 'NHLN',
  'MLB Network': 'MLBN'
};

function boardChannel(competition) {
  // National broadcasts only: another market's local channel is no use here.
  const name = (competition?.broadcasts || []).find((b) => b.market === 'national')?.names?.[0] || '';
  return BOARD_CHANNEL_SHORT[name] || name;
}

// A game on one line: a black strip with the teams' torn bars either side of
// the scoreboard, and a paper stub with the status and channel.
function boardGameRow(event, isClose) {
  const competition = event?.competitions?.[0];
  const competitors = competition?.competitors || [];
  const away = competitors.find((c) => c.homeAway === 'away');
  const home = competitors.find((c) => c.homeAway === 'home');
  if (!away || !home) return '';
  const state = event?.status?.type?.state || '';
  const decided = state === 'post' && (away.winner || home.winner);
  // Both scores take the same number of dot-matrix slots, so the signs match.
  const slots = Math.max(2, ...[away, home].map((c) => String(c.score ?? '').trim().length));
  const logo = (c) => `<span class="board-strip-logo">${c.team?.logo ? `<img src="${boardEscape(boardTeamLogo(c.team.logo, 60))}" alt="">` : ''}</span>`;
  const bar = (c, side) => {
    const rank = c.curatedRank?.current;
    // Records only before the game; once it starts the score is what matters.
    const record = state === 'pre' ? ((c.records || []).find((r) => r.type === 'total') || c.records?.[0])?.summary : '';
    const color = Scoreboard.teamColor(c.team);
    const name = `<b>${boardEscape(c.team?.abbreviation || c.team?.shortDisplayName || '')}${rank >= 1 && rank <= 25 ? `<sup>${boardEscape(rank)}</sup>` : ''}</b>`;
    const small = record ? `<small>${boardEscape(record)}</small>` : '';
    return `<span class="board-strip-bar is-${side}" style="--tc:${color};--tk:${Scoreboard.inkOn(color)}">${side === 'away' ? name + small : small + name}</span>`;
  };
  const score = (c) => {
    const value = String(c.score ?? '').trim();
    return state !== 'pre' && /^\d+$/.test(value)
      ? `<span class="board-strip-well${decided && !c.winner ? ' is-loser' : ''}">${Scoreboard.ledSvg(value, slots)}</span>` : '';
  };
  const { kind, status, note } = GameStub.stub(event, boardChannel(competition));
  return `
    <div class="board-strip is-${kind}${isClose ? ' is-close' : ''}${slots > 2 ? ' is-wide' : ''}">
      ${logo(away)}${bar(away, 'away')}${score(away)}${score(home)}${bar(home, 'home')}${logo(home)}
      <span class="board-strip-stub"><span class="board-strip-status">${boardEscape(status)}</span>${note ? `<span class="board-strip-note">${boardEscape(note)}</span>` : ''}</span>
    </div>`;
}

// Which games, by time of day:
//   before noon - yesterday's finals only, followed teams first, every league
//   midday  - followed teams first, then live and upcoming games
//   evening - live games, then finals, then what's still to come
function boardSportsGroups(layout) {
  const followed = getFollowedTeams().filter((team) => !BOARD_SPORTS_SKIP.includes(team.league));
  const today = new Date().toDateString();
  const state = (event) => event?.status?.type?.state;
  const isToday = (event) => state(event) === 'in' || state(event) === 'pre' ||
    (state(event) === 'post' && new Date(event.date).toDateString() === today);
  const byDate = (a, b) => new Date(a.date) - new Date(b.date);
  // The followed leagues' unfiltered games win over the main feed's copy.
  const leagues = sportsRawData.filter((l) => !BOARD_SPORTS_SKIP.includes(l.league)).map((league) => {
    const full = boardFollowedData.today.find((l) => l.league === league.league);
    const mine = (full?.events || []).filter((e) => isToday(e) && boardIsFollowed(e, league.league, followed));
    const ids = new Set(mine.map((e) => e.id));
    const others = (league.events || []).filter((e) => isToday(e) && !ids.has(e.id));
    return {
      league: league.league,
      events: mine.concat(others),
      isMine: (e) => boardIsFollowed(e, league.league, followed)
    };
  });

  // Yesterday's finals, every league, followed teams first. The followed
  // leagues' unfiltered games win over the main feed's copy.
  if (boardShowsYesterday()) {
    const isFinal = (e) => state(e) === 'post';
    return sportsRawData.filter((l) => !BOARD_SPORTS_SKIP.includes(l.league)).map((league) => {
      const full = boardFollowedData.yesterday.find((l) => l.league === league.league);
      const main = boardFollowedData.yesterdayMain.find((l) => l.league === league.league);
      const mine = (e) => boardIsFollowed(e, league.league, followed);
      const events = (full?.events || []).filter((e) => isFinal(e) && mine(e));
      const ids = new Set(events.map((e) => e.id));
      const games = events.concat((main?.events || []).filter((e) => isFinal(e) && !ids.has(e.id)))
        .sort((a, b) => mine(b) - mine(a) || byDate(a, b));
      return { league: league.league, games };
    });
  }

  const rank = layout === 'evening' ? { in: 0, post: 1, pre: 2 } : { in: 0, pre: 1, post: 2 };
  return leagues.map((l) => {
    let events = l.events;
    // At midday only followed teams' finals are shown.
    if (layout === 'midday') events = events.filter((e) => state(e) !== 'post' || l.isMine(e));
    const mineFirst = (a, b) => l.isMine(b) - l.isMine(a);
    const byState = (a, b) => rank[state(a)] - rank[state(b)];
    const games = events.slice().sort(layout === 'evening'
      ? (a, b) => byState(a, b) || mineFirst(a, b) || byDate(a, b)
      : (a, b) => mineFirst(a, b) || byState(a, b) || byDate(a, b));
    return { league: l.league, games };
  });
}

// Every live game that is late and close, from all the board has fetched. A
// game that runs past midnight is only in yesterday's lists. The followed lists
// are unfiltered, so in the leagues the main feed cuts down (top-40 matchups,
// national games) only the followed teams' own games count from those.
var BOARD_CUT_LEAGUES = ['NCAAB', 'NCAAW', 'NBA', 'NHL'];
function boardCloseGames() {
  const followed = getFollowedTeams();
  const unfiltered = [boardFollowedData.today, boardFollowedData.yesterday];
  const lists = [boardFollowedData.today, sportsRawData, boardFollowedData.yesterday, boardFollowedData.yesterdayMain];
  return CloseGames.pick(lists.flatMap((list) => (list || [])
    .filter((l) => !BOARD_SPORTS_SKIP.includes(l.league))
    .flatMap((l) => (l.events || [])
      .map((event) => ({ event, league: l.league, mine: boardIsFollowed(event, l.league, followed) }))
      .filter((g) => g.mine || !unfiltered.includes(list) || !BOARD_CUT_LEAGUES.includes(g.league)))));
}

// The strip is only there when something is close. Returns the games it shows,
// so the scrolling list below can leave them out.
function renderBoardClose() {
  const all = boardCloseGames();
  const shown = all.slice(0, BOARD_CLOSE_MAX[boardLayout()]);
  const more = all.length - shown.length;
  boardSet('.board-close', shown.length
    ? `<h3>${boardTag('Turn it on')}${more ? `<small>+${more} more below</small>` : ''}</h3>${shown.map((g) => boardGameRow(g.event, true)).join('')}`
    : '');
  fitBoardStrips('.board-close');
  return new Set(shown.map((g) => g.event.id));
}

function renderBoardSports() {
  if (!Array.isArray(sportsRawData) || sportsRawData.length === 0) {
    boardSetScroll('.board-sports .board-body', '<div class="board-empty">Loading sports…</div>', 18);
    return;
  }
  // Every league with games, one after another under its name. The tile scrolls
  // through them (see boardSetScroll).
  const pinned = renderBoardClose();
  const groups = boardSportsGroups(boardLayout())
    .map((group) => ({ ...group, games: group.games.filter((e) => !pinned.has(e.id)) }))
    .filter((group) => group.games.length);
  const html = groups.map((group) =>
    boardTag(group.league) +
    group.games.slice(0, BOARD_SPORTS_MAX_PER_LEAGUE).map((event) => boardGameRow(event)).join('')
  ).join('');
  const none = pinned.size ? '' : boardShowsYesterday() ? 'No finals from yesterday' : 'No games today';
  boardSetScroll('.board-sports .board-body', html || (none
    // Not "board-empty" when a game is pinned, or boardSetScroll would keep the old list.
    ? `<div class="board-empty">${none}</div>`
    : '<div></div>'),
  13, () => fitBoardStrips('.board-sports .board-body'));
  boardPinTag('.board-sports', 'Sports');
}

function boardTag(name) {
  return `<div class="board-tag"><span>${boardEscape(name)}</span></div>`;
}

// The sticker over a scrolling tile. It names the section on screen until the
// next section's own sticker scrolls up to it, then moves up and out ahead of
// it. The stickers are a strip in the h2, animated in step with the scroll.
function boardPinTag(tile, fallback) {
  const slot = document.querySelector(`${tile} > .board-pin`);
  const track = document.querySelector(`${tile} .board-track`);
  // Hidden: draw it when it is back.
  if (!slot || !slot.clientHeight) return;
  // A tile that was hidden starts its scroll over, as a new animation.
  const scroll = track?.getAnimations()[0];
  const key = scroll || track;
  if (slot.__key === key && slot.firstElementChild) return;
  slot.__key = key;
  const copy = track?.firstElementChild;
  const heads = copy ? [...copy.querySelectorAll('.board-tag')] : [];
  const names = heads.map((head) => head.textContent);
  if (!track?.classList.contains('is-scrolling') || !heads.length) {
    slot.innerHTML = boardTag(names[0] || fallback);
    return;
  }
  // The first section again at the end, for where the loop comes round.
  slot.innerHTML = `<div>${[...names, names[0]].map(boardTag).join('')}</div>`;
  const loop = parseFloat(track.style.getPropertyValue('--loop'));
  const height = slot.clientHeight;
  const tops = heads.map((head) => head.offsetTop - heads[0].offsetTop).concat(loop);
  const at = (scrolled, index) => ({ offset: scrolled / loop, transform: `translateY(${-index * height}px)` });
  const frames = [at(0, 0)];
  for (let i = 1; i < tops.length; i++) frames.push(at(tops[i] - height, i - 1), at(tops[i], i));
  const push = slot.firstElementChild.animate(frames, {
    duration: parseFloat(track.style.getPropertyValue('--dur')) * 1000,
    delay: parseFloat(track.style.getPropertyValue('--delay')) * 1000,
    iterations: Infinity
  });
  scroll?.ready.then(() => { push.startTime = scroll.startTime; }).catch(() => {});
}

// A team's bar has to hold its abbreviation, rank and record, and the stub its
// status and channel. When a bar is too full the record goes first; then the
// type shrinks until it fits.
function fitBoardStrips(where) {
  document.querySelectorAll(`${where} :is(.board-strip-bar, .board-strip-status, .board-strip-note)`).forEach((el) => {
    const over = () => el.scrollWidth > el.clientWidth + 1;
    if (!over()) return;
    const record = el.querySelector('small');
    if (record) record.style.display = 'none';
    const full = parseFloat(getComputedStyle(el).fontSize);
    for (let size = 95; over() && size >= 60; size -= 5) el.style.fontSize = `${full * size / 100}px`;
  });
}

// The tiny world (js/tiny-world.js): what it shows is worked out from the
// board's weather and hourly forecast, and redrawn a few times
// a second. /board?world=day,rainsoon holds a look, for checking it.
var BOARD_WORLD_FRAME_MS = 125;
var boardWorld = { frame: 0, snow: null };

function renderBoardWorld() {
  const canvas = document.querySelector('.board-world canvas');
  if (!canvas) return;
  const cc = weatherData?.currentConditions || {};
  const s = TinyWorld.scene({
    date: new Date(),
    // Icon 44 is data.js's "no report".
    icon: boardHas(cc.temp) ? cc.icon : null,
    temp: cc.temp,
    wind: cc.windspeed,
    hourly: boardHourly,
    sunrise: weatherData?.almanac?.sunrisetoday,
    sunset: weatherData?.almanac?.sunsettoday,
    force: (new URLSearchParams(window.location.search).get('world') || '').split(',')
  });
  // Snow builds up over a few minutes while it falls, and melts when it warms.
  if (boardWorld.snow === null) boardWorld.snow = s.weather === 'snow' ? 3 : 0;
  if (s.weather === 'snow') boardWorld.snow = Math.min(5, Math.max(1, boardWorld.snow) + 0.002);
  else if (s.thaw) boardWorld.snow = Math.max(0, boardWorld.snow - 0.002);
  TinyWorld.draw(canvas.getContext('2d'), s, boardWorld.frame++, boardWorld.snow, TinyWorld.WIDE);
}

function boardNewsTime(pubDate) {
  const date = new Date(pubDate);
  if (Number.isNaN(date.getTime())) return '';
  // A bare time would make yesterday's story look like today's.
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return date.toDateString() === yesterday.toDateString()
    ? 'Yesterday'
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// The alert's own wording, at the top of the headlines tile. Headlines keep the
// room that is left; in the evening, when the tile is short, the statement takes
// all of it. Text too long at the smallest size is shown a screenful at a time,
// and several alerts take turns.
function renderBoardStatement() {
  const news = document.querySelector('.board-news');
  const box = news?.querySelector('.board-statement-text');
  if (!box) return;
  const alerts = boardAlerts().filter((a) => a.warningdesc);
  news.classList.toggle('has-statement', alerts.length > 0);
  news.classList.toggle('statement-only', alerts.length > 0 && boardLayout() === 'evening' && !boardPhone());
  if (!alerts.length) return;
  const turn = Math.floor(Date.now() / BOARD_SPORTS_ROTATE_MS);
  const alert = alerts[turn % alerts.length];
  const title = alert.warningtitle || alert.headline || 'Weather Alert';
  news.classList.toggle('is-warning', /warning/i.test(title));
  boardSet('.board-statement h2', boardEscape(title));
  // The Weather Service wraps its text by hand; only blank lines are breaks.
  boardSet('.board-statement-text', String(alert.warningdesc).split(/\n\s*\n/)
    .map((p) => `<p>${boardEscape(p.replace(/\s+/g, ' ').trim())}</p>`).join(''));

  // A phone's page scrolls, so the whole statement is up at once.
  if (boardPhone()) {
    box.style.cssText = 'font-size:32px;line-height:42px';
    return;
  }

  const room = Math.floor(news.clientHeight * (boardLayout() === 'evening' ? 1 : 0.5)) - 130;
  let size = 40;
  let line = 0;
  box.style.maxHeight = 'none';
  for (; size >= 30; size -= 2) {
    line = Math.round(size * 1.3);
    box.style.fontSize = `${size}px`;
    box.style.lineHeight = `${line}px`;
    if (box.scrollHeight <= room || size === 30) break;
  }
  // A whole number of lines, so no line is cut through.
  const page = Math.floor(room / line) * line;
  box.style.maxHeight = `${page}px`;
  const pages = Math.max(1, Math.ceil(box.scrollHeight / page));
  box.style.setProperty('--tail', `${pages * page - Math.min(box.scrollHeight, pages * page)}px`);
  box.scrollTop = (Math.floor(turn / alerts.length) % pages) * page;
}

// The headlines tile shows one story at a time, in full, in the largest type it fits.
// The server picks and orders the stories (functions/dashboard/_lib/board-news.mjs).
var boardStories = [];
var boardStoryIndex = 0;

function boardStoryKey(story) {
  return story ? `${story.label}|${story.title}` : '';
}

function renderBoardNews() {
  const stories = (typeof newsData !== 'undefined' && newsData?.board?.items) || [];
  // A failed refresh keeps the stories already up. A new list carries on from the story showing.
  if (stories.length && stories !== boardStories) {
    const showing = boardStoryKey(boardStories[boardStoryIndex]);
    const at = stories.findIndex((story) => boardStoryKey(story) === showing);
    boardStoryIndex = at >= 0 ? at : boardStoryIndex % stories.length;
    boardStories = stories;
  }
  drawBoardStory();
}

function nextBoardStory() {
  if (!boardStories.length) return;
  boardStoryIndex = (boardStoryIndex + 1) % boardStories.length;
  drawBoardStory();
}

function drawBoardStory() {
  const body = document.querySelector('.board-news .board-body');
  // Hidden (an alert statement covers the headlines): draw it when it is back.
  if (!body || !body.clientHeight) return;
  const story = boardStories[boardStoryIndex];
  if (!story) {
    boardSet('.board-news .board-body', '<div class="board-empty">Loading news…</div>');
    return;
  }
  boardSet('.board-news .board-pin', boardTag(story.label));
  boardSet('.board-news .board-body', `
    <div class="board-story"><div class="board-story-paper">
      <div class="board-story-meta"><b>${boardEscape(story.source)}</b><span>${boardEscape(boardNewsTime(story.pubDate))}</span></div>
      <div class="board-story-title">${boardEscape(story.title)}</div>
    </div></div>`);
  fitBoardStory(body);
}

// The room changes with the layout and with an alert above, so it is measured every time.
function fitBoardStory(body) {
  const story = body.querySelector('.board-story');
  const title = body.querySelector('.board-story-title');
  const style = getComputedStyle(body);
  const room = body.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  for (let size = boardPhone() ? 54 : 84; size >= 28; size -= 2) {
    title.style.fontSize = `${size}px`;
    if (story.offsetHeight <= room && title.scrollWidth <= title.clientWidth) break;
  }
}

function renderBoard() {
  const board = document.getElementById('board');
  if (board) board.dataset.layout = boardLayout();
  [
    renderBoardHeader,
    renderBoardCurrent,
    renderBoardHourly,
    renderBoardForecast,
    renderBoardDaily,
    renderBoardSports,
    renderBoardStatement,
    renderBoardNews
  ].forEach((render) => {
    try {
      render();
    } catch (error) {
      console.error('[Board] tile failed to render:', error);
    }
  });
}

async function refreshBoardSports() {
  try {
    sportsRawData = await fetchSportsData();
    const leagues = [...new Set(getFollowedTeams().map((team) => team.league || 'MLB'))];
    boardFollowedData.today = await fetchSportsData({ leagues, raw: true });
    if (boardShowsYesterday()) {
      boardFollowedData.yesterday = await fetchSportsData({ leagues, raw: true, dateOffset: -1 });
      boardFollowedData.yesterdayMain = await fetchSportsData({ dateOffset: -1 });
    } else {
      boardFollowedData.yesterday = [];
      boardFollowedData.yesterdayMain = [];
    }
  } catch (error) {
    console.warn('[Board] sports refresh failed:', error);
  }
  renderBoardSports();
}

async function refreshBoardNews() {
  await fetchNewsData();
  renderBoardNews();
}

// With no rain or snow on the radar it has no turn among the forecasts. It still plays
// unseen, so it is back with the first frame that shows some. /board?radar=off (or on)
// holds it.
function setBoardDry(dry) {
  const held = new URLSearchParams(window.location.search).get('radar');
  if (held === 'on' || held === 'off') dry = held === 'off';
  if (boardRadarUp === !dry) return;
  boardRadarUp = !dry;
  renderBoardOutlook();
}

// The scroll loops are measured in the board's font: draw them again once it is in.
function redrawBoardScrolls() {
  document.querySelectorAll('.board-scroll').forEach((el) => { el.__boardHtml = null; });
  renderBoard();
}

function initBoard() {
  document.body.classList.add('board-mode');
  // Only the local radar is on the board; don't draw the regional frames.
  // Wait for the map art so the radar mounts with it (without it the view has no basemap).
  Promise.resolve(buildDashboardRadarArt()).then(() => {
    mountRadarView(document.querySelector('.board-radar'), 'local', 'images/skeletons/forecast/radar-doppler.png', setBoardDry);
  });

  fitBoardPhone();
  // Turning the phone changes which layout is up: lay the tiles out again.
  window.addEventListener('resize', () => {
    if (!fitBoardPhone()) return;
    renderBoardOutlook();
    redrawBoardScrolls();
  });

  document.fonts?.ready.then(redrawBoardScrolls);
  setBoardDry(true);   // until the radar's first frame says

  renderBoardClock();
  setInterval(renderBoardClock, 1000);
  renderBoardWorld();
  setInterval(renderBoardWorld, BOARD_WORLD_FRAME_MS);
  renderBoard();
  setInterval(renderBoard, BOARD_REFRESH_MS);
  renderBoardOutlook();
  setInterval(renderBoardOutlook, 1000);

  refreshBoardSports();
  setInterval(refreshBoardSports, BOARD_SPORTS_REFRESH_MS);
  setInterval(renderBoardStatement, BOARD_SPORTS_ROTATE_MS);
  // The first fetch can run before the location is known, which leaves out
  // local news; fetch again once it should be.
  refreshBoardNews();
  setTimeout(refreshBoardNews, 30 * 1000);
  setInterval(refreshBoardNews, BOARD_NEWS_REFRESH_MS);
  setInterval(nextBoardStory, BOARD_STORY_MS);

  refreshBoardHourly();
  setInterval(refreshBoardHourly, BOARD_HOURLY_REFRESH_MS);

  SelfUpdate.start();
}
