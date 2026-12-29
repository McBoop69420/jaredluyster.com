// The board's word of the day and bird of the day. Used by js/board.js.
//
// Both depend on nothing but the date, so a reload, or a second screen, shows
// the same ones. The birds are ones seen around Lexington, KY in that month.
(function (root) {
  // Word, part of speech, meaning. Short enough to read from across the room.
  const WORDS = [
    ['petrichor', 'noun', 'the smell of rain on dry ground'],
    ['gloaming', 'noun', 'twilight; the time just after sunset'],
    ['susurrus', 'noun', 'a soft whispering or rustling sound'],
    ['apricity', 'noun', 'the warmth of the sun in winter'],
    ['crepuscular', 'adjective', 'active at dawn and dusk'],
    ['defenestrate', 'verb', 'to throw out of a window'],
    ['sonder', 'noun', 'realizing every stranger has a full life'],
    ['ephemeral', 'adjective', 'lasting only a short time'],
    ['limerence', 'noun', 'being infatuated with someone'],
    ['halcyon', 'adjective', 'peaceful and happy, as in days gone by'],
    ['quixotic', 'adjective', 'idealistic in an impractical way'],
    ['lugubrious', 'adjective', 'exaggeratedly sad or gloomy'],
    ['sagacious', 'adjective', 'wise, with good judgment'],
    ['mellifluous', 'adjective', 'smooth and sweet to hear'],
    ['perspicacious', 'adjective', 'quick to notice and understand things'],
    ['laconic', 'adjective', 'using very few words'],
    ['garrulous', 'adjective', 'talking too much, mostly about nothing'],
    ['taciturn', 'adjective', 'saying little by nature'],
    ['loquacious', 'adjective', 'very talkative'],
    ['pernicious', 'adjective', 'harmful in a slow or hidden way'],
    ['ubiquitous', 'adjective', 'seeming to be everywhere at once'],
    ['serendipity', 'noun', 'finding good things by happy accident'],
    ['ineffable', 'adjective', 'too great to be put into words'],
    ['languid', 'adjective', 'slow and relaxed; without energy'],
    ['verdant', 'adjective', 'green with growing plants'],
    ['bucolic', 'adjective', 'of the pleasant side of country life'],
    ['cacophony', 'noun', 'a harsh, jarring mix of sounds'],
    ['euphony', 'noun', 'a pleasing sound, especially of words'],
    ['penumbra', 'noun', 'the lighter outer edge of a shadow'],
    ['zenith', 'noun', 'the highest point'],
    ['nadir', 'noun', 'the lowest point'],
    ['palimpsest', 'noun', 'something reused that shows traces of its past'],
    ['anachronism', 'noun', 'a thing placed in the wrong time period'],
    ['sanguine', 'adjective', 'hopeful, even when things look bad'],
    ['phlegmatic', 'adjective', 'calm and hard to excite'],
    ['mercurial', 'adjective', 'changing mood quickly'],
    ['saturnine', 'adjective', 'gloomy and slow to smile'],
    ['jovial', 'adjective', 'cheerful and friendly'],
    ['truculent', 'adjective', 'quick to argue or fight'],
    ['obsequious', 'adjective', 'too eager to please or obey'],
    ['intransigent', 'adjective', 'refusing to budge or compromise'],
    ['recalcitrant', 'adjective', 'stubbornly refusing to obey'],
    ['capricious', 'adjective', 'changing suddenly, for no clear reason'],
    ['fastidious', 'adjective', 'very careful about small details'],
    ['punctilious', 'adjective', 'strict about rules and good manners'],
    ['perfunctory', 'adjective', 'done quickly, with little care'],
    ['cursory', 'adjective', 'hasty; not thorough'],
    ['assiduous', 'adjective', 'hard-working and careful'],
    ['indefatigable', 'adjective', 'never getting tired'],
    ['soporific', 'adjective', 'making you sleepy'],
    ['somnolent', 'adjective', 'drowsy'],
    ['torpor', 'noun', 'a state of deep sluggishness'],
    ['lethargy', 'noun', 'a lack of energy'],
    ['alacrity', 'noun', 'cheerful readiness'],
    ['aplomb', 'noun', 'calm confidence under pressure'],
    ['panache', 'noun', 'style with a flourish'],
    ['verve', 'noun', 'lively energy and spirit'],
    ['gusto', 'noun', 'hearty enjoyment'],
    ['chutzpah', 'noun', 'bold nerve, rude or admirable'],
    ['gumption', 'noun', 'the drive to get things done'],
    ['skulduggery', 'noun', 'sneaky, dishonest behavior'],
    ['shenanigans', 'noun', 'mischief or underhanded tricks'],
    ['kerfuffle', 'noun', 'a fuss over something small'],
    ['brouhaha', 'noun', 'a noisy overreaction'],
    ['hullabaloo', 'noun', 'a loud commotion'],
    ['rigmarole', 'noun', 'a long, needlessly fussy process'],
    ['flummox', 'verb', 'to confuse completely'],
    ['bamboozle', 'verb', 'to trick or confuse'],
    ['discombobulate', 'verb', 'to upset and confuse'],
    ['skedaddle', 'verb', 'to run off in a hurry'],
    ['lollygag', 'verb', 'to waste time; to dawdle'],
    ['dillydally', 'verb', 'to waste time by being slow'],
    ['absquatulate', 'verb', 'to leave suddenly'],
    ['gallivant', 'verb', 'to roam around having fun'],
    ['meander', 'verb', 'to wander along a winding path'],
    ['perambulate', 'verb', 'to stroll around'],
    ['ruminate', 'verb', 'to think something over slowly'],
    ['cogitate', 'verb', 'to think deeply'],
    ['elucidate', 'verb', 'to make clear; to explain'],
    ['obfuscate', 'verb', 'to make harder to understand'],
    ['equivocate', 'verb', 'to be vague on purpose'],
    ['prevaricate', 'verb', 'to dodge telling the truth'],
    ['ameliorate', 'verb', 'to make something bad better'],
    ['exacerbate', 'verb', 'to make something bad worse'],
    ['mollify', 'verb', 'to calm someone who is angry'],
    ['placate', 'verb', 'to stop someone from being angry'],
    ['cajole', 'verb', 'to persuade with flattery or coaxing'],
    ['excoriate', 'verb', 'to criticize very harshly'],
    ['lambaste', 'verb', 'to scold or criticize sharply'],
    ['eschew', 'verb', 'to avoid on purpose'],
    ['relish', 'verb', 'to enjoy greatly'],
    ['venerate', 'verb', 'to regard with deep respect'],
    ['burnish', 'verb', 'to polish by rubbing'],
    ['coalesce', 'verb', 'to come together into one'],
    ['effervescent', 'adjective', 'bubbly, like soda or a lively person'],
    ['luminous', 'adjective', 'giving off or full of light'],
    ['iridescent', 'adjective', 'shifting color as the angle changes'],
    ['diaphanous', 'adjective', 'so thin that light shines through'],
    ['gossamer', 'noun', 'a fine film of cobweb; anything as light'],
    ['resplendent', 'adjective', 'shining and splendid'],
    ['opulent', 'adjective', 'rich and luxurious'],
    ['austere', 'adjective', 'plain and severe, with no comforts'],
    ['spartan', 'adjective', 'simple, with nothing extra'],
    ['paucity', 'noun', 'a shortage; too small an amount'],
    ['plethora', 'noun', 'a great or excessive amount'],
    ['myriad', 'noun', 'a countless number'],
    ['modicum', 'noun', 'a small amount'],
    ['smidgen', 'noun', 'a tiny bit'],
    ['iota', 'noun', 'the smallest possible amount'],
    ['quagmire', 'noun', 'soft, boggy ground; a tricky mess'],
    ['conundrum', 'noun', 'a confusing problem or riddle'],
    ['paradox', 'noun', 'a truth that seems to contradict itself'],
    ['epiphany', 'noun', 'a sudden moment of understanding'],
    ['eureka', 'interjection', 'a cry of joy on finding an answer'],
    ['hubris', 'noun', 'pride so great it invites a fall'],
    ['nemesis', 'noun', 'a rival you cannot seem to beat'],
    ['stoic', 'adjective', 'bearing hardship without complaint'],
    ['epicure', 'noun', 'a person who loves fine food and drink'],
    ['sybarite', 'noun', 'a person devoted to luxury'],
    ['curmudgeon', 'noun', 'a grumpy, bad-tempered person'],
    ['raconteur', 'noun', 'someone who tells stories well'],
    ['polymath', 'noun', 'a person who knows many subjects'],
    ['neophyte', 'noun', 'a beginner'],
    ['charlatan', 'noun', 'a person faking knowledge or skill'],
    ['maverick', 'noun', 'someone who goes their own way'],
    ['nomenclature', 'noun', 'a system of names'],
    ['portmanteau', 'noun', 'a blend of two words, like brunch'],
    ['onomatopoeia', 'noun', 'a word that sounds like its meaning'],
    ['cromulent', 'adjective', 'acceptable; from a joke on The Simpsons'],
    ['sesquipedalian', 'adjective', 'having many syllables; fond of long words']
  ];

  const YEAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const from = (first, last) => YEAR.filter((m) => (first <= last ? m >= first && m <= last : m >= first || m <= last));

  // Name (also its Wikipedia page), the months it is around, what to look or listen for.
  const BIRDS = [
    ['Northern cardinal', YEAR, "Kentucky's state bird"],
    ['Blue jay', YEAR, 'Loud, crested, and fond of acorns'],
    ['Carolina chickadee', YEAR, 'Black cap and bib; says its name'],
    ['Tufted titmouse', YEAR, 'Small, gray and crested'],
    ['White-breasted nuthatch', YEAR, 'Walks down trees headfirst'],
    ['Carolina wren', YEAR, 'Tiny bird, very loud song'],
    ['American robin', YEAR, 'Pulls worms from the lawn'],
    ['Eastern bluebird', YEAR, 'Watches for bugs from fence posts'],
    ['Mourning dove', YEAR, 'Soft cooing; whistling wings'],
    ['Downy woodpecker', YEAR, 'The smallest woodpecker here'],
    ['Hairy woodpecker', YEAR, 'Like a downy with a longer bill'],
    ['Red-bellied woodpecker', YEAR, 'Look for the red cap'],
    ['Pileated woodpecker', YEAR, 'Crow-sized, with a red crest'],
    ['Northern flicker', YEAR, 'A woodpecker that eats ants'],
    ['American goldfinch', YEAR, 'Bright yellow only in summer'],
    ['House finch', YEAR, 'Males have a rosy head and chest'],
    ['House sparrow', YEAR, 'At home on city streets'],
    ['Song sparrow', YEAR, 'Streaked, with a dark chest spot'],
    ['Eastern towhee', YEAR, 'Sings "drink your tea"'],
    ['Northern mockingbird', YEAR, 'Copies the songs of other birds'],
    ['Common starling', YEAR, 'Speckled all over in winter'],
    ['American crow', YEAR, 'Clever, and remembers faces'],
    ['Cedar waxwing', YEAR, 'Flocks to berry trees'],
    ['Eastern meadowlark', YEAR, 'Yellow chest with a black V'],
    ['Killdeer', YEAR, 'Fakes a broken wing near its nest'],
    ['Belted kingfisher', YEAR, 'Dives headfirst for fish'],
    ['Great blue heron', YEAR, 'Stands as still as a statue'],
    ['Canada goose', YEAR, 'Honks along in a V'],
    ['Mallard', YEAR, 'Males have a green head'],
    ['Wild turkey', YEAR, 'Sleeps up in the trees'],
    ['Red-tailed hawk', YEAR, 'Often on poles along the highway'],
    ['Red-shouldered hawk', YEAR, 'A screaming hawk of wet woods'],
    ["Cooper's hawk", YEAR, 'Chases birds through backyards'],
    ['American kestrel', YEAR, 'The smallest falcon here'],
    ['Turkey vulture', YEAR, 'Soars with its wings in a V'],
    ['Black vulture', YEAR, 'Short tail and pale wingtips'],
    ['Great horned owl', YEAR, 'Deep hoots on winter nights'],
    ['Barred owl', YEAR, 'Asks "who cooks for you?"'],
    ['Eastern screech owl', YEAR, 'A tiny owl with a soft whinny'],
    ['Bald eagle', from(11, 3), 'Winters along lakes and rivers'],
    ['Dark-eyed junco', from(11, 3), 'The "snowbird" under the feeder'],
    ['White-throated sparrow', from(10, 4), 'A clear, slow, whistled song'],
    ['White-crowned sparrow', from(10, 4), 'Bold black and white cap'],
    ['Yellow-bellied sapsucker', from(10, 4), 'Drills neat rows of holes in bark'],
    ['Yellow-rumped warbler', from(10, 4), 'A warbler that winters here'],
    ['Golden-crowned kinglet', from(10, 4), 'Barely bigger than a hummingbird'],
    ['Brown creeper', from(11, 3), 'Spirals up tree trunks'],
    ['Hooded merganser', from(11, 3), 'A little duck with a big crest'],
    ['Sandhill crane', from(11, 2), 'Listen for bugling overhead'],
    ['American woodcock', from(2, 4), 'Dances in the sky at dusk'],
    ['Red-winged blackbird', from(2, 11), 'Red shoulders among the cattails'],
    ['Common grackle', from(2, 11), 'Glossy, with a pale yellow eye'],
    ['Tree swallow', from(3, 8), 'Shiny blue back, white belly'],
    ['Eastern phoebe', from(3, 10), 'Wags its tail and says its name'],
    ['Brown thrasher', from(3, 10), 'Knows over a thousand songs'],
    ['Chipping sparrow', from(3, 10), 'A rusty cap and a dry trill'],
    ['Barn swallow', from(4, 9), 'Forked tail, skims the fields'],
    ['Purple martin', from(4, 8), 'Nests in houses people put up'],
    ['Chimney swift', from(4, 10), 'Roosts in chimneys by the hundreds'],
    ['Ruby-throated hummingbird', from(4, 9), 'Beats its wings 50 times a second'],
    ['Green heron', from(4, 9), 'Baits fish with twigs and bugs'],
    ['Common yellowthroat', from(4, 9), 'Males wear a black mask'],
    ['Yellow warbler', from(4, 8), 'Sings "sweet, sweet, sweet"'],
    ['Rose-breasted grosbeak', [4, 5, 9, 10], 'Passing through on migration'],
    ['Baltimore oriole', from(5, 8), 'Weaves a hanging nest'],
    ['Indigo bunting', from(5, 9), 'All blue, singing from the top'],
    ['Eastern kingbird', from(5, 8), 'Chases off hawks'],
    ['Great crested flycatcher', from(5, 8), 'Lines its nest with snakeskin'],
    ['Gray catbird', from(5, 9), 'Mews like a cat'],
    ['Wood thrush', from(5, 9), 'A flutelike song in the woods'],
    ['Scarlet tanager', from(5, 9), 'Red with black wings'],
    ['Summer tanager', from(5, 9), 'Eats bees and wasps'],
    ['Red-eyed vireo', from(5, 9), 'Sings all day long'],
    ['Yellow-billed cuckoo', from(5, 9), 'Often calls before a storm'],
    ['Common nighthawk', from(5, 9), 'Hunts bugs around stadium lights'],
    ['Dickcissel', from(5, 8), 'Sings its name in the hayfields']
  ];

  // Whole days since 1970 by the date on the wall, whatever the clock's time zone.
  const dayNumber = (date) => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);

  // Goes through a list in jumps, so neighbours on it aren't neighbours on the
  // calendar. Every one comes round before any repeats.
  function pick(list, day) {
    let jump = Math.floor(list.length * 0.382);
    while (gcd(jump, list.length) !== 1) jump++;
    return list[(day * jump) % list.length];
  }

  function wordOn(date) {
    const [word, part, meaning] = pick(WORDS, dayNumber(date));
    return { word, part, meaning };
  }

  // The bird in season that has gone longest without a turn, worked out a day at a
  // time from the first. So none is back within a month, and the ones that have just
  // arrived for the season come first.
  const FIRST = Date.UTC(2026, 11, 28) / 86400000;
  const waiting = BIRDS.map((_, i) => pick(BIRDS, i));   // longest since a turn first
  const shown = [];                                      // by days since FIRST
  function birdOn(date) {
    const day = Math.max(0, dayNumber(date) - FIRST);
    while (shown.length <= day) {
      const month = new Date((FIRST + shown.length) * 86400000).getUTCMonth() + 1;
      const [bird] = waiting.splice(waiting.findIndex(([, months]) => months.includes(month)), 1);
      waiting.push(bird);
      shown.push(bird);
    }
    const [name, , note] = shown[day];
    return { name, note };
  }

  const api = { WORDS, BIRDS, wordOn, birdOn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Daily = api;
})(typeof self !== 'undefined' ? self : this);
