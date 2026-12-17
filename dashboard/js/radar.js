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

/*
 * This is kinda a beta version of the script,
 * go ahead and play around with it.
 * If I change anything to it by the time the XL
 * is released, I'll make sure to send it to you.
 * -Jenson
 */

var locradar,
  regradar,
  satradar,
  loctimestamps,
  regtimestamps,
  sattimestamps,
  radarAnimation;
if (typeof mapboxgl !== "undefined") mapboxgl.accessToken = map_key;

var RADAR_FRAME_LIMIT = 18;
var RADAR_REFRESH_THRESHOLD_SECONDS = 15 * 60;
var RADAR_TILE_SIZE = 256;

function getRadarMapType(map) {
  return map === satradar ? "sat" : "twcRadarMosaic";
}

function getRadarTimestamps(map) {
  return map === locradar
    ? loctimestamps
    : map === regradar
    ? regtimestamps
    : sattimestamps;
}

function setRadarTimestamps(map, timestamps) {
  if (map === locradar) {
    loctimestamps = timestamps;
  } else if (map === regradar) {
    regtimestamps = timestamps;
  } else {
    sattimestamps = timestamps;
  }
}

function sampleRadarSeries(series, frameCount) {
  var sortedSeries = (Array.isArray(series) ? series : [])
    .slice()
    .sort((a, b) => a.ts - b.ts)
    .map((item) => item.ts)
    .filter((timestamp) => Number.isFinite(timestamp));

  if (!frameCount || sortedSeries.length <= frameCount) {
    return sortedSeries;
  }

  var sampledTimestamps = [];
  var lastIndex = sortedSeries.length - 1;

  for (var i = 0; i < frameCount; i++) {
    var index = Math.round((i * lastIndex) / (frameCount - 1));
    var timestamp = sortedSeries[index];
    if (sampledTimestamps[sampledTimestamps.length - 1] !== timestamp) {
      sampledTimestamps.push(timestamp);
    }
  }

  return sampledTimestamps;
}

function isRadarTimestampSetStale(timestamps) {
  if (!Array.isArray(timestamps) || timestamps.length === 0) {
    return true;
  }

  var latestTimestamp = Number(timestamps[timestamps.length - 1]);
  if (!Number.isFinite(latestTimestamp)) {
    return true;
  }

  return Math.floor(Date.now() / 1000) - latestTimestamp > RADAR_REFRESH_THRESHOLD_SECONDS;
}

function getClassicRadarView(map) {
  var mainLat = parseFloat(locationConfig && locationConfig.mainCity ? locationConfig.mainCity.lat : 0);
  var mainLon = parseFloat(locationConfig && locationConfig.mainCity ? locationConfig.mainCity.lon : 0);
  var safeMainLat = Number.isFinite(mainLat) && mainLat !== 0 ? mainLat : 38.0406;
  var safeMainLon = Number.isFinite(mainLon) && mainLon !== 0 ? mainLon : -84.5037;

  if (typeof getMapAdjustedCenters === "function") {
    getMapAdjustedCenters(safeMainLat, safeMainLon);
  }

  var isLocalRadar = map === locradar;
  var coords = isLocalRadar
    ? locationConfig && locationConfig.radar ? locationConfig.radar.localCoords : null
    : locationConfig && locationConfig.radar ? locationConfig.radar.regionalCoords : null;
  var lat = parseFloat(coords && coords.lat);
  var lon = parseFloat(coords && coords.lon);

  return {
    center: [
      Number.isFinite(lon) && lon !== 0 ? lon : safeMainLon,
      Number.isFinite(lat) && lat !== 0 ? lat : safeMainLat,
    ],
    zoom: isLocalRadar ? 7 : 5.4,
  };
}

function syncClassicRadarView(map) {
  if (!map || typeof map.jumpTo !== "function") {
    return;
  }

  var radarView = getClassicRadarView(map);
  map.jumpTo({
    center: radarView.center,
    zoom: radarView.zoom,
    bearing: 0,
    pitch: 0,
  });
}

function waitForRadarStyle(map) {
  if (!map || typeof map.isStyleLoaded !== "function") {
    return Promise.resolve();
  }

  if (map.isStyleLoaded()) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    function cleanup() {
      map.off("style.load", handleStyleLoad);
      map.off("styledata", handleStyleData);
      resolve();
    }

    function handleStyleLoad() {
      cleanup();
    }

    function handleStyleData() {
      if (map.isStyleLoaded()) {
        cleanup();
      }
    }

    map.on("style.load", handleStyleLoad);
    map.on("styledata", handleStyleData);
  });
}

// The kiosk shows the dashboard (#dashboard-grid). The classic slides (#slides)
// still run behind it, always hidden, because they drive the data, crawl and
// audio; but their three Mapbox radar maps only ever drew into that hidden
// box, at the cost of three WebGL contexts, GPU memory and every frame's tiles
// loading and decoding while the dashboard animated. The dashboard draws its
// own radar (radar-frames.js), so don't build these maps when it is present.
// startRadar and initializeRadar do nothing without a map.
function classicRadarWanted() {
  return !document.getElementById("dashboard-grid");
}

function createMaps() {
  if (!classicRadarWanted()) return;
  locradar = new mapboxgl.Map({
    container: "locradar",
    style: {
      version: 8,
      sources: {
        "raster-tiles": {
          type: "raster",
          tiles: [
            basemapTiles(),
          ],

          tileSize: 256,
        },
      },
      layers: [
        {
          id: "basemap",
          type: "raster",
          source: "raster-tiles",
          layout: { visibility: "visible" },
          minzoom: 0,
          maxzoom: 22,
          paint: {
            "raster-opacity": 0,
          },
        },
      ],
    },
    zoom: 7,
    center: [0,0],
  });

  locradar.on("style.load", () => {
    locradar.setFog({});
  });

  regradar = new mapboxgl.Map({
    container: "regradar",
    style: {
      version: 8,
      sources: {
        "raster-tiles": {
          type: "raster",
          tiles: [
            basemapTiles(),
          ],
          tileSize: 256,
        },
      },
      layers: [
        {
          id: "basemap",
          type: "raster",
          source: "raster-tiles",
          layout: { visibility: "visible" },
          minzoom: 0,
          maxzoom: 22,
          paint: {
            "raster-opacity": 0,
          },
        },
      ],
    },
    zoom: 5.4,
    center: [0,0],
  });

  regradar.on("style.load", () => {
    regradar.setFog({});
  });

  satradar = new mapboxgl.Map({
    container: "satradar",
    style: {
      version: 8,
      sources: {
        "raster-tiles": {
          type: "raster",
          tiles: [
            basemapTiles(),
          ],
          tileSize: 256,
        },
      },
      layers: [
        {
          id: "basemap",
          type: "raster",
          source: "raster-tiles",
          layout: { visibility: "visible" },
          minzoom: 0,
          maxzoom: 22,
          paint: {
            "raster-opacity": 0,
          },
        },
      ],
    },
    zoom: 5.4,
    center: [0,0],
  });

  satradar.on("style.load", () => {
    satradar.setFog({});
  });
}

async function fetchRadarTimestamps(map, frameCount) {
  var mapType = getRadarMapType(map);
  var targetFrameCount = Number.isFinite(frameCount) ? frameCount : RADAR_FRAME_LIMIT;
  try {
    const response = await fetch(
      `${twcBase()}/v3/TileServer/series/productSet/PPAcore?filter=${mapType}&apiKey=${api_key}`
    );
    const data = await response.json();

    if (mapType === "twcRadarMosaic" && !data.seriesInfo?.twcRadarMosaic) {
      console.error("No radar series info found.");
      return [];
    }
    if (mapType === "sat" && !data.seriesInfo?.sat) {
      console.error("No radar series info found.");
      return [];
    }

    if (mapType === "sat") {
      return sampleRadarSeries(data.seriesInfo?.sat.series, targetFrameCount);
    }
    return sampleRadarSeries(data.seriesInfo.twcRadarMosaic.series, targetFrameCount);
  } catch (error) {
    console.error("Failed to fetch radar timestamps:", error);
    return [];
  }
}

var RADAR_FRAME_OPACITY = 0.8;

// Show or hide one radar frame layer. Uses opacity, never visibility; see
// addRadarLayers for why.
function setRadarFrameShown(map, layerId, shown) {
  if (map && map.getLayer(layerId)) {
    map.setPaintProperty(layerId, "raster-opacity", shown ? RADAR_FRAME_OPACITY : 0);
  }
}

// A freshly added source reports itself loaded before it has asked for any
// tile, so remember which radar sources have actually received one.
function trackRadarTileLoads(map) {
  if (!map || map.__radarSourcesWithTiles) return;
  map.__radarSourcesWithTiles = new Set();
  map.on("sourcedata", (event) => {
    if (event && event.tile && typeof event.sourceId === "string" && event.sourceId.startsWith("radar_")) {
      map.__radarSourcesWithTiles.add(event.sourceId);
    }
  });
}

// True once the frame has tiles and none of them are still loading.
function isRadarFrameLoaded(map, timestamp) {
  const sourceId = `radar_${timestamp}`;
  try {
    if (!map.__radarSourcesWithTiles || !map.__radarSourcesWithTiles.has(sourceId)) return false;
    if (!map.getSource(sourceId)) return false;
    return map.isSourceLoaded(sourceId);
  } catch (error) {
    return false;
  }
}

// Resolves true when the frame has loaded, or false after timeoutMs.
function waitForRadarFrameLoaded(map, timestamp, timeoutMs) {
  return new Promise((resolve) => {
    if (isRadarFrameLoaded(map, timestamp)) return resolve(true);
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        map.off("sourcedata", check);
      } catch (error) {
        /* map may already be removed */
      }
      resolve(ok);
    };
    const check = () => {
      if (isRadarFrameLoaded(map, timestamp)) finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    map.on("sourcedata", check);
  });
}

async function addRadarLayers(map, timestamps) {
  trackRadarTileLoads(map);
  for (const timestamp of timestamps) {
    const sourceId = `radar_${timestamp}`;
    const layerId = `radarlayer_${timestamp}`;
    const mapType = getRadarMapType(map);

    if (!map.getSource(sourceId)) {
      // Add raster source for the timestamp
      map.addSource(sourceId, {
        type: "raster",
        tiles: [
          `${twcBase()}/v3/TileServer/tile/${mapType}?ts=${timestamp}&xyz={x}:{y}:{z}&apiKey=${api_key}`,
        ],
        tileSize: RADAR_TILE_SIZE,
        // RainViewer's public tile API only serves radar up to z=7; above that
        // it returns a grey "Zoom Level Not Supported" placeholder image. Cap
        // the source so MapLibre requests z<=7 and over-scales for closer
        // views, instead of pulling placeholder tiles that never render radar.
        minzoom: 3,
        maxzoom: 7,
      });
    }

    if (!map.getLayer(layerId)) {
      map.addLayer({
        id: layerId,
        type: "raster",
        source: sourceId,
        // Every frame stays "visible" and is hidden with opacity instead.
        // Mapbox GL treats a visibility:none layer's source as unused: it
        // aborts that source's in-flight tile loads and drops its tiles. The
        // animation shows each frame for only 200ms, so toggling visibility
        // meant a frame drew only if its tiles happened to finish inside that
        // window, and the radar flickered in and out at random.
        layout: { visibility: "visible" },
        paint: {
          "raster-opacity": 0,
          "raster-fade-duration": 0,
          "raster-brightness-max": 0.9,
        },
      });
    }
  }
}

// Plays the frames (oldest first) on the timing in radar-timing.js, counting
// from startedAt (a performance.now() time). If the frame that is due has not
// finished loading, the one on screen stays up rather than showing an empty
// map. Calls onFrame(timestamp) whenever the frame on screen changes. Returns
// an interval id for clearInterval, or undefined when there is nothing to play.
function runRadarLoop(map, timestamps, startedAt, onFrame) {
  const layerPrefix = "radarlayer_";
  const frames = (Array.isArray(timestamps) ? timestamps : [])
    .slice()
    .sort((a, b) => a - b)
    .filter((ts) => map.getLayer(`${layerPrefix}${ts}`));
  if (frames.length === 0) return undefined;

  frames.forEach((ts) => setRadarFrameShown(map, `${layerPrefix}${ts}`, false));
  let shown = -1;
  const show = (index) => {
    if (shown !== -1) setRadarFrameShown(map, `${layerPrefix}${frames[shown]}`, false);
    shown = index;
    setRadarFrameShown(map, `${layerPrefix}${frames[shown]}`, true);
    if (onFrame) onFrame(frames[shown]);
  };

  show(radarFrameIndexAt(performance.now() - startedAt, frames.length));
  return setInterval(() => {
    const due = radarFrameIndexAt(performance.now() - startedAt, frames.length);
    if (due !== shown && isRadarFrameLoaded(map, frames[due])) show(due);
  }, RADAR_FRAME_MS);
}

function animateRadar(map, timestamps, startedAt) {
  const animation = runRadarLoop(map, timestamps, startedAt);
  weatherData.radarUnavailable = animation === undefined;
  if (animation === undefined) console.error("No radar layers available for animation.");
  return animation;
}

function cleanupOldRadarLayers(map, timestamps) {
  const layerPrefix = "radarlayer_";
  const safeTimestamps = Array.isArray(timestamps) ? timestamps : [];
  const style = map && typeof map.getStyle === "function" ? map.getStyle() : null;

  if (!style || !Array.isArray(style.layers)) {
    return;
  }

  style.layers
    .filter((layer) => layer.id.startsWith(layerPrefix))
    .forEach((layer) => {
      const timestamp = layer.id.split("_")[1];
      if (!safeTimestamps.includes(Number(timestamp))) {
        if (map.getLayer(layer.id)) {
          map.removeLayer(layer.id);
        }
        if (map.getSource(layer.source)) {
          map.removeSource(layer.source);
        }
      }
    });
}

async function ensureRadarFrames(map, forceRefresh) {
  var timestamps = getRadarTimestamps(map);
  var shouldRefresh = forceRefresh || isRadarTimestampSetStale(timestamps);

  if (shouldRefresh) {
    timestamps = await fetchRadarTimestamps(map, RADAR_FRAME_LIMIT);
    setRadarTimestamps(map, timestamps);
    weatherData.radarUnavailable = !Array.isArray(timestamps) || timestamps.length === 0;
  }

  cleanupOldRadarLayers(map, timestamps);

  if (Array.isArray(timestamps) && timestamps.length > 0) {
    await addRadarLayers(map, timestamps);
  }

  return timestamps;
}

async function initializeRadar(map) {
  if (!map) return;
  clearInterval(radarAnimation);
  syncClassicRadarView(map);
  await waitForRadarStyle(map);
  syncClassicRadarView(map);
  await ensureRadarFrames(map, true);
  map.resize();
  syncClassicRadarView(map);
}

async function startRadar(map) {
  if (!map) return;
  clearInterval(radarAnimation);
  // The slide's own timer starts now, so the loop counts from now too.
  var startedAt = performance.now();
  syncClassicRadarView(map);
  await waitForRadarStyle(map);
  syncClassicRadarView(map);
  var timestamps = await ensureRadarFrames(map, true);
  radarAnimation = animateRadar(map, timestamps, startedAt);
  map.resize();
  syncClassicRadarView(map);
}
/*
async function startRadar(map) {
    //cleanupOldRadarLayers(map, timestamps)
    //clearInterval(radarAnimation)
    //await addRadarLayers(map, timestamps)
    //const animation = animateRadar(map, timestamps)
    map.resize()
}*/

//maybe use this later?
function stopRadar() {
  clearInterval(radarAnimation);
  radarAnimation = null;
}
