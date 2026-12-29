// The board's tiny world: a pixel wizard whose day follows the real one. The
// sky, wind and weather match outside now; what the wizard does
// comes from the next 12 hours of forecast. The yard is one fixed place: what stands in it is always there, and
// only the wizard and what they carry change. Drawn on a 100x66 canvas shown at 5x.
// scene() decides what is happening; draw() paints one frame of it.
(function (root) {
  const W = 100, H = 66, GROUND = 52;
  // The canvases it is drawn on. The wide tile is closer in: it starts `top` rows
  // down, and the sun, moon and clouds come down to where they can be seen.
  const NORMAL = { width: W, height: H, top: 0 };
  const WIDE = { width: 142, height: 44, top: 17 };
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

  // What the next 12 hours bring. The first entry is the hour we are in.
  //   next:  'storm' if one is coming, or else the first of 'rain' or 'snow', or null
  //   dryIn: how many hours until it is dry, or -1 if it won't be
  function lookAhead(hourly) {
    const kinds = (hourly?.validTimeLocal || []).slice(0, HOURS + 1).map((_, i) => {
      const sky = weatherOf(hourly.iconCode?.[i]);
      const kind = WET.includes(sky) ? sky : hourly.precipType?.[i] === 'snow' ? 'snow' : 'rain';
      return Number(hourly.precipChance?.[i]) >= LIKELY ? kind : null;
    });
    return {
      next: kinds.includes('storm') ? 'storm' : kinds.find(Boolean) || null,
      dryIn: kinds.indexOf(null)
    };
  }

  // Months when there are flowers out: March to November.
  const isGrowing = (month) => month >= 2 && month <= 10;

  // Months when there are leaves to rake: October and November.
  const isFall = (month) => month === 9 || month === 10;

  // What the wizard does. In order: bed from 11 to 6, what is falling now, what is
  // on its way, then the day's routine.
  function activityFor({ hour, weather, sky, temp, wind, ahead, fall }) {
    const { next, dryIn } = ahead;
    const now = isNumber(temp) ? Number(temp) : null;
    if (hour >= 23 || hour < 6) return 'sleep';
    if (weather === 'snow') return dryIn >= 0 ? 'snowman' : 'shovel';
    if (weather === 'storm') return 'lightning';
    if (WET.includes(weather)) return weather === 'rain' && dryIn === 0 ? 'puddles' : 'spell';
    if (weather === 'fog') return 'lantern';
    if (next === 'rain' || next === 'storm') return 'laundry';
    const evening = sky === 'night' || hour >= 17;
    if (now !== null && now >= 85 && !evening) return 'lemonade';
    if (wind >= 18 && !evening) return 'kite';
    if (hour < 10) return 'coffee';
    if (evening) return sky === 'night' && weather === 'clear' ? 'telescope' : 'fire';
    if (fall && (now === null || now >= 40)) return 'rake';
    if (now !== null && now <= 32) return 'skate';
    return now === null || now >= 50 ? 'garden' : 'fire';
  }

  // 0 is new, 0.5 is full.
  function moonPhase(date) {
    const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    return ((days / 29.530589) % 1 + 1) % 1;
  }

  // Decorations that take turns, a week each.
  const SUMMER = ['watermelon', 'sailboats', 'fish'], SEPTEMBER = ['schoolbuses', 'footballs', 'apples', 'corn'],
    OCTOBER = ['leaves', 'pumpkins', 'acorns', 'leaves'], NOVEMBER = ['mugs', 'plaid', 'pies', 'turkeys'],
    CHRISTMAS = ['stockings', 'garland', 'canes', 'stockings'];

  // What the cottage and the pine are dressed for: a holiday, or else the season.
  function holidayOn(date) {
    const year = date.getFullYear(), today = new Date(year, date.getMonth(), date.getDate());
    const between = (m1, d1, m2, d2) => today >= new Date(year, m1, d1) && today <= new Date(year, m2, d2);
    const weeksSince = (month, day) => Math.floor(Math.round((today - new Date(year, month, day)) / 86400000) / 7);
    const thanksgiving = 22 + (4 - new Date(year, 10, 1).getDay() + 7) % 7;
    if (between(11, 27, 11, 31) || between(0, 1, 0, 1)) return 'newyear';
    if (between(1, 1, 1, 14)) return 'valentine';
    if (between(2, 4, 2, 17)) return 'stpatrick';
    if (between(5, 27, 6, 4)) return 'july4';
    if (between(9, 1, 9, 31)) return OCTOBER[Math.min(weeksSince(9, 1), OCTOBER.length - 1)];
    if (between(10, 1, 10, thanksgiving)) {
      // Counted back from Thanksgiving, so the turkeys have the week that ends with it.
      return NOVEMBER[NOVEMBER.length - 1 - Math.floor((thanksgiving - date.getDate()) / 7)];
    }
    if (between(10, thanksgiving + 1, 11, 26)) {
      // Counted back from December 26. The first turn also has the odd days before the last four weeks.
      const weeksLeft = Math.floor(Math.round((new Date(year, 11, 26) - today) / 86400000) / 7);
      return CHRISTMAS[CHRISTMAS.length - 1 - Math.min(weeksLeft, CHRISTMAS.length - 1)];
    }
    if (between(0, 2, 2, 3)) return 'winter';
    if (between(2, 18, 4, 31)) return 'spring';
    if (between(5, 1, 5, 30)) return 'june';
    if (between(6, 5, 7, 31)) return SUMMER[weeksSince(6, 5) % SUMMER.length];
    // September. Its last turn, like October's, runs to the end of the month.
    return SEPTEMBER[Math.min(weeksSince(8, 1), SEPTEMBER.length - 1)];
  }

  // Forecasts to hold for checking a look (see `force`).
  const PRETEND = {
    rainsoon: { next: 'rain' },
    stormsoon: { next: 'storm' },
    ending: { dryIn: 0 },
    clearing: { dryIn: 2 },
    hot: { temp: 90 },
    icy: { temp: 20 },
    windy: { wind: 24 },
    mild: { temp: 65 }
  };

  function scene({ date, icon, temp, wind, sunrise, sunset, hourly, force = [] }) {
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
      ? { next: null, dryIn: -1, ...pretend }
      : lookAhead(hourly);
    const degrees = pretend?.temp ?? temp;
    const known = isNumber(degrees);
    const speed = pretend?.wind ?? (Number(wind) || 0);
    const holiday = has(Object.keys(DECOR)) || holidayOn(date);
    const look = has(['sleep']) ? 'night' : sky;
    return {
      sky: look,
      weather,
      amount: forced ? 2 : amountOf(icon),
      wind: speed,
      activity: activityFor({ hour, weather, sky: look, temp: degrees, wind: speed, ahead, fall: force.includes('fall') || isFall(date.getMonth()) }),
      cold: known ? Number(degrees) <= 45 : weather === 'snow',
      freezing: known && Number(degrees) <= 32,
      thaw: known && Number(degrees) > 34,
      sign: !known || holiday === 'newyear' ? null : signFor(Number(degrees)),
      growing: isGrowing(date.getMonth()),
      holiday,
      newYear: date.getFullYear() + (date.getMonth() > 5 ? 1 : 0),   // the one just begun, or about to
      moon: moonPhase(date)
    };
  }

  const SKIES = {
    dawn: ['#263974', '#7a5284', '#ff8752'],
    day: ['#2593f6', '#50b3ff', '#89d5fd'],
    dusk: ['#1b1a58', '#723264', '#f85c24'],
    night: ['#020822', '#061237', '#0e1e4a']
  };
  const GREY = { day: ['#4f667e', '#6f89a3', '#899fb3'], night: ['#080d1a', '#0f1626', '#172034'] };

  // Holiday and seasonal dress. eave hangs along the roof and tree is hung on the pine: a small
  // shape and the colours it comes in. top goes on the pine and door on the door.
  // eaveAt and treeAt say where to hang things. pins hold up the streamers along the roof, or hang at pinsAt,
  // in one set of colours or taking turns through several. Dots are lights, and twinkle after dark.
  const DOT = ['x'];
  const PAPER = ['x', 'x'], run = (value, n) => Array(n).fill(value);   // one step of a paper streamer
  const THREAD = ['x'];   // one dot of a line or a stripe; unlike DOT, not a light
  const STAR = ['.x.', 'xxx', '.x.'];
  const WREATH = ['.xx.', 'x..x', 'x..x', '.oo.'];
  // Where paper streamers go: three curves along the roof, and one round each tier of the pine.
  const ROOFLINE = run(0, 31).map((_, i) => [5 + i, 36 + [0, 1, 2, 3, 3, 3, 3, 3, 2, 1][i % 10]]);
  const EDGE = run(0, 32).map((_, i) => [5 + i, 36]);   // a straight line under the roof, to hang things from
  const TIERS = [[85, 31, 8], [84, 38, 10], [83, 45, 12]].flatMap(([x, y, n]) => run(0, n).map((_, i) => [x + i, y + Math.round(2 * Math.sin(i / (n - 1) * Math.PI / 2))]));
  const tiers = (a, b, c) => [...run(a, 8), ...run(b, 10), ...run(c, 12)];
  // Streamers in three colours, one to a curve and one to a tier.
  const streamers = (a, b, c) => ({
    eave: [PAPER, ...run(a, 10), ...run(b, 10), ...run(c, 11)], eaveAt: ROOFLINE,
    tree: [PAPER, ...tiers(a, b, c)], treeAt: TIERS
  });
  // A banner on the roof has room for four of these, 3 wide and 5 tall. Without a text it shows the new year.
  const GLYPHS = { B: 'xx.x.xxx.x.xxx.', H: 'x.xx.xxxxx.xx.x', O: 'xxxx.xx.xx.xxxx', T: 'xxx.x..x..x..x.', W: 'x...xx...xx.x.xx.x.x.x.x.', Y: 'x.xx.x.x..x..x.', ' ': '.....', R: 'xx.x.xxx.x.xx.x', ...['xxxx.xx.xx.xxxx', '.x.xx..x..x.xxx', 'xxx..xxxxx..xxx', 'xxx..xxxx..xxxx', 'x.xx.xxxx..x..x',
    'xxxx..xxx..xxxx', 'xxxx..xxxx.xxxx', 'xxx..x..x..x..x', 'xxxx.xxxxx.xxxx', 'xxxx.xxxx..xxxx'] };
  // A row of shapes hung from a line under the roof, with the pine left bare.
  const FOUR = [5, 13, 21, 29], FIVE = [6, 12, 18, 24, 31];
  const hung = (shape, colors, xs, line = '#f5f5f5') => ({ eave: [THREAD, line], eaveAt: EDGE, pins: [shape, colors], pinsAt: xs.map((x) => [x, 37]) });
  // A garland of small fall leaves, as dots of [x, y, colour]: draped along the roof, and round each tier of the pine.
  const FALL = ['#e0301e', '#ffc23d', '#ff7a1a', '#ffc23d', '#e0301e', '#ff7a1a'];
  const dots = (rows, x, y, color) => rows.flatMap((row, j) => [...row].flatMap((c, i) => c === 'x' ? [[x + i, y + j, color]] : []));
  const ROOF_LEAVES = run(0, 15).flatMap((_, i) =>
    dots(i % 2 ? ['xx.', 'xxx', '.x.'] : ['.xx', 'xxx', '.x.'], 5 + i * 2, 35 + [0, 1, 3, 3, 2][i % 5], FALL[i * 5 % 6]));
  const PINE_LEAVES = [[0, 8], [8, 10], [18, 12]].flatMap(([start, n], tier) => TIERS.slice(start, start + n).flatMap(([x, y], i) =>
    i % 2 ? [] : dots(i % 4 ? ['xx.', '.xx'] : ['.xx', 'xx.'], x - 1, y, FALL[(i / 2 + tier * 2) % 6])));
  // The Christmas pine: lights, balls and a big star.
  const LIT_PINE = { tree: [DOT, '#e8142c', '#ffd450', '#3d8bff', '#ff8bd0'], balls: ['#e8142c', '#ffd450', '#3d8bff'],
    treeAt: [[88, 31], [86, 34], [90, 33], [88, 37], [91, 39], [85, 40], [88, 44], [84, 46], [92, 47], [88, 48]],
    ballsAt: [[87, 31], [85, 33], [90, 33], [86, 38], [90, 39], [83, 40], [87, 44], [91, 45], [83, 47], [88, 47]],
    top: [['..x..', 'xxxxx', '.xxx.', 'xx.xx'], { x: '#ffd450' }] };
  const RAINBOW = ['#e8143c', '#ffd450', '#1fb545', '#2f6bff'];
  // What the banner says when it is below 32 or above 85, whatever the season has there,
  // except the year at New Year.
  const SIGNS = {
    cold: { text: 'BRRR', paper: '#f5f5f5', ink: '#2f6bff' },
    bitter: { text: 'WHY', paper: '#f5f5f5', ink: '#2f6bff' },
    heat: { text: 'TOO HOT', paper: '#fff0c2', ink: '#e8301c' },
    scorching: { text: 'WHY', paper: '#fff0c2', ink: '#e8301c' }
  };
  const signFor = (temp) => temp < 20 ? 'bitter' : temp < 32 ? 'cold' : temp > 95 ? 'scorching' : temp > 85 ? 'heat' : null;
  const DECOR = {
    winter: { banner: SIGNS.cold, ...streamers('#2f6bff', '#f5f5f5', '#2fd0d6') },
    spring: hung(['..r..', '.rrr.', 'rxxxr', '.xkx.', '.xxx.'],
      ['#e8143c', '#2f6bff', '#8a3ffc', '#ff7a1a', '#1fb545'].map((r) => ({ r, x: '#fff0c2', k: '#151520' })), FIVE),
    watermelon: hung(['rrrrrrr', 'rkrrrkr', 'wrrkrrw', 'gwwwwwg', '.ggggg.'], { r: '#ff3b5c', k: '#151520', w: '#d8f5b0', g: '#1f9a3a' }, FOUR),
    sailboats: hung(['..s..', '.wsc.', 'wwscc', '..s..', 'hhhhh', '.hhh.'],
      [['#ff4c4c', '#2f6bff'], ['#1fc8c0', '#e8143c'], ['#ffd450', '#1fb545'], ['#8a3ffc', '#ff5fa2'], ['#ff8a1e', '#2f6bff']].map(([c, h]) => ({ c, h, s: '#5a3214', w: '#f5f5f5' })), FIVE, '#ece4d0'),
    fish: hung(['..xx...', '.xxxx.x', 'xkxoxxx', '.xxxx.x', '..xx...'],
      [['#ff8a1e', '#f5f5f5'], ['#2f6bff', '#ffd450'], ['#ff5fa2', '#f5f5f5'], ['#1fb545', '#ffd450']].map(([x, o]) => ({ x, o, k: '#151520' })), FOUR),
    schoolbuses: hung(['yyyyyy.', 'ywywyw.', 'yyyyyyy', 'kkkkkkk', 'yyyyyyr', '.k..k..'], { y: '#ffb81e', w: '#a3e2fd', k: '#151520', r: '#ff4c4c' }, FOUR),
    footballs: hung(['...bbb...', '.wbbbbbw.', 'bwbwwwbwb', '.wbbbbbw.', '...bbb...'], { b: '#6b2a0c', w: '#f5f5f5' }, [5, 16, 27]),
    apples: hung(['..sg.', 'xxsxx', 'xwxxx', 'xxxxx', '.x.x.'],
      ['#e8143c', '#7ed321', '#e8143c', '#ffc21e', '#e8143c'].map((x) => ({ x, w: '#f5f5f5', s: '#5a3214', g: '#1fb545' })), FIVE),
    corn: hung(['..y..', '.yoy.', '.oyo.', 'gyoyg', 'ggogg', '.ggg.'], { y: '#ffd450', o: '#f0a81e', g: '#3fae4a' }, FIVE),
    stockings: { ...hung(['wwwww..', 'wwwww..', '.xxx...', '.xxx...', '.xxxxx.', '.xxxxxw', '..xxxww'], ['#e8142c', '#1a8f3c'].map((x) => ({ x, w: '#f5f5f5' })), FOUR, '#12702c'), ...LIT_PINE },
    canes: { ...hung(['.rwwr.', 'rr..rw', 'ww..ww', 'rr....', 'ww....', 'rr....', 'ww....'], { r: '#e8142c', w: '#f5f5f5' }, FOUR, '#e8142c'), ...LIT_PINE },
    garland: { eave: [PAPER, '#12702c', '#1f8a3a'], eaveAt: ROOFLINE,
      lights: [DOT, '#fff3c0', '#fff3c0', '#b08a3a'], lightsAt: ROOFLINE.map(([x, y], i) => [x, y + i % 2]).filter((_, i) => i % 3 === 1),
      pins: [['rr.rr', 'rrdrr', 'rr.rr', '.r.r.'], { r: '#e8142c', d: '#8a0c1a' }], door: [WREATH, { x: '#2fae4a', o: '#e8142c' }], ...LIT_PINE },
    newyear: { banner: { paper: '#f5f5f5', ink: '#d4145a' }, ...streamers('#ffd450', '#ff3d8b', '#2fd0d6'), top: [STAR, { x: '#ffd450' }] },
    valentine: { ...streamers('#ff5c9a', '#ff5c9a', '#ff5c9a'), pins: [['.x.x.', 'xxxxx', 'xxxxx', '.xxx.', '..x..'], { x: '#e8143c' }],
      top: [['.xx.xx.', 'xxxxxxx', 'xxxxxxx', '.xxxxx.', '..xxx..', '...x...'], { x: '#e8143c' }] },
    stpatrick: { ...streamers('#ff8a1e', '#f5f5f5', '#ff8a1e'), eave: [THREAD, '#ffd450'], eaveAt: EDGE,
      pins: [['.xxx.', '.xxx.', '.kgk.', 'xxxxx'], { x: '#1fb545', k: '#151520', g: '#ffd450' }], pinsAt: [5, 11, 18, 25, 31].map((x) => [x, 37]),
      top: [['..xxxxx..', '..xxxxx..', '..xxxxx..', '..kkgkk..', 'xxxxxxxxx'], { x: '#1fb545', k: '#151520', g: '#ffd450' }] },
    june: { eave: [THREAD, ...RAINBOW.flatMap((color) => run(color, 31))], eaveAt: RAINBOW.flatMap((_, j) => ROOFLINE.map(([x, y]) => [x, y - 1 + j])),
      tree: [THREAD, ...tiers('#e8143c', '#ffd450', '#2f6bff'), ...tiers('#ff8a1e', '#1fb545', '#8a3ffc')], treeAt: [...TIERS, ...TIERS.map(([x, y]) => [x, y + 1])],
      top: [['..g.g..', '.ggggg.', 'kkkkkkk', '.kkkkk.', '.kkkkk.', '..kkk..'], { g: '#ffd450', k: '#151520' }] },
    july4: { ...streamers('#e8143c', '#f5f5f5', '#1f4fe0'), eaveAt: [], pinsAt: [[5, 36], [16, 36], [27, 36]],
      pins: [['rrwbbbbwrr', 'rrwwbbwwrr', 'rrwwwwwwrr', '.rrrwwrrr.', '..rrrrrr..'], { r: '#e8143c', w: '#f5f5f5', b: '#1f4fe0' }] },
    leaves: { eave: [THREAD, ...ROOF_LEAVES.map((dot) => dot[2])], eaveAt: ROOF_LEAVES, tree: [THREAD, ...PINE_LEAVES.map((dot) => dot[2])], treeAt: PINE_LEAVES },
    pumpkins: hung(['...g...', '.oxoxo.', 'oxoxoxo', 'oxoxoxo', '.oxoxo.'],
      [['#ff7a1a', '#d95a0c'], ['#f4ead0', '#d3c199']].map(([o, x]) => ({ o, x, g: '#1f7a34' })), FOUR),
    acorns: hung(['...s...', '.ccdcd.', 'cdcdcdc', '.nnnnn.', '.nlnnn.', '..nnn..', '...n...'], { s: '#2f1608', c: '#4a2410', d: '#7a4a22', n: '#e8902a', l: '#ffd08a' }, FOUR),
    mugs: hung(['.s.s...', 's.s....', 'ccccc..', 'xxxxxxx', 'xwwwx.x', 'xxxxxxx', '.xxx...'],
      ['#d8241f', '#1f8a8a', '#ff7a1a', '#8a2a6a'].map((x) => ({ x, w: '#ffc23d', c: '#4a2410', s: '#f5f5f5' })), FOUR),
    plaid: hung(['aabbaab', 'aabbaab', '.bccbb.', '.bccbb.', '..bba..', '...b...'],
      [{ a: '#e8283a', b: '#8a1420', c: '#1c1216' }, { a: '#ffc23d', b: '#c9781a', c: '#6b3410' }], FOUR),
    pies: hung(['..s.s.s..', '.s.s.s...', '..ccccc..', '.ccvcvcc.', 'cdcdcdcdc', '.ttttttt.', '..ttttt..'], { s: '#f5f5f5', c: '#ffd58c', d: '#b5651d', v: '#c2182f', t: '#c9ced8' }, [5, 16, 27]),
    turkeys: hung(['..rrrrr..', '.rgggggr.', 'rggbbbggr', 'rgbwbwbgr', 'rgbbobbgr', '.gbbbbbg.', '..bbbbb..', '...o.o...'], { r: '#d8241f', g: '#ffc23d', b: '#5e3016', w: '#f5f5f5', o: '#ff7a1a' }, [5, 16, 27])
  };

  // The darker patches on the moon's face.
  const MOON_SEAS = [
    '.............',
    '.............',
    '....ooo......',
    '...oooo.oo...',
    '..ooo...ooo..',
    '..oo.....oo..',
    '..ooo........',
    '...oo....o...',
    '.............',
    '......oo.....',
    '.....oo......',
    '.............',
    '.............'
  ];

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

  // The same wizard lying back, feet to the right.
  const LOUNGING = [
    'hh...hh...........',
    '.hhhhh............',
    '.hhyhh............',
    '..hhhssk..........',
    '..hhsssss.........',
    '.hh.wwww..........',
    '.h.rwwwwr.........',
    '...rrwwrrrr.......',
    '....rrrrrrrr....b.',
    '.....rrrrrrrrrrbb.',
    '......rrrrrrrrrbb.'
  ];

  const STRIKE = 90;   // frames from one lightning to the next

  // Lost in the fog: up the yard, a look both ways, and back again.
  const STROLL = 200, LOOK = 48;   // frames spent on each
  function strollAt(frame) {
    const t = frame % (2 * (STROLL + LOOK)), back = t >= STROLL + LOOK, u = t % (STROLL + LOOK);
    const walking = u < STROLL, along = Math.round(32 * Math.min(1, u / STROLL));
    // Looking about, he turns every 12 frames, and ends up facing the way he goes next.
    const turned = walking ? false : Math.floor((u - STROLL) / 12) % 2 === 1;
    return { x: 38 + (back ? 32 - along : along), left: back !== turned, walking };
  }

  // Raking: the pile grows, he jumps into it, sits a while, and hops out of what is left.
  const RAKED = 200, READY = 212, LANDED = 222, OUT = 278, BACK = 286, RAKING = 300;   // the frame each part ends on

  // Skating: he freezes some ice, goes round it three times, spins, and lets it melt.
  const FROZEN = 24, ROUND = 88, SPIN = FROZEN + 3 * ROUND, MELT = SPIN + 28, SKATING = MELT + 24;   // the frame each part starts on, but ROUND

  // Places are given as on the NORMAL canvas: the view runs from `left`, and what
  // stands at the pine's end is `far` further on.
  function draw(ctx, s, frame, snow, { width: view, top } = NORMAL) {
    const far = Math.round((view - W) * 0.28), left = -Math.round((view - W) * 0.36), times = view / W;
    const sunX = top ? 117 : 80;   // the sun or moon: past the pine when closer in, clear of the kite
    const box = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x) - left, Math.round(y) - top, w, h); };
    const across = (x) => left + ((x % view) + view) % view;   // anywhere along the view, coming round at its end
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
    const band = Math.floor(GROUND / 3) - Math.round(top / 3);
    bands.forEach((color, i) => box(left, top + i * band, view, i === 2 ? GROUND - top - 2 * band : band, color));

    if (!grey) {
      if (dark) {
        for (let i = 0; i < 34 * times; i++) {
          if ((frame + i * 7) % 40 > 2) box(across(i * 37 + 11), top + (i * 23 + 3) % (34 - top / 2), 1, 1, i % 3 ? '#798ccc' : '#f5f5f5');
        }
        // The moon in tonight's phase: lit from the right while waxing. The unlit
        // part is barely lighter than the sky.
        const k = Math.cos(2 * Math.PI * s.moon);
        for (let y = -6; y <= 6; y++) {
          const half = Math.round(Math.sqrt(41 - y * y)), edge = k * (half + 0.5);
          for (let x = -half; x <= half; x++) {
            const lit = s.moon < 0.5 ? x >= edge : x <= -edge;
            box(sunX + x, (top ? 26 : 12) + y, 1, 1, !lit ? '#0a1335' : MOON_SEAS[y + 6][x + 6] === 'o' ? '#e0d194' : '#fbf1b9');
          }
        }
      } else {
        const y = s.sky === 'day' ? (top ? 26 : 10) : top ? 36 : 27;
        box(sunX - 3, y - 4, 7, 9, '#ffd450');
        box(sunX - 4, y - 3, 9, 7, '#ffd450');
        if (s.sky === 'day') [[0, y - 8], [0, y + 7], [-8, y], [8, y]].forEach(([x, py]) => box(sunX + x, py, 1, 2, '#ffe48a'));
      }
    }

    if (s.weather !== 'clear') {
      const cloud = grey ? (dark ? '#253049' : '#b4c3d4') : (dark ? '#1c2852' : '#e0ecf8');
      [[0, 6, 1], [38, 12, 0.7], [70, 4, 0.85], [104, 16, 0.6]].slice(0, grey || s.amount > 1 ? 4 : 2).forEach(([at, y, speed]) => {
        for (let i = 0; i < times; i++) {
          const x = left + ((at + (W + 28) * i + frame * speed * (0.06 + lean * 0.12)) % ((W + 28) * times)) - 24;
          box(x, top + y + 3, 24, 4, cloud);
          box(x + 4, top + y + 1, 9, 3, cloud);
          box(x + 11, top + y, 8, 4, cloud);
        }
      });
    }

    // Far hills.
    for (let x = left; x < left + view; x++) {
      const top = Math.round(42 + 4 * Math.sin(x / 13) + 2 * Math.sin(x / 5.5));
      box(x, top, 1, GROUND - top, dark ? '#0a1c39' : s.sky === 'day' ? '#467e68' : '#39395e');
    }

    // Ground, and the snow lying on it.
    box(left, GROUND, view, H - GROUND, dark ? '#133726' : '#3a822d');
    box(left, GROUND, view, 2, dark ? '#1d4a2e' : '#62bc3c');
    for (let i = 0; i < 26 * times; i++) box(across(i * 41 + 5), GROUND + 4 + (i * 7) % 9, 1, 2, s.freezing ? (dark ? '#6d8bb3' : '#c8e6f4') : dark ? '#1d4a2e' : '#62bc3c');
    const white = dark ? '#9aafdb' : '#d9e9fd';
    if (snow > 0) box(left, GROUND, view, Math.min(H - GROUND, Math.ceil(snow)), white);

    // The cottage.
    box(8, 36, 26, 17, dark ? '#503c46' : '#c8854f');
    for (let i = 0; i < 11; i++) box(5 + i * 1.5, 35 - i, 32 - i * 3, 1, dark ? '#461726' : '#862323');
    box(27, 22, 4, 8, dark ? '#413a46' : '#8b7782');
    if (snow > 0) {
      for (let i = 6; i < 11; i++) box(5 + i * 1.5, 35 - i, 32 - i * 3, 1, white);
      box(27, 21, 4, 2, white);
    }
    box(12, 42, 6, 11, '#472415');
    box(16, 47, 1, 1, '#ffd450');
    const glow = lamps && !asleep;
    box(22, 40, 8, 7, '#372218');
    box(23, 41, 6, 5, glow ? '#ffcd6b' : dark ? '#111833' : '#a3e2fd');
    box(26, 41, 1, 5, '#372218');
    // Holiday dress: hung shapes run through their colours, and lights twinkle after dark.
    const decor = DECOR[s.holiday];
    const hang = ([shape, ...shades], spots) => spots.forEach(([x, y], i) =>
      sprite(shape, x, y, { x: shades[(i + (shape === DOT && lamps ? frame >> 3 : 0)) % shades.length] }));
    const banner = SIGNS[s.sign] || decor.banner;
    if (banner) {
      // Letters are five rows tall and as wide as they need; the sign is centred on the roof.
      const letters = [...String(banner.text || s.newYear)].map((c) => GLYPHS[c].match(new RegExp(`.{${GLYPHS[c].length / 5}}`, 'g')));
      const width = letters.reduce((sum, rows) => sum + rows[0].length + 1, 1);
      let x = 12 + (17 - width) / 2;
      box(x, 29, width, 7, banner.paper);
      for (const rows of letters) {
        sprite(rows, x + 1, 30, { x: banner.ink });
        x += rows[0].length + 1;
      }
    }
    hang(decor.eave, decor.eaveAt);
    if (decor.lights) hang(decor.lights, decor.lightsAt);
    if (decor.pins) (decor.pinsAt || [[3, 35], [13, 35], [23, 35], [33, 35]]).forEach(([x, y], i) => sprite(decor.pins[0], x, y, Array.isArray(decor.pins[1]) ? decor.pins[1][i % decor.pins[1].length] : decor.pins[1]));
    if (decor.door) sprite(decor.door[0], 13, 43, decor.door[1]);
    if (s.cold || asleep || s.activity === 'fire') {
      for (let i = 0; i < 4; i++) {
        const age = (frame + i * 6) % 24;
        box(28 + age * (0.15 + lean * 0.5) + Math.sin(age / 3), 20 - age / 2, age > 12 ? 3 : 2, 2, `rgba(225,228,236,${0.6 - age / 45})`);
      }
    }

    // A pine tree.
    for (let tier = 0; tier < 3; tier++) {
      for (let i = 0; i < 7; i++) box(88 + far - i - tier, 28 + tier * 7 + i, i * 2 + 1 + tier * 2, 1, dark ? '#072f1a' : '#1c662c');
      if (snow > 0) box(87 + far - tier, 28 + tier * 7, 3 + tier * 2, 1, white);
    }
    box(87 + far, 49, 3, 4, '#472415');
    if (decor.tree) hang(decor.tree, decor.treeAt.map(([x, y]) => [x + far, y]));
    if (decor.balls) decor.ballsAt.forEach(([x, y], i) => {
      box(x + far, y, 2, 2, decor.balls[i % decor.balls.length]);
      box(x + far, y, 1, 1, '#f5f5f5');
    });
    if (decor.top) sprite(decor.top[0], 88 + far - (decor.top[0][0].length >> 1), 28 - decor.top[0].length + (decor.top[0] === STAR ? 1 : 0), decor.top[1]);

    // The yard, the same in every scene: flowers under the window, the fire pit, and the chopping block and woodpile by the pine.
    const wood = dark ? '#4a2a1c' : '#7d4526', cut = dark ? '#8a6a48' : '#e0a765';
    box(20, 52, 12, 2, dark ? '#2c1a14' : '#5a3520');
    [['#ff6b9f', 21], ['#ffd450', 25], ['#bd87ff', 29]].forEach(([color, x], i) => {
      box(x, s.growing ? 50 : 51, 1, s.growing ? 3 : 1, dark ? '#0f4a22' : '#1f6b30');
      if (s.growing) box(x - 1 + (s.wind >= 8 ? ((frame >> 4) + i) % 2 : 0), 48, 3, 2, color);
    });
    if (snow > 0) box(20, 52, 12, 1, white);
    box(60, 54, 9, 2, wood);
    [59, 62, 65, 68].forEach((x) => box(x, 55, 2, 2, dark ? '#3d4450' : '#8a94a0'));
    box(80 + far, 53, 6, 4, wood);
    box(80 + far, 53, 6, 1, snow > 0 ? white : cut);
    [[90 + far, 54], [94 + far, 54], [92 + far, 51]].forEach(([x, y]) => {
      box(x, y, 3, 3, wood);
      box(x + 1, y + 1, 1, 1, cut);
      if (snow > 0) box(x, y, 3, 1, white);
    });

    // The wizard and what they're up to.
    const colors = { h: '#4731c5', y: '#ffd450', s: '#ffb278', k: '#151520', w: '#ece4d0', r: '#332295', b: '#271611' };
    const bob = frame % 16 < 8 ? 0 : 1;
    const wizard = (x) => sprite(WIZARD, x, 43 + Math.min(1, Math.floor(snow)), colors);
    // Nearer than the fire pit, so he walks in front of it.
    const lostInFog = (rows = WIZARD.length) => {
      const { x, left: faces, walking } = strollAt(frame), y = 46 - (walking && frame % 10 < 5 ? 1 : 0);
      sprite((faces ? WIZARD.map((row) => [...row].reverse().join('')) : WIZARD).slice(0, rows), x, y, colors);
      return { x: faces ? x - 3 : x + 10, y: y + 5, hand: faces ? x : x + 9 };
    };
    let shield = null;   // where the rain spell is, when it is up. The rain below stops at it.
    const raiseShield = (x) => {
      shield = { x, y: 49, r: 13 };
      for (let dy = -shield.r; dy <= 7; dy++) {
        const half = Math.round(Math.sqrt(shield.r ** 2 - dy ** 2));
        box(x - half, shield.y + dy, half * 2 + 1, 1, 'rgba(150,225,255,0.2)');
      }
    };
    const strike = frame % STRIKE;   // frames since the last lightning
    const wizardFacingLeft = (x) => sprite(WIZARD.map((row) => [...row].reverse().join('')), x, 43 + Math.min(1, Math.floor(snow)), colors);

    if (asleep) {
      for (let i = 0; i < 3; i++) {
        const age = (frame + i * 8) % 24;
        const size = i === 2 ? 5 : 4;
        const x = 33 + age / 3, y = 37 - age / 1.6;
        box(x, y, size, 1, '#b5c6fd');
        for (let j = 1; j < size - 1; j++) box(x + size - 1 - j, y + j, 1, 1, '#b5c6fd');
        box(x, y + size - 1, size, 1, '#b5c6fd');
      }
    } else if (s.activity === 'spell') {
      // Rain that is staying: a spell that repels water.
      const x = 42 + Math.round(Math.sin(frame / 30) * 4);
      raiseShield(x + 5);
      wizard(x);
      // A raised hand, with the magic sparking off it.
      box(x + 9, 47, 1, 6, colors.r);
      box(x + 8, 51, 1, 2, colors.r);
      box(x + 9, 46, 1, 1, colors.s);
      const spark = frame % 8 < 4 ? '#ffd450' : '#f5f5f5';
      box(x + 9, 43, 1, 1, spark);
      if (frame % 8 < 4) box(x + 8, 44, 3, 1, spark);
      else [[8, 43], [10, 43], [9, 44]].forEach(([dx, y]) => box(x + dx, y, 1, 1, spark));
    } else if (s.activity === 'lightning') {
      // A thunderstorm: under the same spell, with a staff held up through it to catch the lightning.
      const x = 42, y = 43 + Math.min(1, Math.floor(snow));
      raiseShield(x + 5);
      const lit = strike < 3 ? { h: '#f5f5f5', r: '#d6f1ff', b: '#a5daff', w: '#ffffff' } :
        strike < 12 && strike % 4 < 3 ? { h: '#8f7dff', r: '#7565ee' } : {};
      sprite(WIZARD, x, y, { ...colors, ...lit });
      box(x + 9, 46, 1, 7, lit.r || colors.r);
      box(x + 8, 51, 1, 2, lit.r || colors.r);
      box(x + 11, 37, 1, 19, strike < 3 ? '#f5f5f5' : '#a0622c');
      box(x + 10, 45, 2, 1, colors.s);
    } else if (s.activity === 'puddles') {
      // The rain is nearly over: jumping in what it left.
      const jump = [0, 2, 4, 5, 4, 2, 0, 0, 0, 0][frame % 10];
      box(39, 57, 16, 2, dark ? '#234a80' : '#5db0f1');
      sprite(WIZARD, 42, 44 - jump, colors);
      if (frame % 10 > 5) [[38, 54], [40, 52], [53, 52], [55, 54]].forEach(([x, y]) => box(x, y, 1, 2, '#a5daff'));
    } else if (s.activity === 'laundry') {
      // Rain on the way: getting the washing in, off a line put up for it.
      box(56, 38, 1, 15, wood);
      box(34, 39, 22, 1, dark ? '#8a8778' : '#dcd4bc');
      [['#fb190c', 36], ['#e8e8e8', 41], ['#5cb1ff', 46]].forEach(([color, x], i) => {
        const sway = Math.round(Math.sin(frame / 4 + i) * (0.5 + lean / 2));
        box(x, 40, 4, 4, color);
        box(x + sway, 44, 4, 3, color);
      });
      wizardFacingLeft(55);
      box(53, 42 + bob, 2, 5, '#ffb278');
      box(51, 40 + bob, 3, 5, '#ffd450');
      box(44, 53, 8, 4, '#cc893c');
      box(45, 52, 6, 1, '#f1f1f1');
    } else if (s.activity === 'lemonade') {
      // Heat: lying back in a lounge chair with a cold drink.
      const x = 40, y = 43;
      for (let i = 0; i < 8; i++) box(x - 2 + i, y + 3 + i, 2, 1, i % 4 < 2 ? '#ff6f4c' : '#f5f5f5');
      for (let i = 0; i < 12; i += 2) box(x + 5 + i, y + 11, 2, 1, i % 4 ? '#f5f5f5' : '#ff6f4c');
      [x + 1, x + 6, x + 15].forEach((leg) => box(leg, leg === x + 1 ? y + 8 : y + 12, 1, leg === x + 1 ? 6 : 2, '#d7ceb5'));
      sprite(LOUNGING, x, y, colors);
      box(x + 11, y + 3 - bob, 3, 4, '#ffe250');
      box(x + 11, y + 2 - bob, 3, 1, '#f5f5f5');
      box(x + 13, y - bob, 1, 3, '#ff4c6f');
      box(x + 10, y + 6 - bob, 1, 2, colors.s);
    } else if (s.activity === 'lantern') {
      lostInFog();
    } else if (s.activity === 'kite') {
      wizard(44);
      const kx = 68 + Math.round(Math.sin(frame / 7) * 3), ky = 24 + Math.round(Math.sin(frame / 5) * 2);
      for (let i = 0; i <= 20; i++) box(53 + (kx - 53) * i / 20, 50 + (ky + 4 - 50) * i / 20 + Math.sin(i / 20 * Math.PI) * 3, 1, 1, '#e6dfc8');
      for (let i = -4; i <= 4; i++) box(kx - (4 - Math.abs(i)), ky + i, (4 - Math.abs(i)) * 2 + 1, 1, i < 0 ? '#ff4e3d' : '#ffd450');
      for (let i = 1; i < 6; i++) box(kx + i + Math.sin((frame + i * 2) / 2), ky + 4 + i, 1, 1, '#ff4e3d');
    } else if (s.activity === 'shovel') {
      // Snow with no end in sight: keeping the path clear.
      const dig = frame % 14 < 7;
      wizard(44);
      for (let i = 0; i < 7; i++) box(53 + i, (dig ? 48 : 50) + (dig ? i : -i / 2), 1, 1, '#854922');
      box(59, dig ? 54 : 46, 5, 2, '#a7bcda');
      if (!dig) box(60, 44, 4, 2, white);
      for (let i = 0; i < 5; i++) box(70 + i, 55 - i * 2, 10 - i * 2, 2, white);
    } else if (s.activity === 'snowman') {
      wizard(59 + bob);
      box(71, 46, 9, 7, white);
      box(72, 41, 7, 5, white);
      box(73, 37, 5, 4, white);
      box(74, 38, 1, 1, '#151520');
      box(76, 38, 1, 1, '#151520');
      box(75, 39, 3, 1, '#ff831e');
      box(72, 41, 7, 1, '#fb190c');
    } else if (s.activity === 'coffee') {
      wizard(42);
      box(51, 51 - bob, 4, 4, '#e8e8e8');
      box(55, 52 - bob, 1, 2, '#e8e8e8');
      for (let i = 0; i < 3; i++) box(52 + Math.round(Math.sin((frame + i * 4) / 3)), 49 - bob - i * 2, 1, 1, 'rgba(255,255,255,0.7)');
    } else if (s.activity === 'garden') {
      const x = 38 + Math.round(Math.sin(frame / 40) * 2);
      wizardFacingLeft(x);
      box(x - 5, 50, 5, 4, '#7e9db9');
      box(x - 7, 49, 2, 1, '#7e9db9');
      for (let i = 0; i < 3; i++) box(x - 8 - i, 50 + ((frame + i * 2) % 4), 1, 1, '#7fc9ff');
    } else if (s.activity === 'rake') {
      const t = frame % RAKING, spot = 37, middle = 54;
      const leaf = (i) => FALL[(i * 7 + (i >> 2)) % FALL.length];
      const full = t < RAKED ? t / RAKED : t < LANDED ? 1 : t < OUT ? 0.7 : t < BACK ? 0.4 : 0;   // the pile
      // Leaves lying about, fewer as the pile grows, and a few still coming down.
      const loose = Math.round(30 * (1 - full));
      for (let i = 0; i < loose; i++) box(36 + (i * 17) % 43, 54 + (i * 5) % 7, 1 + i % 2, 1, leaf(i));
      for (let i = 0; i < 5 * times; i++) {
        const y = (i * 19 + frame * 0.5) % (GROUND + 4);
        box(across(i * 31 + Math.sin((frame + i * 11) / 7) * 3 + y * (0.2 + lean * 0.4)), y, 2, 1, leaf(i));
      }
      const pile = () => {
        const high = Math.round(8 * full), wide = 3 + 6 * full;
        for (let k = 0; k < high; k++) {
          const half = Math.round(wide * Math.sqrt(1 - (k / high) ** 2));
          for (let dx = -half; dx <= half; dx++) box(middle + dx, 57 - k, 1, 1, leaf(dx + 20 + k * 3));
        }
      };
      const hop = (from, to, u) => sprite(WIZARD, Math.round(from + (to - from) * u), 44 - Math.round(Math.sin(u * Math.PI) * 12), colors);
      if (t < RAKED) {
        pile();
        const pull = [0, 1, 2, 3, 3, 2, 1, 0][(t >> 1) % 8], head = spot + 10 + pull;
        sprite(WIZARD, spot, 44, colors);
        for (let i = 0; i <= 8; i++) box(spot + 5 + (head - spot - 5) * i / 8, 49 + i * 0.8, 1, 1, '#a0622c');
        box(head - 1, 56, 4, 1, '#a7bcda');
        [-1, 1].forEach((tooth) => box(head + tooth, 57, 1, 1, '#a7bcda'));
        box(spot + 7, 51, 2, 1, colors.s);
        if (pull > 1) [[2, 54], [4, 53], [3, 55]].forEach(([dx, y], i) => box(head + dx, y - pull % 2, 1, 1, leaf(i + (t >> 4))));
      } else {
        // The rake waits, stood in the ground.
        box(spot - 1, 44, 1, 13, '#a0622c');
        box(spot - 3, 42, 5, 1, '#a7bcda');
        [-3, -1, 1].forEach((tooth) => box(spot + tooth, 41, 1, 1, '#a7bcda'));
        if (t < READY) {
          pile();
          sprite(WIZARD, spot, 44 - (t % 4 < 2 ? 1 : 0), colors);
        } else if (t < LANDED) {
          pile();
          hop(spot, middle - 5, (t - READY) / (LANDED - READY));
        } else if (t < OUT) {
          // Up to his beard in it, with a leaf on his hat.
          const y = 44 - (t % 16 < 8 ? 0 : 1);
          sprite(WIZARD.slice(0, 12), middle - 5, y, colors);
          box(middle - 2, y + 1, 2, 1, FALL[1]);
          pile();
          const age = t - LANDED;
          if (age < 14) for (let i = 0; i < 18; i++) {
            box(middle + (i - 8.5) * age * 0.22, 50 - age * (1.6 + (i * 5) % 7 * 0.25) + age * age * 0.17, 2 - i % 2, 1, leaf(i));
          }
        } else if (t < BACK) {
          hop(middle - 5, spot, (t - OUT) / (BACK - OUT));
          pile();
        } else sprite(WIZARD, spot, 44, colors);
      }
    } else if (s.activity === 'skate') {
      const t = frame % SKATING, middle = 60, y = 45;
      const size = t < FROZEN ? t / FROZEN : t < MELT ? 1 : 1 - (t - MELT) / (SKATING - MELT);
      // The ice, nearer than the fire pit.
      [18, 22, 22, 19].forEach((half, j) => {
        const reach = Math.round(half * size);
        if (reach) box(middle - reach, 57 + j, reach * 2 + 1, 1, j === 0 ? '#eefaff' : j === 3 ? '#8cc4e8' : '#bfe6fa');
      });
      if (size === 1) [[-15, 58, 5], [-3, 59, 7], [10, 58, 4], [14, 59, 3]].forEach(([dx, py, w]) => box(middle + dx, py, w, 1, '#eefaff'));
      const turn = (t - FROZEN) / ROUND * 2 * Math.PI, gliding = t >= FROZEN && t < SPIN, spinning = t >= SPIN && t < MELT;
      const x = middle - 5 + (gliding ? Math.round(15 * Math.sin(turn)) : 0);
      const faces = gliding ? Math.cos(turn) < 0 : spinning && t % 6 >= 3;   // to the left
      // On the second time round he nearly goes over.
      const wobble = t >= FROZEN + ROUND + 12 && t < FROZEN + ROUND + 40;
      const tilt = wobble ? [2, 1, -1, -2, -1, 1][(t >> 1) % 6] : gliding && Math.abs(Math.cos(turn)) > 0.5 ? (faces ? -1 : 1) : 0;
      const put = (col, row, color) => box(x + (faces ? 9 - col : col) + Math.round(tilt * (13 - row) / 13), y + row, 1, 1, color);
      WIZARD.forEach((line, row) => [...line].forEach((c, col) => { if (colors[c]) put(col, row, colors[c]); }));
      for (let col = 2; col < 7; col++) put(col, 8, '#fb190c');
      if (gliding) [[1, 8], [0, 8 + (t >> 2) % 2], [-1, 8 + (t >> 2) % 2]].forEach(([col, row]) => put(col, row, '#fb190c'));
      if (t >= FROZEN && t < MELT) [0, 1, 2, 3, 6, 7, 8, 9].forEach((col) => put(col, 14, '#5f7f9e'));
      if (wobble || spinning) {
        // Arms out.
        const up = wobble ? (t >> 1) % 2 : 0;
        [[-1, 9 - up], [0, 10 - up], [9, 9 + up], [10, 8 + up]].forEach(([col, row]) => put(col, row, colors.r));
        [[-2, 9 - up], [11, 8 + up]].forEach(([col, row]) => put(col, row, colors.s));
      }
      if (spinning) [0, 1, 2, 3].forEach((i) => {
        const a = t / 2 + i * Math.PI / 2;
        box(middle + Math.cos(a) * 9, 58 + Math.sin(a) * 2, 1, 1, '#ffffff');
      });
      if (t < FROZEN) {
        // The spell that makes it, sparking at the ice's edges.
        put(9, 8, colors.r);
        put(10, 7, colors.s);
        const reach = Math.round(22 * size);
        [-1, 1].forEach((side) => [0, 1, 2].forEach((i) => {
          if ((t + i) % 3) box(middle + side * (reach + i), 57 - (t + i * 2) % 5, 1, 1, i % 2 ? '#ffffff' : '#6fdcff');
        }));
        box(x + 11, y + 5 + t % 2, 1, 1, '#6fdcff');
      }
      // His breath in the cold.
      const puff = t % 32;
      if (puff < 10 && !spinning) box(faces ? x - 1 - puff / 4 : x + 9 + puff / 4, y + 7 - puff / 5, 2, 1, `rgba(255,255,255,${0.7 - puff / 16})`);
    } else if (s.activity === 'telescope') {
      wizard(41);
      for (let i = 0; i < 9; i++) box(51 + i, 47 - i * 0.6, 2, 3, '#e0a739');
      box(54, 46, 1, 9, '#562e1b');
      box(52, 51, 1, 4, '#562e1b');
      box(56, 51, 1, 4, '#562e1b');
    } else {
      wizard(45);
      box(54, 48, 6, 4, '#eed9a9');
      box(57, 48, 1, 4, '#862323');
      for (let i = 0; i < 7; i++) {
        const height = 3 + ((frame + i * 5) % 7) + (i > 1 && i < 5 ? 3 : 0);
        box(61 + i, 54 - height, 1, height, '#ff731e');
        box(61 + i, 54 - Math.ceil(height / 2), 1, Math.ceil(height / 2), '#ffd450');
      }
    }

    // Weather in front of everything.
    if (wet) {
      for (let i = 0; i < [0, 20, 46, 80][s.amount] * times; i++) {
        const y = (i * 29 + frame * 4) % GROUND;
        const x = Math.round(across(i * 17 + 3 - y * (0.1 + lean * 0.3)));
        if (shield && Math.hypot(x - shield.x, y + 2 - shield.y) <= shield.r + 1) continue;
        box(x, y, 1, 3, 'rgba(160,200,255,0.75)');
      }
      if (shield) {
        // The shield's edge shimmers, and drops bounce off the top of it.
        for (let i = 0; i <= 44; i++) {
          const a = Math.PI * (0.83 + i * 1.34 / 44);
          box(shield.x + Math.cos(a) * shield.r, shield.y + Math.sin(a) * shield.r, 1, 1, (i + (frame >> 1)) % 9 < 2 ? '#f5f5f5' : '#6fdcff');
        }
        for (let i = 0; i < 7; i++) {
          const age = (frame + i * 3) % 7, turn = Math.floor((frame + i * 3) / 7);
          const a = Math.PI * (1.12 + ((i * 5 + turn * 3) % 11) * 0.076), out = shield.r + 1 + age * 0.8;
          box(shield.x + Math.cos(a) * out, shield.y + Math.sin(a) * out + age * age * 0.12, 1, 1, '#d6f1ff');
        }
      }
      // Lightning every so often.
      if (s.weather === 'storm' && strike < 2) box(left, 0, view, H, 'rgba(235,240,255,0.55)');
      if (s.activity === 'lightning') {
        const x = 53, y = 35;   // the stone on the staff
        // The bolt comes down to it from one side or the other, and flickers once.
        if (strike < 6 && strike !== 3) {
          const side = Math.floor(frame / STRIKE) % 2 ? -1 : 1;
          const path = [[15, top - 1], [9, top + 6], [12, top + 6], [4, top + 12], [7, top + 12], [0, y]];
          const bolt = (from, to) => {
            const steps = Math.max(Math.abs(to[0] - from[0]), to[1] - from[1]);
            for (let i = 0; i <= steps; i++) {
              const bx = x + Math.round(side * (from[0] + (to[0] - from[0]) * i / steps)), by = Math.round(from[1] + (to[1] - from[1]) * i / steps);
              box(bx - 1, by, 3, 1, '#ffe48a');
              box(bx, by, 1, 1, '#ffffff');
            }
          };
          path.slice(1).forEach((to, i) => bolt(path[i], to));
        }
        // The stone holds the light a while, and crackles again just before the next.
        const charge = strike < 40 ? 1 - strike / 40 : 0;
        [7, 5, 3].forEach((r) => {
          for (let dy = -r; charge > 0 && dy <= r; dy++) {
            const half = Math.round(Math.sqrt(r * r - dy * dy));
            box(x - half, y + dy, half * 2 + 1, 1, `rgba(255,228,138,${(0.35 * charge).toFixed(3)})`);
          }
        });
        box(x - 1, y - 1, 3, 3, charge > 0.5 ? '#ffffff' : charge > 0 ? '#ffe48a' : '#6fdcff');
        box(x, y, 1, 1, '#ffffff');
        if (strike < 24 || strike > STRIKE - 16) {
          [[-3, -2], [3, 1], [-2, 3], [3, -3], [-4, 1], [0, -4]].forEach(([dx, dy], i) => {
            if ((frame + i) % 3 === 0) box(x + dx, y + dy, 1, 1, i % 2 ? '#ffffff' : '#ffd450');
          });
        }
      }
    } else if (s.weather === 'snow') {
      for (let i = 0; i < [0, 22, 48, 80][s.amount] * times; i++) {
        const y = (i * 31 + frame * (i % 2 ? 1 : 0.6)) % GROUND;
        box(across(i * 19 + Math.sin((frame + i * 9) / 8) * 3 - y * lean * 0.4), y, 1, 1, '#f5f5f5');
      }
    } else if (s.weather === 'fog') {
      const mist = (alpha) => dark ? `rgba(96,110,142,${alpha})` : `rgba(210,218,228,${alpha})`;
      if (s.activity === 'lantern') {
        // Thick enough to lose the yard in, and thicker toward the ground.
        box(left, 30, view, 14, mist(0.3));
        box(left, 44, view, H - 44, mist(0.5));
      }
      [30, 41, 50].forEach((y, i) => box(left + ((frame * 0.15 * (i + 1)) % 30) - 30, y, view + 30, 4, 'rgba(210,218,228,0.35)'));
      if (s.activity === 'lantern') {
        // Only his hat and face and the lantern stand out of it.
        const lamp = lostInFog(8);
        [9 + (frame >> 3) % 2, 6, 4].forEach((r) => {
          for (let dy = -r; dy <= r; dy++) {
            const half = Math.round(Math.sqrt(r * r - dy * dy));
            box(lamp.x + 1 - half, lamp.y + 4 + dy, half * 2 + 1, 1, 'rgba(255,205,107,0.2)');
          }
        });
        box(lamp.hand, lamp.y + 1, 1, 1, colors.s);
        box(lamp.x, lamp.y + 1, 3, 1, '#372218');
        box(lamp.x, lamp.y + 2, 3, 4, '#ffcd6b');
        box(lamp.x + 1, lamp.y + 3, 1, 2, frame % 8 < 4 ? '#ffffff' : '#fff3c0');
        box(lamp.x, lamp.y + 6, 3, 1, '#372218');
      }
    }
  }

  const api = { W, H, NORMAL, WIDE, scene, draw, clockMinutes, skyAt, weatherOf, lookAhead, moonPhase, holidayOn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TinyWorld = api;
})(typeof self !== 'undefined' ? self : this);
