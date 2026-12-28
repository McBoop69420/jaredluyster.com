// The board's tiny world: a pixel wizard whose day follows the real one. The
// sky, wind and weather match outside now; what the wizard does, and the caption,
// come from the next 12 hours of forecast. A pennant in team colours goes up on
// game days. Drawn on a 100x66 canvas shown at 5x.
// scene() decides what is happening; draw() paints one frame of it.
(function (root) {
  const W = 100, H = 66, GROUND = 52;
  const HOURS = 12;
  const LIKELY = 40;     // percent chance from which rain or snow is worth getting ready for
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
    if (code === 26) return 'overcast';
    if (code >= 27 && code <= 30) return 'cloudy';
    return 'clear';
  }

  // How hard it is coming down, or how much of the sky is cloud: 1 light, 2 usual, 3 heavy.
  function amountOf(icon) {
    const code = Number(icon);
    if ([8, 9, 13, 29, 30, 39, 45].includes(code)) return 1;
    return [40, 42, 43].includes(code) ? 3 : 2;
  }

  const WET = ['rain', 'snow', 'storm'];
  const isNumber = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

  // The hour from the string: the forecast place's own clock.
  function hourLabel(localIso) {
    const hour = Number(String(localIso || '').slice(11, 13));
    return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  // What the next 12 hours bring. The first entry is the hour we are in.
  //   next:  the first storm, or else the first rain or snow: { kind, at }
  //   dryAt: when it is next dry, or null
  function lookAhead(hourly) {
    const times = hourly?.validTimeLocal || [];
    const hours = times.slice(0, HOURS + 1).map((time, i) => {
      const chance = Number(hourly.precipChance?.[i]) || 0;
      const sky = weatherOf(hourly.iconCode?.[i]);
      const kind = WET.includes(sky) ? sky : hourly.precipType?.[i] === 'snow' ? 'snow' : 'rain';
      return { at: i ? hourLabel(time) : 'soon', chance, kind: chance >= LIKELY ? kind : null, temp: hourly.temperature?.[i] };
    });
    const temps = hours.map((h) => h.temp).filter(isNumber).map(Number);
    return {
      known: hours.length > 1,
      next: hours.find((h) => h.kind === 'storm') || hours.find((h) => h.kind) || null,
      dryAt: hours.find((h) => !h.kind)?.at || null,
      chance: Math.max(0, ...hours.map((h) => h.chance)),
      low: temps.length ? Math.min(...temps) : null,
      high: temps.length ? Math.max(...temps) : null
    };
  }

  // What the wizard does, and the forecast that has them doing it. In order: bed
  // from 11 to 6, what is falling now, what is on its way, then the day's routine.
  function plan({ hour, month, weather, sky, temp, wind, ahead }) {
    const { next, dryAt, low, high } = ahead;
    const now = isNumber(temp) ? Number(temp) : null;
    const when = (at) => (at === 'soon' ? 'soon' : `around ${at}`);
    const awake = (activity, caption) => ({ activity: hour >= 23 || hour < 6 ? 'sleep' : activity, caption });
    if (WET.includes(weather)) {
      const name = { rain: 'Rain', snow: 'Snow', storm: 'Storms' }[weather];
      const soon = dryAt === 'soon';
      const caption = !ahead.known ? name : dryAt ? `${name} ending ${when(dryAt)}` : `${name} for hours yet`;
      if (weather === 'snow') return awake(dryAt ? 'snowman' : 'shovel', caption);
      return awake(weather === 'rain' && soon ? 'puddles' : 'umbrella', caption);
    }
    if (next) {
      return awake({ rain: 'laundry', snow: 'wood', storm: 'boards' }[next.kind],
        `${{ rain: 'Rain', snow: 'Snow', storm: 'Storms' }[next.kind]} ${when(next.at)}`);
    }
    const growing = month >= 2 && month <= 10;
    const evening = sky === 'night' || hour >= 17;
    if (growing && low !== null && low <= 34 && (now === null || now > low)) return awake('cover', `Frost tonight, ${low}°`);
    if (now !== null && now >= 85 && !evening) return awake('lemonade', `Up to ${Math.max(now, high ?? now)}° today`);
    if (wind >= 18 && !evening) return awake('kite', `Windy, ${wind} mph`);
    if (low !== null && low <= 35 && now !== null && now - low >= 5) {
      return awake(evening ? 'fire' : 'wood', `Down to ${low}° tonight`);
    }
    const caption = !ahead.known ? '' : ahead.chance >= 20 ? `${ahead.chance}% chance of rain or snow` : 'No rain or snow ahead';
    if (hour < 10) return awake('coffee', caption);
    if (evening) return awake(sky === 'night' && weather === 'clear' ? 'telescope' : 'fire', caption);
    return awake(now === null || now >= 50 ? 'garden' : 'fire', caption);
  }

  // 0 is new, 0.5 is full.
  function moonPhase(date) {
    const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    return ((days / 29.530589) % 1 + 1) % 1;
  }

  // Forecasts to hold for checking a look (see `force`).
  const PRETEND = {
    rainsoon: { next: { kind: 'rain', at: '7 PM' } },
    snowsoon: { next: { kind: 'snow', at: '9 PM' } },
    stormsoon: { next: { kind: 'storm', at: '6 PM' } },
    ending: { dryAt: 'soon' },
    clearing: { dryAt: '6 PM' },
    frost: { low: 31, month: 3, temp: 48 },
    hot: { high: 93, temp: 90 },
    windy: { wind: 24 },
    mild: { temp: 65 }
  };

  function scene({ date, icon, temp, wind, sunrise, sunset, hourly, team, force = [] }) {
    const has = (list) => list.find((word) => force.includes(word));
    const sky = has(['dawn', 'day', 'dusk', 'night']) ||
      skyAt(date.getHours() * 60 + date.getMinutes(), clockMinutes(sunrise), clockMinutes(sunset));
    const forced = has(['clear', 'cloudy', 'overcast', 'rain', 'snow', 'fog', 'storm']);
    const weather = forced || weatherOf(icon);
    // A forced time of day stands for an hour of it, so every look can be checked.
    const hour = has(['sleep']) ? 2 : has(['dawn']) ? 7 : has(['day']) ? 13 : has(['dusk']) ? 18 :
      has(['night']) ? 21 : date.getHours();
    const pretend = PRETEND[has(Object.keys(PRETEND))];
    const ahead = pretend || forced
      ? { known: true, next: null, dryAt: null, chance: 0, low: null, high: null, ...pretend }
      : lookAhead(hourly);
    const degrees = pretend?.temp ?? temp;
    const known = isNumber(degrees);
    const speed = pretend?.wind ?? (Number(wind) || 0);
    const look = has(['sleep']) ? 'night' : sky;
    return {
      sky: look,
      weather,
      amount: forced ? 2 : amountOf(icon),
      wind: speed,
      ...plan({ hour, month: pretend?.month ?? date.getMonth(), weather, sky: look, temp: degrees, wind: speed, ahead }),
      cold: known ? Number(degrees) <= 45 : weather === 'snow',
      freezing: known && Number(degrees) <= 32,
      thaw: known && Number(degrees) > 34,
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
    const grey = wet || s.weather === 'snow' || s.weather === 'fog' || s.weather === 'overcast';
    const lean = Math.min(2, s.wind / 12);   // how far the wind pushes things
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
      [[0, 6, 1], [38, 12, 0.7], [70, 4, 0.85], [104, 16, 0.6]].slice(0, grey || s.amount > 1 ? 4 : 2).forEach(([at, y, speed]) => {
        const x = ((at + frame * speed * (0.06 + lean * 0.12)) % (W + 28)) - 24;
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
    for (let i = 0; i < 26; i++) box((i * 41 + 5) % W, GROUND + 4 + (i * 7) % 9, 1, 2, s.freezing ? (dark ? '#7f93ad' : '#dcebf2') : dark ? '#2a4f38' : '#6fae55');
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
        box(28 + age * (0.15 + lean * 0.5) + Math.sin(age / 3), 20 - age / 2, age > 12 ? 3 : 2, 2, `rgba(225,228,236,${0.6 - age / 45})`);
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
    } else if (s.activity === 'puddles') {
      // The rain is nearly over: jumping in what it left.
      const jump = [0, 2, 4, 5, 4, 2, 0, 0, 0, 0][frame % 10];
      box(43, 57, 16, 2, dark ? '#3a5a86' : '#7fb4dd');
      sprite(WIZARD, 46, 44 - jump, colors);
      if (frame % 10 > 5) [[42, 54], [44, 52], [57, 52], [59, 54]].forEach(([x, y]) => box(x, y, 1, 2, '#bfe0f7'));
    } else if (s.activity === 'laundry') {
      // Rain on the way: getting the washing in.
      box(43, 38, 1, 16, '#6b4a34');
      box(80, 38, 1, 16, '#6b4a34');
      box(43, 39, 38, 1, '#d8d3c4');
      [['#d8433a', 60], ['#f2f2f2', 67], ['#6ab8ff', 74]].forEach(([color, x], i) => {
        const sway = Math.round(Math.sin(frame / 4 + i) * (0.5 + lean / 2));
        box(x, 40, 5, 4, color);
        box(x + sway, 44, 5, 3, color);
      });
      wizard(47);
      box(55, 41 + bob, 2, 6, '#efbd98');
      box(56, 40 + bob, 3, 5, '#ffd75e');
      box(58, 53, 8, 4, '#b98d5a');
      box(59, 52, 6, 1, '#f2f2f2');
    } else if (s.activity === 'wood') {
      // Snow or a cold night on the way: splitting firewood.
      const up = frame % 12 < 7;
      wizard(46);
      box(58, 53, 7, 4, '#5a3a2a');
      box(58, 53, 7, 1, '#c79a6a');
      if (up) {
        box(60, 49, 3, 4, '#c79a6a');
        for (let i = 0; i < 6; i++) box(54 + i / 2, 50 - i, 1, 1, '#8a5a3a');
        box(56, 42, 4, 3, '#b9c6d8');
      } else {
        box(57, 50, 1, 3, '#c79a6a');
        box(65, 50, 1, 3, '#c79a6a');
        box(54, 50, 6, 1, '#8a5a3a');
        box(59, 49, 3, 4, '#b9c6d8');
      }
      [[70, 54], [74, 54], [78, 54], [72, 51], [76, 51], [74, 48]].forEach(([x, y]) => {
        box(x, y, 3, 3, '#8a5a3a');
        box(x + 1, y + 1, 1, 1, '#e0b987');
      });
    } else if (s.activity === 'boards') {
      // Storms on the way: boarding up the window.
      box(20, 41, 12, 2, '#c79a6a');
      box(20, 45, 12, 2, '#b3865a');
      wizard(36);
      const hit = frame % 8 < 3;
      box(hit ? 32 : 34, hit ? 45 : 42, 3, 2, '#b9c6d8');
      box(hit ? 35 : 36, hit ? 46 : 44, 2, hit ? 1 : 4, '#8a5a3a');
      box(50, 54, 12, 2, '#c79a6a');
      box(52, 52, 12, 2, '#b3865a');
    } else if (s.activity === 'cover') {
      // Frost on the way: a blanket over the flowers.
      wizard(48 + bob);
      [['#ff7aa8', 76], ['#ffd75e', 81]].forEach(([color, x]) => {
        box(x, 52, 1, 4, '#2f6b3c');
        box(x - 1, 50, 3, 2, color);
      });
      box(60, 49, 12, 1, '#a9c9ee');
      box(59, 50, 14, 6, '#8fb4e0');
      for (let i = 0; i < 4; i++) box(60 + i * 4, 50, 1, 6, '#f2f6fa');
      box(57, 50, 3, 1, '#8fb4e0');
    } else if (s.activity === 'lemonade') {
      // Heat: under a parasol with a cold drink.
      box(62, 34, 1, 22, '#d8d3c4');
      [[7, 5], [3, 13], [0, 19]].forEach(([inset, width], j) => box(53 + inset, 33 + j, width, 1, j % 2 ? '#fff' : '#ff7a5a'));
      wizard(50);
      box(59, 50 - bob, 3, 5, '#ffe45e');
      box(59, 49 - bob, 3, 1, '#fff');
      box(61, 47 - bob, 1, 3, '#ff5a7a');
    } else if (s.activity === 'kite') {
      wizard(44);
      const kx = 68 + Math.round(Math.sin(frame / 7) * 3), ky = 24 + Math.round(Math.sin(frame / 5) * 2);
      for (let i = 0; i <= 20; i++) box(53 + (kx - 53) * i / 20, 50 + (ky + 4 - 50) * i / 20 + Math.sin(i / 20 * Math.PI) * 3, 1, 1, '#e8e4d8');
      for (let i = -4; i <= 4; i++) box(kx - (4 - Math.abs(i)), ky + i, (4 - Math.abs(i)) * 2 + 1, 1, i < 0 ? '#ff5a4a' : '#ffd75e');
      for (let i = 1; i < 6; i++) box(kx + i + Math.sin((frame + i * 2) / 2), ky + 4 + i, 1, 1, '#ff5a4a');
    } else if (s.activity === 'shovel') {
      // Snow with no end in sight: keeping the path clear.
      const dig = frame % 14 < 7;
      wizard(44);
      for (let i = 0; i < 7; i++) box(53 + i, (dig ? 48 : 50) + (dig ? i : -i / 2), 1, 1, '#8a5a3a');
      box(59, dig ? 54 : 46, 5, 2, '#b9c6d8');
      if (!dig) box(60, 44, 4, 2, white);
      for (let i = 0; i < 5; i++) box(70 + i, 56 - i * 2, 14 - i * 2, 2, white);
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
      for (let i = 0; i < [0, 20, 46, 80][s.amount]; i++) {
        const y = (i * 29 + frame * 4) % GROUND;
        box((i * 17 + 3 - y * (0.1 + lean * 0.3) + W * 2) % W, y, 1, 3, 'rgba(160,200,255,0.75)');
      }
      // A flash every so often.
      if (s.weather === 'storm' && frame % 90 < 2) box(0, 0, W, H, 'rgba(235,240,255,0.55)');
    } else if (s.weather === 'snow') {
      for (let i = 0; i < [0, 22, 48, 80][s.amount]; i++) {
        const y = (i * 31 + frame * (i % 2 ? 1 : 0.6)) % GROUND;
        box((i * 19 + Math.sin((frame + i * 9) / 8) * 3 - y * lean * 0.4 + W * 2) % W, y, 1, 1, '#fff');
      }
    } else if (s.weather === 'fog') {
      [30, 41, 50].forEach((y, i) => box(((frame * 0.15 * (i + 1)) % 30) - 30, y, W + 30, 4, 'rgba(210,218,228,0.35)'));
    }
  }

  const api = { W, H, scene, draw, clockMinutes, skyAt, weatherOf, lookAhead, moonPhase };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TinyWorld = api;
})(typeof self !== 'undefined' ? self : this);
