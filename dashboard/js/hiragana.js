// The board's hiragana flash cards: which card is up at a given moment, and
// whether its answer is showing. Used by js/board.js.
//
// The plan goes by the calendar: a new row each Sunday from START, ten weeks for
// all 46. Of every five cards three are this week's characters, one is an older
// one, and one is a word made only of older ones. The card depends on nothing
// but the time, so a reload, or a second screen, shows the same one.
(function (root) {
  const START = [2026, 11, 27];   // a Sunday; month from 0
  const CARD_MS = 15 * 1000;
  const ASK_MS = 8 * 1000;

  // Each row: character, sound.
  const ROWS = [
    [['あ', 'a'], ['い', 'i'], ['う', 'u'], ['え', 'e'], ['お', 'o']],
    [['か', 'ka'], ['き', 'ki'], ['く', 'ku'], ['け', 'ke'], ['こ', 'ko']],
    [['さ', 'sa'], ['し', 'shi'], ['す', 'su'], ['せ', 'se'], ['そ', 'so']],
    [['た', 'ta'], ['ち', 'chi'], ['つ', 'tsu'], ['て', 'te'], ['と', 'to']],
    [['な', 'na'], ['に', 'ni'], ['ぬ', 'nu'], ['ね', 'ne'], ['の', 'no']],
    [['は', 'ha'], ['ひ', 'hi'], ['ふ', 'fu'], ['へ', 'he'], ['ほ', 'ho']],
    [['ま', 'ma'], ['み', 'mi'], ['む', 'mu'], ['め', 'me'], ['も', 'mo']],
    [['や', 'ya'], ['ゆ', 'yu'], ['よ', 'yo']],
    [['ら', 'ra'], ['り', 'ri'], ['る', 'ru'], ['れ', 're'], ['ろ', 'ro']],
    [['わ', 'wa'], ['を', 'o'], ['ん', 'n']]
  ];

  const WORDS = [
    ['あい', 'love'], ['いえ', 'house'], ['あお', 'blue'], ['うえ', 'up'], ['いい', 'good'],
    ['かお', 'face'], ['えき', 'station'], ['いけ', 'pond'], ['あき', 'autumn'], ['こえ', 'voice'], ['あかい', 'red'],
    ['すし', 'sushi'], ['あさ', 'morning'], ['いす', 'chair'], ['かさ', 'umbrella'], ['うし', 'cow'], ['しお', 'salt'], ['せかい', 'world'],
    ['くつ', 'shoes'], ['そと', 'outside'], ['たこ', 'octopus'], ['つき', 'moon'], ['うた', 'song'], ['ちかい', 'near'],
    ['ねこ', 'cat'], ['いぬ', 'dog'], ['なつ', 'summer'], ['にく', 'meat'], ['さかな', 'fish'], ['おかね', 'money'],
    ['はな', 'flower'], ['ほし', 'star'], ['ひと', 'person'], ['ふね', 'boat'],
    ['うみ', 'sea'], ['あめ', 'rain'], ['みみ', 'ear'], ['むし', 'bug'], ['もも', 'peach'], ['くも', 'cloud'],
    ['やま', 'mountain'], ['ゆき', 'snow'], ['へや', 'room'], ['ふゆ', 'winter'], ['よむ', 'to read'],
    ['とり', 'bird'], ['はる', 'spring'], ['そら', 'sky'], ['くるま', 'car'], ['しろ', 'white'], ['さくら', 'cherry blossom'],
    ['ほん', 'book'], ['にわ', 'garden'], ['かわ', 'river'], ['わたし', 'I, me'], ['みかん', 'tangerine']
  ];

  const SOUND = new Map(ROWS.flat().map(([kana, sound]) => [kana, sound]));
  const sounds = (word) => [...word].map((c) => SOUND.get(c)).join('');

  // The i-th card from a list: all of it in a shuffled order, then again in
  // another, never the same card twice running.
  function deal(list, i) {
    const order = (round) => {
      const cards = list.map((_, n) => n);
      let seed = (round + 1) * 7919;
      for (let n = cards.length - 1; n > 0; n--) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const swap = Math.floor((seed / 2147483648) * (n + 1));
        [cards[n], cards[swap]] = [cards[swap], cards[n]];
      }
      return cards;
    };
    const round = Math.floor(i / list.length);
    const cards = order(round);
    // Only the first can repeat the last of the round before. Trade it with the
    // second, which leaves the last of any round of three or more where it was.
    if (round > 0 && list.length > 2 && cards[0] === order(round - 1)[list.length - 1]) {
      [cards[0], cards[1]] = [cards[1], cards[0]];
    }
    return list[cards[i % list.length]];
  }

  function weekOf(now) {
    // Counted in calendar days, so a clock change doesn't shift it.
    const days = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(...START)) / 86400000;
    return Math.max(0, Math.floor(days / 7));
  }

  function card(now = new Date()) {
    const week = weekOf(now);
    const done = week >= ROWS.length;
    const fresh = done ? ROWS.flat() : ROWS[week];
    const older = done ? [] : ROWS.slice(0, week).flat();
    const known = new Set((done ? fresh : older).map(([kana]) => kana));
    const words = WORDS.filter(([word]) => [...word].every((c) => known.has(c)));

    const slot = Math.floor(now.getTime() / CARD_MS);
    const set = Math.floor(slot / 5), place = slot % 5;
    // Fresh cards take the places the older one and the word don't.
    const plan = ['fresh', older.length ? 'older' : 'fresh', 'fresh', words.length ? 'word' : 'fresh', 'fresh'];
    const freshPerSet = plan.filter((kind) => kind === 'fresh').length;
    const freshIndex = set * freshPerSet + plan.slice(0, place).filter((kind) => kind === 'fresh').length;
    const asking = now.getTime() % CARD_MS < ASK_MS;
    const label = done ? 'All 46' : `Week ${week + 1}/${ROWS.length}`;
    if (plan[place] === 'word') {
      const [word, meaning] = deal(words, set);
      return { kind: 'word', kana: word, sound: sounds(word), meaning, asking, label };
    }
    const [kana, sound] = plan[place] === 'older' ? deal(older, set) : deal(fresh, freshIndex);
    return { kind: plan[place], kana, sound, meaning: '', asking, label };
  }

  const api = { ROWS, WORDS, CARD_MS, sounds, weekOf, card };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Hiragana = api;
})(typeof self !== 'undefined' ? self : this);
