// The board's tiny world: a pixel wizard whose day follows the real one. The
// sky and weather match outside, the wizard keeps house hours, and a pennant in
// team colours goes up on game days. Drawn on a 100x66 canvas shown at 5x.
// scene() decides what is happening; draw() paints one frame of it.
(function (root) {
  const W = 100, H = 66, GROUND = 52;
  const TWILIGHT = 40;   // minutes either side of sunrise and sunset

  // "7:56 am" as minutes after midnight, or null.
  function clockMinutes(text) {
    const m = String(text || '').match(/^(\d{1,2}):(\d{2})\s*([ap])/i);
    return m ? (Number(m[1]) % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2]) : null;
  }

  function skyAt(minutes, sunrise, sunset) {
    const rise = sunrise ?? 7 * 60, set = sunset ?? 18 * 60;
    if (Math.abs(minutes - rise) <= TWILIGHT) return 'dawn';
    if (Math.abs(minutes - set) <= TWILIGHT) return 'dusk';
    return minutes > rise && minutes < set ? 'day' : 'night';
  }

  // The Weather Company's icon codes.
  function weatherOf(icon) {
    if (icon === null || icon === undefined || icon === '') return 'clear';
    const code = Number(icon);
    if ([0, 1, 2, 3, 4, 37, 38, 47].includes(code)) return 'storm';
    if ([5, 7, 13, 14, 15, 16, 41, 42, 43, 46].includes(code)) return 'snow';
    if ([6, 8, 9, 10, 11, 12, 17, 18, 35, 39, 40, 45].includes(code)) return 'rain';
    if (code >= 19 && code <= 22) return 'fog';
    if (code >= 26 && code <= 30) return 'cloudy';
    return 'clear';
  }

  // Bed from 11 to 6 whatever the weather; rain and snow come before the routine.
  function activityAt(hour, weather, sky) {
    if (hour >= 23 || hour < 6) return 'sleep';
    if (weather === 'rain' || weather === 'storm') return 'umbrella';
    if (weather === 'snow') return 'snowman';
    if (hour < 10) return 'coffee';
    if (sky === 'night') return weather === 'clear' ? 'telescope' : 'fire';
    return hour < 17 ? 'garden' : 'fire';
  }

  // 0 is new, 0.5 is full.
  function moonPhase(date) {
    const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    return ((days / 29.530589) % 1 + 1) % 1;
  }

  function scene({ date, icon, temp, sunrise, sunset, team, force = [] }) {
    const has = (list) => list.find((word) => force.includes(word));
    const sky = has(['dawn', 'day', 'dusk', 'night']) ||
      skyAt(date.getHours() * 60 + date.getMinutes(), clockMinutes(sunrise), clockMinutes(sunset));
    const weather = has(['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm']) || weatherOf(icon);
    // A forced time of day stands for an hour of it, so every look can be checked.
    const hour = has(['sleep']) ? 2 : has(['dawn']) ? 7 : has(['day']) ? 13 : has(['dusk']) ? 18 :
      has(['night']) ? 21 : date.getHours();
    const known = temp !== null && temp !== undefined && temp !== '' && Number.isFinite(Number(temp));
    return {
      sky: has(['sleep']) ? 'night' : sky,
      weather,
      activity: activityAt(hour, weather, sky),
      cold: known ? Number(temp) <= 45 : weather === 'snow',
      thaw: known && Number(temp) > 34,
      holiday: date.getMonth() === 11,
      moon: moonPhase(date),
      team: force.includes('game') ? team || '#0033a0' : team || null
    };
  }

  const SKIES = {
    dawn: ['#3b4a7a', '#8a6a92', '#e79a78'],
    day: ['#4f97d8', '#77b6e6', '#a9d6ee'],
    dusk: ['#2b2a5c', '#7a466f', '#d9734f'],
    night: ['#080d22', '#101a38', '#1b284c']
  };
  const GREY = { day: ['#66788c', '#7e8fa0', '#97a5b2'], night: ['#0d111b', '#161c29', '#202838'] };

  // A wizard, facing right: hat, face, beard, robe.
  const WIZARD = [
    '....hh....',
    '...hh.....',
    '...hhh....',
    '..hhyhh...',
    '..hhhhh...',
    'hhhhhhhhh.',
    '..sssks...',
    '..wssss...',
    '..wwwww...',
    '.rrwwwrrs.',
    '.rrrwrrr..',
    '.rrrrrrr..',
    'rrrrrrrrr.',
    '.bb...bb..'
  ];

  function draw(ctx, s, frame, snow) {
    const box = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
    const sprite = (rows, x, y, colors) => rows.forEach((row, j) => [...row].forEach((c, i) => {
      if (colors[c]) box(x + i, y + j, 1, 1, colors[c]);
    }));
    const dark = s.sky === 'night', lamps = dark || s.sky === 'dusk';
    const wet = s.weather === 'rain' || s.weather === 'storm';
    const grey = wet || s.weather === 'snow' || s.weather === 'fog';
    const asleep = s.activity === 'sleep';

    // Sky, in three bands.
    const bands = grey ? GREY[dark ? 'night' : 'day'] : SKIES[s.sky];
    bands.forEach((color, i) => box(0, i * 17, W, i === 2 ? GROUND - 34 : 17, color));

    if (!grey) {
      if (dark) {
        for (let i = 0; i < 34; i++) {
          if ((frame + i * 7) % 40 > 2) box((i * 37 + 11) % W, (i * 23 + 3) % 34, 1, 1, i % 3 ? '#8f9bc4' : '#fff');
        }
        // The moon in tonight's phase: lit from the right while waxing.
        const r = 6, k = Math.cos(2 * Math.PI * s.moon);
        for (let y = -r; y <= r; y++) {
          const half = Math.round(Math.sqrt(r * r - y * y));
          for (let x = -half; x <= half; x++) {
            const lit = s.moon < 0.5 ? x >= k * half : x <= -k * half;
            box(80 + x, 12 + y, 1, 1, lit ? '#f4efd2' : '#232c4a');
          }
        }
      } else {
        const y = s.sky === 'day' ? 10 : 27;
        box(77, y - 4, 7, 9, '#ffd75e');
        box(76, y - 3, 9, 7, '#ffd75e');
        if (s.sky === 'day') [[80, y - 8], [80, y + 7], [72, y], [88, y]].forEach(([x, py]) => box(x, py, 1, 2, '#ffe89a'));
      }
    }

    if (s.weather !== 'clear') {
      const cloud = grey ? (dark ? '#323b4f' : '#c3ccd6') : (dark ? '#2b3557' : '#f2f6fa');
      [[0, 6, 1], [38, 12, 0.7], [70, 4, 0.85], [104, 16, 0.6]].slice(0, grey ? 4 : 3).forEach(([at, y, speed]) => {
        const x = ((at + frame * speed * 0.12) % (W + 28)) - 24;
        box(x, y + 3, 24, 4, cloud);
        box(x + 4, y + 1, 9, 3, cloud);
        box(x + 11, y, 8, 4, cloud);
      });
    }

    // Far hills.
    for (let x = 0; x < W; x++) {
      const top = Math.round(42 + 4 * Math.sin(x / 13) + 2 * Math.sin(x / 5.5));
      box(x, top, 1, GROUND - top, dark ? '#14233a' : s.sky === 'day' ? '#5d8a78' : '#4a4a68');
    }

    // Ground, and the snow lying on it.
    box(0, GROUND, W, H - GROUND, dark ? '#1d3a2c' : '#4f8a45');
    box(0, GROUND, W, 2, dark ? '#2a4f38' : '#6fae55');
    for (let i = 0; i < 26; i++) box((i * 41 + 5) % W, GROUND + 4 + (i * 7) % 9, 1, 2, dark ? '#2a4f38' : '#6fae55');
    const white = dark ? '#aebbd6' : '#eef4fb';
    if (snow > 0) box(0, GROUND, W, Math.min(H - GROUND, Math.ceil(snow)), white);

    // The cottage.
    box(8, 36, 26, 17, dark ? '#5a4a52' : '#b98d6a');
    for (let i = 0; i < 11; i++) box(5 + i * 1.5, 35 - i, 32 - i * 3, 1, dark ? '#4a2430' : '#8c3b3b');
    box(27, 22, 4, 8, dark ? '#4c4650' : '#8d8087');
    if (snow > 0) {
      for (let i = 6; i < 11; i++) box(5 + i * 1.5, 35 - i, 32 - i * 3, 1, white);
      box(27, 21, 4, 2, white);
    }
    box(12, 42, 6, 11, '#4a2e22');
    box(16, 47, 1, 1, '#ffd75e');
    const glow = lamps && !asleep;
    box(22, 40, 8, 7, '#3b2a22');
    box(23, 41, 6, 5, glow ? '#ffd27a' : dark ? '#1a2036' : '#bfe3f2');
    box(26, 41, 1, 5, '#3b2a22');
    if (s.holiday) {
      const bulbs = ['#ff5a4a', '#ffd75e', '#5ee07a', '#6ab8ff'];
      for (let i = 0; i < 9; i++) box(6 + i * 3.5, 36 + (i % 2), 1, 1, bulbs[(i + (lamps ? frame >> 3 : 0)) % 4]);
    }
    if (s.cold || asleep || s.activity === 'fire') {
      for (let i = 0; i < 4; i++) {
        const age = (frame + i * 6) % 24;
        box(28 + age / 5 + Math.sin(age / 3), 20 - age / 2, age > 12 ? 3 : 2, 2, `rgba(225,228,236,${0.6 - age / 45})`);
      }
    }

    // A pine tree.
    for (let tier = 0; tier < 3; tier++) {
      for (let i = 0; i < 7; i++) box(88 - i - tier, 28 + tier * 7 + i, i * 2 + 1 + tier * 2, 1, dark ? '#10301f' : '#2f6b3c');
      if (snow > 0) box(87 - tier, 28 + tier * 7, 3 + tier * 2, 1, white);
    }
    box(87, 49, 3, 4, '#4a2e22');
    if (s.holiday) box(88, 27, 1, 1, '#ffd75e');

    // Game day: a pennant in the team's colour.
    if (s.team) {
      box(2, 30, 1, 23, '#d8d3c4');
      for (let i = 0; i < 10; i++) {
        const half = Math.max(0, 3 - Math.floor(i / 3));
        box(3 + i, 33 - half + Math.round(Math.sin((frame - i) / 2) * (i / 9)), 1, half * 2 + 1, s.team);
      }
    }

    // The wizard and what they're up to.
    const colors = { h: s.team || '#5b4bb5', y: '#ffd75e', s: '#efbd98', k: '#1b1b24', w: '#eeeae0', r: s.team ? '#3a3f55' : '#4b3d9a', b: '#2a1c18' };
    const bob = frame % 16 < 8 ? 0 : 1;
    const wizard = (x) => sprite(WIZARD, x, 43 + Math.min(1, Math.floor(snow)), colors);

    if (asleep) {
      for (let i = 0; i < 3; i++) {
        const age = (frame + i * 8) % 24;
        const size = i === 2 ? 5 : 4;
        const x = 33 + age / 3, y = 37 - age / 1.6;
        box(x, y, size, 1, '#cfd8f5');
        for (let j = 1; j < size - 1; j++) box(x + size - 1 - j, y + j, 1, 1, '#cfd8f5');
        box(x, y + size - 1, size, 1, '#cfd8f5');
      }
    } else if (s.activity === 'umbrella') {
      const x = 46 + Math.round(Math.sin(frame / 30) * 6);
      wizard(x);
      box(x + 9, 40, 1, 13, '#c9c3b2');
      [[5, 7], [2, 13], [0, 17]].forEach(([inset, width], j) => box(x + 1 + inset, 36 + j, width, 1, '#d8433a'));
    } else if (s.activity === 'snowman') {
      wizard(44 + bob);
      box(60, 46, 9, 7, white);
      box(61, 41, 7, 5, white);
      box(62, 37, 5, 4, white);
      box(63, 38, 1, 1, '#1b1b24');
      box(65, 38, 1, 1, '#1b1b24');
      box(64, 39, 3, 1, '#ff8a2a');
      box(61, 41, 7, 1, '#d8433a');
    } else if (s.activity === 'coffee') {
      wizard(46);
      box(55, 51 - bob, 4, 4, '#f2f2f2');
      box(59, 52 - bob, 1, 2, '#f2f2f2');
      for (let i = 0; i < 3; i++) box(56 + Math.round(Math.sin((frame + i * 4) / 3)), 49 - bob - i * 2, 1, 1, 'rgba(255,255,255,0.7)');
    } else if (s.activity === 'garden') {
      const x = 46 + Math.round(Math.sin(frame / 40) * 4);
      wizard(x);
      box(x + 9, 51, 6, 4, '#8fa3b5');
      box(x + 15, 50, 2, 1, '#8fa3b5');
      for (let i = 0; i < 3; i++) box(x + 17 + i, 51 + ((frame + i * 2) % 6), 1, 1, '#8fd0ff');
      [['#ff7aa8', 67], ['#ffd75e', 72], ['#c79bff', 77]].forEach(([color, fx], i) => {
        box(fx, 52, 1, 4, '#2f6b3c');
        box(fx - 1 + ((frame >> 4) + i) % 2, 50, 3, 2, color);
      });
    } else if (s.activity === 'telescope') {
      wizard(50);
      for (let i = 0; i < 9; i++) box(60 + i, 47 - i * 0.6, 2, 3, '#c9a45c');
      box(63, 46, 1, 9, '#5a3a2a');
      box(61, 51, 1, 4, '#5a3a2a');
      box(65, 51, 1, 4, '#5a3a2a');
    } else {
      wizard(46);
      box(55, 48, 6, 4, '#e8dcc0');
      box(58, 48, 1, 4, '#8c3b3b');
      box(65, 54, 11, 2, '#5a3a2a');
      for (let i = 0; i < 7; i++) {
        const height = 3 + ((frame + i * 5) % 7) + (i > 1 && i < 5 ? 3 : 0);
        box(67 + i, 54 - height, 1, height, '#ff7a2a');
        box(67 + i, 54 - Math.ceil(height / 2), 1, Math.ceil(height / 2), '#ffd75e');
      }
    }

    // Weather in front of everything.
    if (wet) {
      for (let i = 0; i < 46; i++) {
        const y = (i * 29 + frame * 4) % GROUND;
        box((i * 17 + 3 - y / 4 + W) % W, y, 1, 3, 'rgba(160,200,255,0.75)');
      }
      // A flash every so often.
      if (s.weather === 'storm' && frame % 90 < 2) box(0, 0, W, H, 'rgba(235,240,255,0.55)');
    } else if (s.weather === 'snow') {
      for (let i = 0; i < 48; i++) {
        const y = (i * 31 + frame * (i % 2 ? 1 : 0.6)) % GROUND;
        box((i * 19 + Math.sin((frame + i * 9) / 8) * 3 + W) % W, y, 1, 1, '#fff');
      }
    } else if (s.weather === 'fog') {
      [30, 41, 50].forEach((y, i) => box(((frame * 0.15 * (i + 1)) % 30) - 30, y, W + 30, 4, 'rgba(210,218,228,0.35)'));
    }
  }

  const api = { W, H, scene, draw, clockMinutes, skyAt, weatherOf, activityAt, moonPhase };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TinyWorld = api;
})(typeof self !== 'undefined' ? self : this);
