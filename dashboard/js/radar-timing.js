// Radar loop timing, shared by the slide radars and the dashboard radar.
//
// One loop is RADAR_LOOP_MS long. It holds on the newest frame, then plays
// every frame from oldest to newest at RADAR_FRAME_MS each. The hold takes
// whatever time the frames leave, so the loop is the same length whatever the
// frame count (13 frames: 2.4s hold + 2.6s play; 18 frames: 1.4s + 3.6s).
//
// The numbers divide evenly so the motion stays steady:
// - 200ms is exactly 12 refreshes of a 60Hz display, so every frame stays on
//   screen for the same number of refreshes.
// - Every change falls on a 200ms boundary (the loop and the hold are both
//   multiples of 200ms), so one 200ms tick never lands between two changes.
// - A radar slide lasts 20s (slideLength * 2): exactly 4 loops. The slide
//   starts on the newest frame and ends on it, never partway through a loop.
//
// Frames are picked from the time since the loop started, not by counting
// ticks, so a late timer never pushes the rest of the loop out of step.
var RADAR_FRAME_MS = 200;
var RADAR_LOOP_MS = 5000;

// Index (0 = oldest) of the frame due elapsedMs after the loop started, or -1
// when there are no frames.
function radarFrameIndexAt(elapsedMs, frameCount) {
  if (!(frameCount > 0)) return -1;
  var tick = Math.max(0, Math.round(elapsedMs / RADAR_FRAME_MS));
  // Keep at least one tick of hold if there are ever more frames than fit.
  var holdTicks = Math.max(1, RADAR_LOOP_MS / RADAR_FRAME_MS - frameCount);
  var t = tick % (holdTicks + frameCount);
  return t < holdTicks ? frameCount - 1 : t - holdTicks;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { RADAR_FRAME_MS, RADAR_LOOP_MS, radarFrameIndexAt };
}
