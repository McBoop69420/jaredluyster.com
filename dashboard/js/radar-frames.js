// Pre-rendered radar frames for the dashboard radar.
//
// A RainViewer frame never changes once published, and a new one appears
// every 10 minutes. So each frame is drawn once per radar view, from its
// tiles, into a single ImageBitmap that stays decoded and is reused every time
// that radar slide comes round. Playback only copies the frame that is due
// onto a canvas: no map, no tiles and no image decoding while it plays.
//
// The frame list is fetched again only once a newer frame should exist, and
// then only the new frames are drawn. Frames that drop off the list are
// released.
//
// Views use Mapbox's zoom scale (a 512px world at zoom 0), so a view here
// lines up exactly with the Mapbox map it replaces.

var RADAR_FRAME_STEP_MS = 10 * 60 * 1000;
// RainViewer publishes a frame a minute or two after the time it is stamped
// with; until then, ask at most this often.
var RADAR_LIST_RETRY_MS = 60 * 1000;
var RADAR_TILE_PX = 256;
var RADAR_MAX_TILE_ZOOM = 7; // RainViewer serves nothing sharper
var RADAR_MIN_TILE_ZOOM = 3;
// Baked into each frame: matches the old Mapbox layer's raster-brightness-max
// 0.9. The 0.8 opacity is applied when the frame is drawn.
var RADAR_FRAME_FILTER = "brightness(0.9)";
var RADAR_FRAME_ALPHA = 0.8;
// The dashboard shows two radar views; keep at most this many in memory.
var RADAR_MAX_VIEWS = 2;

var radarFrameList = { timestamps: [], checkedAt: 0, pending: null };
var radarViews = new Map(); // key -> { geometry, frames: Map(ts -> ImageBitmap), usedAt }
var radarDrawQueue = Promise.resolve();
var radarDrawQueued = new Set(); // "viewKey|ts" already queued or drawn

function radarFrameListDue(now) {
  var list = radarFrameList;
  if (now - list.checkedAt < RADAR_LIST_RETRY_MS) return false;
  if (list.timestamps.length === 0) return true;
  var newest = list.timestamps[list.timestamps.length - 1];
  return now >= newest + RADAR_FRAME_STEP_MS;
}

// The current frame list, oldest first. Waits only when there is no list yet;
// otherwise a due refresh runs in the background and the next showing gets it.
function getRadarFrameList() {
  if (radarFrameListDue(Date.now())) refreshRadarFrameList();
  if (radarFrameList.timestamps.length === 0 && radarFrameList.pending) {
    return radarFrameList.pending.then(() => radarFrameList.timestamps.slice());
  }
  return Promise.resolve(radarFrameList.timestamps.slice());
}

function refreshRadarFrameList() {
  if (radarFrameList.pending) return radarFrameList.pending;
  radarFrameList.checkedAt = Date.now();
  radarFrameList.pending = fetchRadarTimestamps(null, RADAR_FRAME_LIMIT)
    .then((timestamps) => {
      if (!Array.isArray(timestamps) || timestamps.length === 0) return;
      var changed = timestamps.join() !== radarFrameList.timestamps.join();
      radarFrameList.timestamps = timestamps;
      if (changed) onRadarFrameListChanged();
    })
    .catch(() => {})
    .finally(() => {
      radarFrameList.pending = null;
    });
  return radarFrameList.pending;
}

// Release frames no longer listed, and draw the new ones for every view.
function onRadarFrameListChanged() {
  var keep = new Set(radarFrameList.timestamps);
  radarViews.forEach((view, key) => {
    view.frames.forEach((bitmap, ts) => {
      if (!keep.has(ts)) {
        bitmap.close();
        view.frames.delete(ts);
        radarDrawQueued.delete(`${key}|${ts}`);
      }
    });
    queueRadarViewFrames(key);
  });
}

function mercatorX(lon, worldPx) {
  return ((lon + 180) / 360) * worldPx;
}

function mercatorY(lat, worldPx) {
  var phi = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2) * worldPx;
}

// Which tile pixels a view covers, and where they land on its canvas.
// view: { lon, lat, zoom (Mapbox scale), width, height (canvas px) }
function radarViewGeometry(view) {
  var tileZoom = Math.min(RADAR_MAX_TILE_ZOOM, Math.max(RADAR_MIN_TILE_ZOOM, Math.round(view.zoom + 1)));
  var worldPx = RADAR_TILE_PX * Math.pow(2, tileZoom);
  // Canvas px per tile px. Mapbox zoom z is a world of 512 * 2^z px.
  var scale = (512 * Math.pow(2, view.zoom)) / worldPx;
  var cx = mercatorX(view.lon, worldPx);
  var cy = mercatorY(view.lat, worldPx);
  var x0 = Math.floor(cx - view.width / 2 / scale);
  var y0 = Math.max(0, Math.floor(cy - view.height / 2 / scale));
  var x1 = Math.ceil(cx + view.width / 2 / scale);
  var y1 = Math.min(worldPx, Math.ceil(cy + view.height / 2 / scale));
  return {
    key: `${tileZoom}/${x0}/${y0}/${x1}/${y1}`,
    tileZoom,
    x0,
    y0,
    width: x1 - x0,
    height: y1 - y0,
    // Where the frame goes on the view's canvas.
    left: (x0 - cx) * scale + view.width / 2,
    top: (y0 - cy) * scale + view.height / 2,
    drawWidth: (x1 - x0) * scale,
    drawHeight: (y1 - y0) * scale,
  };
}

function radarTileUrl(ts, x, y, z) {
  return `${twcBase()}/v3/TileServer/tile/twcRadarMosaic?ts=${ts}&xyz=${x}:${y}:${z}&apiKey=${api_key}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Fetches one tile as an ImageBitmap, or null when there is none. The server
// answers 503 with Retry-After when it is pacing RainViewer; wait and retry.
async function fetchRadarTileBitmap(url) {
  for (var attempt = 0; attempt < 6; attempt++) {
    var response = await fetch(url);
    if (response.status === 404) return null;
    if (response.ok) return createImageBitmap(await response.blob());
    var retryAfter = Number(response.headers.get("retry-after")) || 5;
    await sleep(Math.min(retryAfter, 60) * 1000);
  }
  throw new Error(`radar tile unavailable: ${url}`);
}

async function drawRadarFrame(geometry, ts) {
  var canvas = new OffscreenCanvas(geometry.width, geometry.height);
  var ctx = canvas.getContext("2d");
  ctx.filter = RADAR_FRAME_FILTER;
  var tiles = Math.pow(2, geometry.tileZoom);
  var tx0 = Math.floor(geometry.x0 / RADAR_TILE_PX);
  var ty0 = Math.floor(geometry.y0 / RADAR_TILE_PX);
  var tx1 = Math.floor((geometry.x0 + geometry.width - 1) / RADAR_TILE_PX);
  var ty1 = Math.floor((geometry.y0 + geometry.height - 1) / RADAR_TILE_PX);
  var jobs = [];
  for (var ty = ty0; ty <= ty1; ty++) {
    for (var tx = tx0; tx <= tx1; tx++) {
      var wrappedX = ((tx % tiles) + tiles) % tiles;
      const left = tx * RADAR_TILE_PX - geometry.x0;
      const top = ty * RADAR_TILE_PX - geometry.y0;
      jobs.push(
        fetchRadarTileBitmap(radarTileUrl(ts, wrappedX, ty, geometry.tileZoom)).then((bitmap) => {
          if (!bitmap) return;
          ctx.drawImage(bitmap, left, top);
          bitmap.close();
        })
      );
    }
  }
  await Promise.all(jobs);
  return canvas.transferToImageBitmap();
}

// Queue every listed frame of a view that is not drawn yet, newest first.
// Frames are drawn one at a time so the kiosk never does much at once.
function queueRadarViewFrames(key) {
  var timestamps = radarFrameList.timestamps.slice().reverse();
  timestamps.forEach((ts) => {
    var id = `${key}|${ts}`;
    if (radarDrawQueued.has(id)) return;
    radarDrawQueued.add(id);
    radarDrawQueue = radarDrawQueue.then(async () => {
      var view = radarViews.get(key);
      if (!view || !radarFrameList.timestamps.includes(ts)) {
        radarDrawQueued.delete(id);
        return;
      }
      try {
        var bitmap = await drawRadarFrame(view.geometry, ts);
        // The view or the frame may have been dropped while it was drawn.
        if (radarViews.get(key) === view && radarFrameList.timestamps.includes(ts)) {
          view.frames.set(ts, bitmap);
        } else {
          bitmap.close();
        }
      } catch (error) {
        console.error("Radar frame failed to draw; will retry:", error);
        radarDrawQueued.delete(id);
        setTimeout(() => queueRadarViewFrames(key), 30 * 1000);
      }
    });
  });
}

// Registers a view (drawing its frames in the background) and returns it.
function useRadarView(view) {
  var geometry = radarViewGeometry(view);
  var entry = radarViews.get(geometry.key);
  if (!entry) {
    entry = { geometry, frames: new Map(), usedAt: 0 };
    radarViews.set(geometry.key, entry);
    // Forget the least recently used view beyond the limit.
    while (radarViews.size > RADAR_MAX_VIEWS) {
      var oldestKey = null;
      radarViews.forEach((v, k) => {
        if (k !== geometry.key && (oldestKey === null || v.usedAt < radarViews.get(oldestKey).usedAt)) oldestKey = k;
      });
      radarViews.get(oldestKey).frames.forEach((bitmap) => bitmap.close());
      radarViews.delete(oldestKey);
      radarDrawQueued.forEach((id) => {
        if (id.startsWith(`${oldestKey}|`)) radarDrawQueued.delete(id);
      });
    }
  }
  entry.usedAt = Date.now();
  queueRadarViewFrames(geometry.key);
  return entry;
}

// Draws a view's frames in the background, before it is first shown.
function prepareRadarView(view) {
  getRadarFrameList().then(() => useRadarView(view));
}

// Whether a small RGBA copy of a frame shows rain or snow: any near the middle
// (the home city), or more than a few stray specks elsewhere. The feed draws
// echoes too weak to be rain at the ground mostly see-through; those don't count.
var RADAR_RAIN_MIN_ALPHA = 128;
function radarPixelsShowRain(data, width, height) {
  var wet = 0;
  for (var y = 0; y < height; y++) {
    for (var x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < RADAR_RAIN_MIN_ALPHA) continue;
      if (Math.hypot(x - width / 2, y - height / 2) < width / 16) return true;
      wet++;
    }
  }
  return wet > width * height * 0.002;
}

function radarFrameHasRain(bitmap, geometry, width, height) {
  var small = new OffscreenCanvas(Math.round(width / 9), Math.round(height / 9));
  var ctx = small.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, geometry.left / 9, geometry.top / 9, geometry.drawWidth / 9, geometry.drawHeight / 9);
  return radarPixelsShowRain(ctx.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
}

// Plays a view's frames on canvas on the timing in radar-timing.js, counting
// from startedAt (a performance.now() time). A frame not drawn yet is
// skipped: the one on screen stays up. Calls onFrame(ts, bitmap, geometry) when the frame on
// screen changes. Returns an interval id for clearInterval.
//
// A view left up for long (the board) moves to a newer frame list at the
// start of a loop, once the list's newest frame is drawn, so the loop never
// jumps partway through.
function playRadarFrames(canvas, view, timestamps, startedAt, onFrame) {
  var entry = useRadarView(view);
  var geometry = entry.geometry;
  var ctx = canvas.getContext("2d");
  var shown = -1;
  var loop = 0;

  function tick() {
    var elapsed = performance.now() - startedAt;
    var tickLoop = Math.floor(Math.round(elapsed / RADAR_FRAME_MS) / (RADAR_LOOP_MS / RADAR_FRAME_MS));
    if (tickLoop !== loop) {
      loop = tickLoop;
      var latest = radarFrameList.timestamps;
      if (latest.length && latest.join() !== timestamps.join() && entry.frames.has(latest[latest.length - 1])) {
        timestamps = latest.slice();
        shown = -1;
      }
    }
    var due = radarFrameIndexAt(elapsed, timestamps.length);
    if (due === shown) return;
    var bitmap = entry.frames.get(timestamps[due]);
    if (!bitmap) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = RADAR_FRAME_ALPHA;
    ctx.drawImage(bitmap, geometry.left, geometry.top, geometry.drawWidth, geometry.drawHeight);
    shown = due;
    if (onFrame) onFrame(timestamps[due], bitmap, geometry);
  }

  tick();
  // Ticks every 50ms but changes frames only on the 200ms schedule, so the
  // newest frame shows within 50ms of being drawn on a cold start.
  return setInterval(tick, 50);
}

// Check for a new frame each minute, so frames are drawn when they appear
// rather than when a radar slide next needs them.
if (typeof window !== "undefined") {
  setInterval(() => {
    if (radarFrameListDue(Date.now())) refreshRadarFrameList();
  }, RADAR_LIST_RETRY_MS);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { radarViewGeometry, radarFrameListDue, radarFrameList, radarPixelsShowRain };
}
