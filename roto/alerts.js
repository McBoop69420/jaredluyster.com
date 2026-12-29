// Calls the drafter when their turn comes: the tab's title always, and if they have
// turned alerts on, a chime, and a desktop notification while the tab is in the background.

const KEY = "roto.alerts";
const TITLE = document.title;

let on = false;
let audio = null;

try {
  on = window.localStorage.getItem(KEY) === "on";
} catch {
  // Private mode: alerts just start off each time.
}

// Browsers only allow sound after a touch or click, so wake it on the first one.
window.addEventListener("pointerdown", () => {
  if (on) wakeAudio();
});

export function alertsOn() {
  return on;
}

// Called from a click, which is what lets it ask about notifications and start sound.
export async function setAlerts(next) {
  on = next;
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Not remembered, but still on for this visit.
  }

  if (!on) return;
  wakeAudio();
  chime();

  if ("Notification" in window && Notification.permission === "default") {
    try {
      await Notification.requestPermission();
    } catch {
      // The chime and the title still work.
    }
  }
}

export function markTitle(mine) {
  document.title = mine ? "● Your turn — Roto" : TITLE;
}

export function callToTable(detail) {
  if (!on) return;
  chime();

  if (document.hidden && "Notification" in window && Notification.permission === "granted") {
    try {
      const note = new Notification("Your turn to pick", { body: detail, tag: "roto-turn" });
      note.onclick = () => {
        window.focus();
        note.close();
      };
    } catch {
      // Android's Chrome has Notification but won't let a page construct one.
    }
  }
}

function wakeAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch {
    audio = null;
  }
}

function chime() {
  if (!audio) return;

  [660, 880].forEach((pitch, i) => {
    const at = audio.currentTime + i * 0.16;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.32);
  });
}
