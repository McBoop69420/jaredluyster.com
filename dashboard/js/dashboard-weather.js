/* --- key-less upstream wiring (added by twc-shim integration) -------------
 * Resolves at call time, not load time, so script order can't matter.
 * Set twcProxyBase / keylessBasemapTiles in config.js to change it.
 */
function twcBase() {
  try {
    if (typeof twcProxyBase !== "undefined" && twcProxyBase) return twcProxyBase;
  } catch (e) {}
  return "https://api.weather.com";
}
function basemapTiles() {
  try {
    if (typeof keylessBasemapTiles !== "undefined" && keylessBasemapTiles) return keylessBasemapTiles;
  } catch (e) {}
  return "https://api.mapbox.com/styles/v1/goldbblazez/ckgc8lzdz4lzh19qt7q9wbbr9/tiles/{z}/{x}/{y}?access_token=" + map_key;
}
function mapReady() {
  var hasKey = false;
  try { hasKey = typeof map_key !== "undefined" && !!map_key && map_key !== "YOUR_MAPBOX_API_KEY"; } catch (e) {}
  var hasKeyless = false;
  try { hasKeyless = typeof keylessBasemapTiles !== "undefined" && !!keylessBasemapTiles; } catch (e) {}
  return hasKey || hasKeyless;
}

// Dashboard Weather Panel - Cycling through weather displays

var weatherCycler = null;
// Stops the radar slide's view (see mountRadarView), or null.
var dashboardRadarStop = null;
var dashboardClockInterval = null;
var lexingtonRadarCenter = { lat: 38.0406, lon: -84.5037 };
var dashboardLocalRadarCropWidth = 540;
var dashboardLocalRadarCropHeight = 360;
var dashboardRegionalRadarCropWidth = 1620;
var dashboardRegionalRadarCropHeight = 1080;
var dashboardXlMapWidth = 4952;
var dashboardXlMapHeight = 2896;
var dashboardXlMapLeft = -128.225218;
var dashboardXlMapRight = -64.0593194;
var dashboardXlMapBottom = 21.1857919148503;

function convertDashboardGeoToPixel(latitude, longitude) {
  var mapLonDelta = dashboardXlMapRight - dashboardXlMapLeft;
  var mapLatBottomDegree = (dashboardXlMapBottom * Math.PI) / 180;
  var x = (longitude - dashboardXlMapLeft) * (dashboardXlMapWidth / mapLonDelta);

  latitude = (latitude * Math.PI) / 180;
  var worldMapWidth = ((dashboardXlMapWidth / mapLonDelta) * 360) / (2 * Math.PI);
  var mapOffsetY = (worldMapWidth / 2) * Math.log((1 + Math.sin(mapLatBottomDegree)) / (1 - Math.sin(mapLatBottomDegree)));
  var mainLat = parseFloat(locationConfig?.mainCity?.lat);
  var safeMainLat = Number.isFinite(mainLat) ? mainLat : lexingtonRadarCenter.lat;
  var y = (
    dashboardXlMapHeight -
    ((worldMapWidth / 2) * Math.log((1 + Math.sin(latitude)) / (1 - Math.sin(latitude))) - mapOffsetY) -
    ((safeMainLat - 40.6557) * 5)
  );

  return [x, y];
}

function getDashboardRadarCenter(mode) {
  const radarMode = mode === 'regional' ? 'regional' : 'local';
  const mainLat = parseFloat(locationConfig?.mainCity?.lat);
  const mainLon = parseFloat(locationConfig?.mainCity?.lon);
  const safeMainLat = Number.isFinite(mainLat) && mainLat !== 0 ? mainLat : lexingtonRadarCenter.lat;
  const safeMainLon = Number.isFinite(mainLon) && mainLon !== 0 ? mainLon : lexingtonRadarCenter.lon;

  if (typeof getMapAdjustedCenters === 'function') {
    getMapAdjustedCenters(safeMainLat, safeMainLon);
  }

  const radarCoords =
    radarMode === 'regional'
      ? locationConfig?.radar?.regionalCoords
      : locationConfig?.radar?.localCoords;
  const rawLat = parseFloat(radarCoords?.lat);
  const rawLon = parseFloat(radarCoords?.lon);

  return {
    lat: Number.isFinite(rawLat) && rawLat !== 0 ? rawLat : safeMainLat,
    lon: Number.isFinite(rawLon) && rawLon !== 0 ? rawLon : safeMainLon
  };
}

// The zoom (Mapbox scale, a 512px world at zoom 0) at which the radar covers
// the same ground as the map artwork behind it. Any other zoom puts the rain
// in the wrong place, further off toward the edges.
function getDashboardRadarZoom(mode) {
  const artPxPerDegree = dashboardXlMapWidth / (dashboardXlMapRight - dashboardXlMapLeft);
  const enlarged = DASHBOARD_RADAR_WIDTH / getDashboardRadarCrop(mode).width;
  return Math.log2((artPxPerDegree * enlarged * 360) / 512);
}

function getDashboardRadarCrop(mode) {
  if (mode === 'regional') {
    return {
      width: dashboardRegionalRadarCropWidth,
      height: dashboardRegionalRadarCropHeight
    };
  }

  return {
    width: dashboardLocalRadarCropWidth,
    height: dashboardLocalRadarCropHeight
  };
}

function applyDashboardRadarBasemapPosition(mode, root = document) {
  const center = getDashboardRadarCenter(mode);
  const crop = getDashboardRadarCrop(mode);
  const xy = convertDashboardGeoToPixel(center.lat, center.lon);
  const style = "left: " + -(xy[0] - crop.width / 2) + "px; top: " + -(xy[1] - crop.height / 2) + "px;";

  $(root).find('.dashboard-radar-map-base, .dashboard-radar-map-cities, .dashboard-radar-map-cities-top, .dashboard-radar-map-borders').attr('style', style);
}

function applyDashboardRadarCenter(mode) {
  applyDashboardRadarBasemapPosition(mode);
}

function setWeatherPanelHeader(title) {
  $('.panel-weather .panel-header').text(title);
}

function applyLegacyIcon(selector, iconCode, windSpeed) {
  const $icon = $(selector);
  if ($icon.length === 0) return;
  getIcon($icon, iconCode, windSpeed || 0);
}

function syncDashboardClock() {
  const now = new Date();
  const weekday = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const timeText = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    hour12: true,
    minute: 'numeric',
    second: 'numeric'
  }).toUpperCase();
  const dateText = `${weekday[now.getDay()]} ${now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  }).toUpperCase()}`;

  $('.dashboard-weather-time').text(timeText);
  $('.dashboard-weather-date').text(dateText);
}

function formatDashboardRadarTimestamp(timestamp) {
  if (!timestamp) {
    return '';
  }

  const millis = String(timestamp).length > 10 ? Number(timestamp) : Number(timestamp) * 1000;
  const date = new Date(millis);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).split(/\s/)[0];
}

function ensureDashboardClock() {
  if (!$('.panel-sports .dashboard-weather-clock').length) {
    $('.panel-sports').append(`
      <div class="dashboard-weather-clock">
        <div class="dashboard-weather-time"></div>
        <div class="dashboard-weather-date"></div>
      </div>
    `);
  }

  syncDashboardClock();

  if (!dashboardClockInterval) {
    dashboardClockInterval = setInterval(syncDashboardClock, 1000);
  }
}

function getWeatherSlideDefinitions() {
  return [
    {
      name: 'Current Conditions',
      renderFn: renderCurrentConditionsSlide,
      hasDataFn: () => weatherData && weatherData.currentConditions && weatherData.currentConditions.temp !== ''
    },
    {
      name: '5-Day Forecast',
      renderFn: renderFiveDayForecastSlide,
      hasDataFn: () => weatherData && weatherData.extendedForecast && weatherData.extendedForecast.days && weatherData.extendedForecast.days.some(d => d.dayname !== '')
    },
    {
      name: 'Nearby Cities',
      renderFn: renderNearbyCitiesSlide,
      hasDataFn: () => weatherData && weatherData.nearbyCities && weatherData.nearbyCities.cities && weatherData.nearbyCities.cities.some(c => c.cityname !== '')
    },
    {
      name: 'Local Doppler',
      renderFn: renderRadarSlide,
      hasDataFn: () => true
    },
    {
      name: 'Regional Doppler',
      renderFn: renderRegionalRadarSlide,
      hasDataFn: () => true
    }
  ];
}

function initWeatherCycler() {
  const activeSlides = filterSlidesByData(getWeatherSlideDefinitions());

  if (activeSlides.length === 0) {
    activeSlides.push(createPlaceholderSlide('Loading weather data...', '.weather-content'));
  }

  const cycleTime = dashboardSettings?.weatherCycleTime || 15000;

  weatherCycler = new PanelCycler('.panel-weather', activeSlides, cycleTime, {
    transitionSpeed: dashboardSettings?.transitionSpeed || 500,
    debug: false
  });

  weatherCycler.start();
  prepareDashboardRadar();
}

function activateSkeletonMode(skeletonPath) {
  $('.panel-weather').removeClass('dashboard-radar-fullbleed');
  $('.panel-weather .panel-header').removeClass('wcc-header');
  $('.panel-weather')
    .addClass('wsk-mode')
    .css('background-image', skeletonPath ? `url(${skeletonPath})` : 'none');
}

function deactivateSkeletonMode() {
  $('.panel-weather')
    .removeClass('wsk-mode')
    .css('background-image', '');
}

function stopDashboardRadar() {
  if (dashboardRadarStop) {
    dashboardRadarStop();
    dashboardRadarStop = null;
  }
}

function renderCurrentConditionsSlide() {
  ensureDashboardClock();
  setWeatherPanelHeader('CURRENT CONDITIONS');
  activateSkeletonMode('images/skeletons/forecast/current-conditions-skeleton.png');
  stopDashboardRadar();

  if (!weatherData || !weatherData.currentConditions) {
    $('.weather-content').html('<div class="wsk-overlay"><div style="position:absolute;top:40%;left:20%;font-size:24px;">Loading weather...</div></div>');
    return;
  }

  const c = weatherData.currentConditions;
  const hasReport = !c.noReport;

  $('.weather-content').html(`
    <div class="wsk-overlay">
      <div class="wsk-cc-cityname">${c.cityname || locationConfig?.mainCity?.displayname || ''}</div>
      <div class="wsk-cc-stat wsk-cc-humidity">${hasReport ? (c.humidity || '') : ''}</div>
      <div class="wsk-cc-stat wsk-cc-pressure">${hasReport ? (c.pressure || '') : ''}</div>
      <div class="wsk-cc-stat wsk-cc-wind">${hasReport ? (c.wind || '') : ''}</div>
      <div class="wsk-cc-stat wsk-cc-gusts">${hasReport ? (c.gusts || '') : ''}</div>
      <div class="wsk-cc-icon"></div>
      <div class="wsk-cc-condition">${hasReport ? (c.cond || '') : ''}</div>
      <div class="wsk-cc-temp">${hasReport && c.temp !== '' ? c.temp : ''}</div>
    </div>
  `);

  applyLegacyIcon('.wsk-cc-icon', hasReport ? c.icon : 44, c.windspeed);
}

function renderFiveDayForecastSlide() {
  ensureDashboardClock();
  setWeatherPanelHeader('EXTENDED FORECAST');
  activateSkeletonMode('images/skeletons/forecast/extended-forecast-skeleton.png');
  stopDashboardRadar();

  if (!weatherData || !weatherData.extendedForecast || !weatherData.extendedForecast.days) {
    $('.weather-content').html('<div class="wsk-overlay"><div style="position:absolute;top:40%;left:20%;font-size:24px;">Forecast unavailable</div></div>');
    return;
  }

  const cityname = weatherData.extendedForecast.cityname || locationConfig?.mainCity?.displayname || '';
  const days = weatherData.extendedForecast.days.slice(0, 5);
  const noReport = weatherData.extendedForecast.noReport;

  const dayDivs = days.map((day, i) => {
    const divider = noReport ? '' : '/';
    return `
      <div class="wsk-ef-day wsk-ef-day-${i + 1}">
        <div class="wsk-ef-dayname">${day.dayname || ''}</div>
        <div class="wsk-ef-icon wsk-ef-icon-${i + 1}"></div>
        <div class="wsk-ef-cond">${day.cond || ''}</div>
        <div class="wsk-ef-temps">
          <span class="wsk-ef-high">${day.high || ''}</span>
          <span class="wsk-ef-div">${divider}</span>
          <span class="wsk-ef-low">${day.low || ''}</span>
        </div>
      </div>
    `;
  }).join('');

  $('.weather-content').html(`
    <div class="wsk-overlay">
      <div class="wsk-ef-cityname">${cityname}</div>
      ${dayDivs}
    </div>
  `);

  days.forEach((day, i) => {
    applyLegacyIcon(`.wsk-ef-icon-${i + 1}`, noReport ? 44 : day.icon, day.windspeed);
  });
}

function renderNearbyCitiesSlide() {
  ensureDashboardClock();
  setWeatherPanelHeader('NEARBY CITIES');
  activateSkeletonMode('images/skeletons/forecast/nearby-cities-skeleton.png');
  stopDashboardRadar();

  if (!weatherData || !weatherData.nearbyCities || !weatherData.nearbyCities.cities) {
    $('.weather-content').html('<div class="wsk-overlay"><div style="position:absolute;top:40%;left:20%;font-size:24px;">Nearby cities unavailable</div></div>');
    return;
  }

  const cities = weatherData.nearbyCities.cities.slice(0, 4);

  const rowDivs = cities.map((city, i) => {
    const temp = (!city.noReport && city.temp !== '') ? city.temp : '';
    const wind = (!city.noReport && city.wind) ? city.wind : '';
    return `
      <div class="wsk-nc-row wsk-nc-row-${i + 1}">
        <div class="wsk-nc-cityname">${city.cityname || ''}</div>
        <div class="wsk-nc-temp"><span class="wsk-nc-temp-value">${temp}</span></div>
        <div class="wsk-nc-icon wsk-nc-icon-${i + 1}"></div>
        <div class="wsk-nc-wind">${wind}</div>
      </div>
    `;
  }).join('');

  $('.weather-content').html(`
    <div class="wsk-overlay">
      ${rowDivs}
    </div>
  `);

  cities.forEach((city, i) => {
    applyLegacyIcon(`.wsk-nc-icon-${i + 1}`, city.noReport ? 44 : city.icon, city.windspeed);
  });
}

// The radar slides' map artwork is three 4952x2896 PNGs (13-24 MB each).
// Each showing used to add them as <img>s, offset so the right part showed
// through a 540x360 or 1620x1080 window, and the Pi decoded them all again
// every time: 200-400ms in which nothing on the page was drawn, so the radar
// (and everything else) hitched as each radar slide began. Instead, cut each
// slide's window out of the artwork once, keep those pieces decoded, and draw
// them onto canvases.
//
// Each layer lists its images bottom to top, in the order the slide used to
// stack them. The regional borders are cut from the same window as the map
// under them; as an <img> they missed the positioning rule and showed the
// artwork's top-left corner instead.
// These are already cut to the local window (540x360 around the home city; see
// getDashboardRadarCrop), so they are drawn as they are. The full-size artwork they came from
// was 57 MB. Changing the home city or the crop means cutting new ones.
var DASHBOARD_RADAR_ART_LAYERS = {
  local: {
    under: ['images/maps/local-under.png'],
    over: ['images/maps/local-over.png']
  }
};
var dashboardRadarArt = {}; // mode -> { key, under: ImageBitmap, over: ImageBitmap }
var dashboardRadarArtBuilding = null;

function getDashboardRadarArtWindow(mode) {
  const center = getDashboardRadarCenter(mode);
  const crop = getDashboardRadarCrop(mode);
  const xy = convertDashboardGeoToPixel(center.lat, center.lon);
  const left = xy[0] - crop.width / 2;
  const top = xy[1] - crop.height / 2;
  return { key: `${left}/${top}/${crop.width}/${crop.height}`, left, top, width: crop.width, height: crop.height };
}

function getReadyDashboardRadarArt(mode) {
  const art = dashboardRadarArt[mode];
  return art && art.key === getDashboardRadarArtWindow(mode).key ? art : null;
}

// Cuts every mode's windows out of the artwork. Each big image is decoded once
// (off the main thread), drawn into every window that uses it, and released,
// so only one is ever held at full size.
function buildDashboardRadarArt() {
  if (dashboardRadarArtBuilding) return dashboardRadarArtBuilding;
  dashboardRadarArtBuilding = (async () => {
    const modes = Object.keys(DASHBOARD_RADAR_ART_LAYERS).filter((mode) => !getReadyDashboardRadarArt(mode));
    if (modes.length === 0) return;
    const canvases = {};
    const uses = new Map(); // src -> [{ ctx, win }]
    modes.forEach((mode) => {
      const win = getDashboardRadarArtWindow(mode);
      canvases[mode] = { win };
      ['under', 'over'].forEach((layer) => {
        const canvas = new OffscreenCanvas(win.width, win.height);
        canvases[mode][layer] = canvas;
        DASHBOARD_RADAR_ART_LAYERS[mode][layer].forEach((src) => {
          if (!uses.has(src)) uses.set(src, []);
          uses.get(src).push({ ctx: canvas.getContext('2d'), win });
        });
      });
    });
    // uses is in order of each image's first appearance in the layer lists,
    // which keeps every layer's images bottom to top (cities before the
    // regional map on the local view).
    for (const [src, targets] of uses) {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`map artwork ${src}: ${response.status}`);
      const full = await createImageBitmap(await response.blob());
      targets.forEach(({ ctx, win }) => ctx.drawImage(full, 0, 0));
      full.close();
    }
    modes.forEach((mode) => {
      const c = canvases[mode];
      dashboardRadarArt[mode] = {
        key: c.win.key,
        width: c.win.width,
        height: c.win.height,
        under: c.under.transferToImageBitmap(),
        over: c.over.transferToImageBitmap()
      };
    });
  })()
    .catch((error) => console.error('Radar map artwork failed to prepare:', error))
    .finally(() => {
      dashboardRadarArtBuilding = null;
    });
  return dashboardRadarArtBuilding;
}

function drawDashboardRadarArt(art, root) {
  root.querySelectorAll('canvas.dashboard-radar-art').forEach((canvas) => {
    canvas.getContext('2d').drawImage(art[canvas.dataset.layer], 0, 0);
  });
}

// Builds a radar view inside container: the map artwork, the looping
// pre-rendered frames (radar-frames.js), the Weatherscan overlay and the frame
// time. Returns a function that stops it. Used by the radar slides and by the
// board (board.js), which sizes it with CSS.
// onDry(true or false), if given, hears whether the newest frame is free of rain and snow.
function mountRadarView(container, mode, overlayImage, onDry) {
  const radarMode = mode === 'regional' ? 'regional' : 'local';
  const shellClass = radarMode === 'regional' ? 'dashboard-radar-shell dashboard-radar-shell--regional' : 'dashboard-radar-shell dashboard-radar-shell--local';
  const art = getReadyDashboardRadarArt(radarMode);
  if (!art) buildDashboardRadarArt();
  const artCanvas = (layer) =>
    `<canvas class="dashboard-radar-art" data-layer="${layer}" width="${art.width}" height="${art.height}"></canvas>`;
  const basemapOverlayMarkup = art
    ? `<div class="${radarMode === 'regional' ? 'dashboard-radar-basemap-borders' : 'dashboard-radar-basemap-cities'}">${artCanvas('over')}</div>`
    : radarMode === 'regional'
    ? `
      <div class="dashboard-radar-basemap-borders">
        <img class="dashboard-radar-map-borders" src="images/maps/XLregionalborders.png" alt="">
      </div>
    `
    : `<div class="dashboard-radar-basemap-cities"></div>`;
  const basemapMarkup = art
    ? `<div class="dashboard-radar-basemap">${artCanvas('under')}</div>`
    : radarMode === 'regional'
    ? `
      <div class="dashboard-radar-basemap">
        <img class="dashboard-radar-map-base" src="images/maps/XLregional.png" alt="">
      </div>
    `
    : `<div class="dashboard-radar-basemap"></div>`;

  container.innerHTML = `
    <div class="${shellClass}">
      <div class="dashboard-tempunavailable" style="display:none;"></div>
      <img class="dashboard-radar-overlay" src="${overlayImage}" alt="">
      <div class="dashboard-radar-container">
        <div class="dashboard-radar-stage">
          ${basemapOverlayMarkup}
          <div class="dashboard-locradar-cont">
            <div class="dashboard-radar-map"></div>
          </div>
          ${basemapMarkup}
        </div>
      </div>
      <div class="dashboard-radar-timestamp">
        <span class="dashboard-radar-timestamp-value">--</span>
      </div>
    </div>
  `;
  if (art) drawDashboardRadarArt(art, container);
  else applyDashboardRadarBasemapPosition(radarMode, container);

  const $root = $(container);
  const setTimestamp = (timestamp) => {
    $root.find('.dashboard-radar-timestamp-value').text(formatDashboardRadarTimestamp(timestamp) || '--');
  };
  // Checked on the newest frame only, once.
  let checkedFrame = null;
  const checkDry = (ts, bitmap, geometry) => {
    if (!onDry || ts === checkedFrame || ts !== radarFrameList.timestamps[radarFrameList.timestamps.length - 1]) return;
    checkedFrame = ts;
    onDry(!radarFrameHasRain(bitmap, geometry, DASHBOARD_RADAR_WIDTH, DASHBOARD_RADAR_HEIGHT));
  };
  let stopped = false;
  let animation = null;
  const stop = () => {
    stopped = true;
    if (animation) clearInterval(animation);
    animation = null;
  };

  if (!mapReady()) {
    $root.find('.dashboard-tempunavailable').show();
    return stop;
  }

  // The board gives each view a turn on the clock (BOARD_OUTLOOK_ROTATE_MS, a whole
  // number of loops), so the loop keeps to the clock too and each turn opens on the
  // newest frame.
  const startedAt = performance.now() - (Date.now() % RADAR_LOOP_MS);
  const canvas = document.createElement('canvas');
  canvas.className = 'dashboard-radar-canvas';
  canvas.width = DASHBOARD_RADAR_WIDTH;
  canvas.height = DASHBOARD_RADAR_HEIGHT;
  container.querySelector('.dashboard-radar-map').appendChild(canvas);

  getRadarFrameList().then((timestamps) => {
    if (stopped) return;
    if (timestamps.length === 0) {
      $root.find('.dashboard-tempunavailable').show();
      setTimestamp(null);
      return;
    }
    $root.find('.dashboard-tempunavailable').hide();
    animation = playRadarFrames(canvas, getDashboardRadarView(radarMode), timestamps, startedAt, (ts, bitmap, geometry) => {
      setTimestamp(ts);
      checkDry(ts, bitmap, geometry);
    });
  });
  return stop;
}

function renderDashboardRadarSlide(options) {
  const radarMode = options?.mode === 'regional' ? 'regional' : 'local';
  ensureDashboardClock();
  setWeatherPanelHeader(options?.title || 'LOCAL DOPPLER');
  deactivateSkeletonMode();
  $('.panel-weather').addClass('dashboard-radar-fullbleed');
  stopDashboardRadar();
  dashboardRadarStop = mountRadarView(
    $('.weather-content')[0],
    radarMode,
    options?.overlayImage || 'images/skeletons/forecast/radar-doppler.png'
  );
}

function renderRadarSlide() {
  renderDashboardRadarSlide({
    mode: 'local',
    title: 'LOCAL DOPPLER',
    overlayImage: 'images/skeletons/forecast/radar-doppler.png'
  });
}

function renderRegionalRadarSlide() {
  renderDashboardRadarSlide({
    mode: 'regional',
    title: 'REGIONAL DOPPLER',
    overlayImage: 'images/skeletons/forecast/regional-radar.png'
  });
}

// The radar canvas is the size of the static map artwork's box (the stage is
// 1620x1080 CSS px, scaled down to fit the panel).
var DASHBOARD_RADAR_WIDTH = 1620;
var DASHBOARD_RADAR_HEIGHT = 1080;

function getDashboardRadarView(mode) {
  const center = getDashboardRadarCenter(mode);
  return {
    lon: center.lon,
    lat: center.lat,
    zoom: getDashboardRadarZoom(mode),
    width: DASHBOARD_RADAR_WIDTH,
    height: DASHBOARD_RADAR_HEIGHT
  };
}

// Draw both radar views' frames in the background before either is shown.
function prepareDashboardRadar() {
  buildDashboardRadarArt();
  if (!mapReady()) return;
  prepareRadarView(getDashboardRadarView('local'));
  prepareRadarView(getDashboardRadarView('regional'));
}

function isDashboardRadarSlideShowing() {
  return Boolean(document.querySelector('.weather-content .dashboard-radar-map'));
}

function refreshWeatherPanel() {
  if (!weatherCycler) return;

  const activeSlides = filterSlidesByData(getWeatherSlideDefinitions());
  if (activeSlides.length > 0 && activeSlides.length !== weatherCycler.slides.length) {
    weatherCycler.updateSlides(activeSlides);
  } else if (weatherCycler.isRunning && !isDashboardRadarSlideShowing()) {
    // Re-rendering a radar slide would restart its loop partway through the
    // slide. Radar keeps its own frames current, so there is nothing to
    // refresh.
    weatherCycler.refreshCurrentSlide();
  }
}

function isArrowAdvanceEvent(event) {
  return (
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Left", "Right", "Up", "Down"].includes(event.key) ||
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.code) ||
    [37, 38, 39, 40].includes(event.keyCode)
  );
}

function getArrowAdvanceDirection(event) {
  const key = event.key || event.code || '';
  if (["ArrowLeft", "Left", "ArrowUp", "Up"].includes(key) || [37, 38].includes(event.keyCode)) {
    return -1;
  }

  return 1;
}

window.addEventListener('keydown', function(event) {
  const targetTag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : "";
  const isFormField = ["INPUT", "TEXTAREA", "SELECT"].includes(targetTag) || event.target?.isContentEditable;

  if (!isArrowAdvanceEvent(event) || isFormField || event.repeat) {
    return;
  }

  if (!window.advanceSlidesNow) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  window.advanceSlidesNow(getArrowAdvanceDirection(event));
}, true);
