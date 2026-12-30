// The board's word, Japanese word and bird of the day. Used by js/board.js.
//
// They depend on nothing but the date, so a reload, or a second screen, shows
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

  // As it is written, in hiragana, how it sounds, meaning.
  const JAPANESE = [
    ['猫', 'ねこ', 'neko', 'cat'],
    ['犬', 'いぬ', 'inu', 'dog'],
    ['鳥', 'とり', 'tori', 'bird'],
    ['魚', 'さかな', 'sakana', 'fish'],
    ['馬', 'うま', 'uma', 'horse'],
    ['牛', 'うし', 'ushi', 'cow'],
    ['熊', 'くま', 'kuma', 'bear'],
    ['狐', 'きつね', 'kitsune', 'fox'],
    ['兎', 'うさぎ', 'usagi', 'rabbit'],
    ['亀', 'かめ', 'kame', 'turtle'],
    ['虫', 'むし', 'mushi', 'bug'],
    ['蝶', 'ちょう', 'chō', 'butterfly'],
    ['花', 'はな', 'hana', 'flower'],
    ['桜', 'さくら', 'sakura', 'cherry blossom'],
    ['木', 'き', 'ki', 'tree'],
    ['森', 'もり', 'mori', 'forest'],
    ['山', 'やま', 'yama', 'mountain'],
    ['川', 'かわ', 'kawa', 'river'],
    ['海', 'うみ', 'umi', 'sea'],
    ['島', 'しま', 'shima', 'island'],
    ['空', 'そら', 'sora', 'sky'],
    ['雲', 'くも', 'kumo', 'cloud'],
    ['雨', 'あめ', 'ame', 'rain'],
    ['雪', 'ゆき', 'yuki', 'snow'],
    ['風', 'かぜ', 'kaze', 'wind'],
    ['雷', 'かみなり', 'kaminari', 'thunder'],
    ['虹', 'にじ', 'niji', 'rainbow'],
    ['太陽', 'たいよう', 'taiyō', 'sun'],
    ['月', 'つき', 'tsuki', 'moon'],
    ['星', 'ほし', 'hoshi', 'star'],
    ['天気', 'てんき', 'tenki', 'weather'],
    ['台風', 'たいふう', 'taifū', 'typhoon'],
    ['春', 'はる', 'haru', 'spring'],
    ['夏', 'なつ', 'natsu', 'summer'],
    ['秋', 'あき', 'aki', 'autumn'],
    ['冬', 'ふゆ', 'fuyu', 'winter'],
    ['朝', 'あさ', 'asa', 'morning'],
    ['昼', 'ひる', 'hiru', 'midday'],
    ['夜', 'よる', 'yoru', 'night'],
    ['今日', 'きょう', 'kyō', 'today'],
    ['明日', 'あした', 'ashita', 'tomorrow'],
    ['昨日', 'きのう', 'kinō', 'yesterday'],
    ['時間', 'じかん', 'jikan', 'time'],
    ['家', 'いえ', 'ie', 'house'],
    ['部屋', 'へや', 'heya', 'room'],
    ['窓', 'まど', 'mado', 'window'],
    ['庭', 'にわ', 'niwa', 'garden'],
    ['台所', 'だいどころ', 'daidokoro', 'kitchen'],
    ['椅子', 'いす', 'isu', 'chair'],
    ['机', 'つくえ', 'tsukue', 'desk'],
    ['鍵', 'かぎ', 'kagi', 'key'],
    ['時計', 'とけい', 'tokei', 'clock'],
    ['傘', 'かさ', 'kasa', 'umbrella'],
    ['靴', 'くつ', 'kutsu', 'shoes'],
    ['帽子', 'ぼうし', 'bōshi', 'hat'],
    ['服', 'ふく', 'fuku', 'clothes'],
    ['鞄', 'かばん', 'kaban', 'bag'],
    ['お金', 'おかね', 'okane', 'money'],
    ['本', 'ほん', 'hon', 'book'],
    ['手紙', 'てがみ', 'tegami', 'letter'],
    ['写真', 'しゃしん', 'shashin', 'photograph'],
    ['絵', 'え', 'e', 'picture'],
    ['音楽', 'おんがく', 'ongaku', 'music'],
    ['歌', 'うた', 'uta', 'song'],
    ['映画', 'えいが', 'eiga', 'movie'],
    ['電話', 'でんわ', 'denwa', 'telephone'],
    ['車', 'くるま', 'kuruma', 'car'],
    ['電車', 'でんしゃ', 'densha', 'train'],
    ['自転車', 'じてんしゃ', 'jitensha', 'bicycle'],
    ['飛行機', 'ひこうき', 'hikōki', 'airplane'],
    ['船', 'ふね', 'fune', 'ship'],
    ['駅', 'えき', 'eki', 'station'],
    ['道', 'みち', 'michi', 'road'],
    ['橋', 'はし', 'hashi', 'bridge'],
    ['町', 'まち', 'machi', 'town'],
    ['学校', 'がっこう', 'gakkō', 'school'],
    ['図書館', 'としょかん', 'toshokan', 'library'],
    ['店', 'みせ', 'mise', 'shop'],
    ['病院', 'びょういん', 'byōin', 'hospital'],
    ['世界', 'せかい', 'sekai', 'world'],
    ['水', 'みず', 'mizu', 'water'],
    ['お茶', 'おちゃ', 'ocha', 'tea'],
    ['牛乳', 'ぎゅうにゅう', 'gyūnyū', 'milk'],
    ['ご飯', 'ごはん', 'gohan', 'rice; a meal'],
    ['卵', 'たまご', 'tamago', 'egg'],
    ['肉', 'にく', 'niku', 'meat'],
    ['野菜', 'やさい', 'yasai', 'vegetables'],
    ['果物', 'くだもの', 'kudamono', 'fruit'],
    ['塩', 'しお', 'shio', 'salt'],
    ['砂糖', 'さとう', 'satō', 'sugar'],
    ['寿司', 'すし', 'sushi', 'sushi'],
    ['お菓子', 'おかし', 'okashi', 'sweets; snacks'],
    ['朝ご飯', 'あさごはん', 'asagohan', 'breakfast'],
    ['晩ご飯', 'ばんごはん', 'bangohan', 'dinner'],
    ['人', 'ひと', 'hito', 'person'],
    ['友達', 'ともだち', 'tomodachi', 'friend'],
    ['家族', 'かぞく', 'kazoku', 'family'],
    ['子供', 'こども', 'kodomo', 'child'],
    ['先生', 'せんせい', 'sensei', 'teacher'],
    ['名前', 'なまえ', 'namae', 'name'],
    ['顔', 'かお', 'kao', 'face'],
    ['目', 'め', 'me', 'eye'],
    ['耳', 'みみ', 'mimi', 'ear'],
    ['手', 'て', 'te', 'hand'],
    ['足', 'あし', 'ashi', 'foot; leg'],
    ['心', 'こころ', 'kokoro', 'heart; mind'],
    ['声', 'こえ', 'koe', 'voice'],
    ['夢', 'ゆめ', 'yume', 'dream'],
    ['赤', 'あか', 'aka', 'red'],
    ['青', 'あお', 'ao', 'blue'],
    ['白', 'しろ', 'shiro', 'white'],
    ['黒', 'くろ', 'kuro', 'black'],
    ['緑', 'みどり', 'midori', 'green'],
    ['大きい', 'おおきい', 'ōkii', 'big'],
    ['小さい', 'ちいさい', 'chiisai', 'small'],
    ['新しい', 'あたらしい', 'atarashii', 'new'],
    ['古い', 'ふるい', 'furui', 'old'],
    ['暑い', 'あつい', 'atsui', 'hot (weather)'],
    ['寒い', 'さむい', 'samui', 'cold (weather)'],
    ['楽しい', 'たのしい', 'tanoshii', 'fun'],
    ['美味しい', 'おいしい', 'oishii', 'delicious'],
    ['静か', 'しずか', 'shizuka', 'quiet'],
    ['元気', 'げんき', 'genki', 'healthy; lively'],
    ['食べる', 'たべる', 'taberu', 'to eat'],
    ['飲む', 'のむ', 'nomu', 'to drink'],
    ['見る', 'みる', 'miru', 'to see; to watch'],
    ['聞く', 'きく', 'kiku', 'to listen; to ask'],
    ['読む', 'よむ', 'yomu', 'to read'],
    ['書く', 'かく', 'kaku', 'to write'],
    ['話す', 'はなす', 'hanasu', 'to speak'],
    ['歩く', 'あるく', 'aruku', 'to walk'],
    ['走る', 'はしる', 'hashiru', 'to run'],
    ['泳ぐ', 'およぐ', 'oyogu', 'to swim'],
    ['寝る', 'ねる', 'neru', 'to sleep'],
    ['起きる', 'おきる', 'okiru', 'to get up'],
    ['遊ぶ', 'あそぶ', 'asobu', 'to play'],
    ['笑う', 'わらう', 'warau', 'to laugh; to smile'],
    ['魔法', 'まほう', 'mahō', 'magic'],
    ['侍', 'さむらい', 'samurai', 'samurai'],
    ['忍者', 'にんじゃ', 'ninja', 'ninja'],
    ['花火', 'はなび', 'hanabi', 'fireworks'],
    ['祭り', 'まつり', 'matsuri', 'festival'],
    ['温泉', 'おんせん', 'onsen', 'hot spring'],
    ['野球', 'やきゅう', 'yakyū', 'baseball'],
    ['日本', 'にほん', 'nihon', 'Japan'],
    ['晴れ', 'はれ', 'hare', 'sunny weather'],
    ['膝', 'ひざ', 'hiza', 'knee'],
    ['鼻血', 'はなぢ', 'hanaji', 'nosebleed'],
    ['小包', 'こづつみ', 'kozutsumi', 'parcel'],
    ['葉っぱ', 'はっぱ', 'happa', 'leaf'],
    ['鉛筆', 'えんぴつ', 'enpitsu', 'pencil'],
    ['切符', 'きっぷ', 'kippu', 'ticket'],
    ['ほっぺ', 'ほっぺ', 'hoppe', 'cheek'],
    ['散歩', 'さんぽ', 'sanpo', 'a walk'],
    ['私', 'わたし', 'watashi', 'I; me'],
    ['何', 'なに', 'nani', 'what'],
    ['誰', 'だれ', 'dare', 'who'],
    ['これ', 'これ', 'kore', 'this'],
    ['それ', 'それ', 'sore', 'that'],
    ['ここ', 'ここ', 'koko', 'here'],
    ['どこ', 'どこ', 'doko', 'where'],
    ['中', 'なか', 'naka', 'inside'],
    ['体', 'からだ', 'karada', 'body'],
    ['頭', 'あたま', 'atama', 'head'],
    ['腕', 'うで', 'ude', 'arm'],
    ['肩', 'かた', 'kata', 'shoulder'],
    ['国', 'くに', 'kuni', 'country'],
    ['北', 'きた', 'kita', 'north'],
    ['南', 'みなみ', 'minami', 'south'],
    ['東', 'ひがし', 'higashi', 'east'],
    ['西', 'にし', 'nishi', 'west'],
    ['谷', 'たに', 'tani', 'valley'],
    ['池', 'いけ', 'ike', 'pond'],
    ['滝', 'たき', 'taki', 'waterfall'],
    ['野原', 'のはら', 'nohara', 'field; meadow'],
    ['畑', 'はたけ', 'hatake', 'vegetable field'],
    ['竹', 'たけ', 'take', 'bamboo'],
    ['茸', 'きのこ', 'kinoko', 'mushroom'],
    ['海苔', 'のり', 'nori', 'seaweed'],
    ['蟹', 'かに', 'kani', 'crab'],
    ['鬼', 'おに', 'oni', 'ogre'],
    ['角', 'つの', 'tsuno', 'horn; antler'],
    ['箱', 'はこ', 'hako', 'box'],
    ['葉書', 'はがき', 'hagaki', 'postcard'],
    ['建物', 'たてもの', 'tatemono', 'building'],
    ['食べ物', 'たべもの', 'tabemono', 'food'],
    ['飲み物', 'のみもの', 'nomimono', 'a drink'],
    ['乗り物', 'のりもの', 'norimono', 'vehicle; ride'],
    ['着物', 'きもの', 'kimono', 'kimono'],
    ['出口', 'でぐち', 'deguchi', 'exit'],
    ['電気', 'でんき', 'denki', 'electricity; light'],
    ['歴史', 'れきし', 'rekishi', 'history'],
    ['大学', 'だいがく', 'daigaku', 'university'],
    ['命', 'いのち', 'inochi', 'life'],
    ['綺麗', 'きれい', 'kirei', 'pretty; clean'],
    ['長い', 'ながい', 'nagai', 'long'],
    ['忘れる', 'わすれる', 'wasureru', 'to forget'],
    ['入れる', 'いれる', 'ireru', 'to put in'],
    ['開ける', 'あける', 'akeru', 'to open'],
    ['出る', 'でる', 'deru', 'to go out'],
    ['出かける', 'でかける', 'dekakeru', 'to set out'],
    ['疲れる', 'つかれる', 'tsukareru', 'to get tired'],
    ['晴れる', 'はれる', 'hareru', 'to clear up']
  ];

  const YEAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const from = (first, last) => YEAR.filter((m) => (first <= last ? m >= first && m <= last : m >= first || m <= last));

  // Name (also its Wikipedia page), the months it is around.
  const BIRDS = [
    ['Northern cardinal', YEAR],
    ['Blue jay', YEAR],
    ['Carolina chickadee', YEAR],
    ['Tufted titmouse', YEAR],
    ['White-breasted nuthatch', YEAR],
    ['Carolina wren', YEAR],
    ['American robin', YEAR],
    ['Eastern bluebird', YEAR],
    ['Mourning dove', YEAR],
    ['Downy woodpecker', YEAR],
    ['Hairy woodpecker', YEAR],
    ['Red-bellied woodpecker', YEAR],
    ['Pileated woodpecker', YEAR],
    ['Northern flicker', YEAR],
    ['American goldfinch', YEAR],
    ['House finch', YEAR],
    ['House sparrow', YEAR],
    ['Song sparrow', YEAR],
    ['Eastern towhee', YEAR],
    ['Northern mockingbird', YEAR],
    ['Common starling', YEAR],
    ['American crow', YEAR],
    ['Cedar waxwing', YEAR],
    ['Eastern meadowlark', YEAR],
    ['Killdeer', YEAR],
    ['Belted kingfisher', YEAR],
    ['Great blue heron', YEAR],
    ['Canada goose', YEAR],
    ['Mallard', YEAR],
    ['Wild turkey', YEAR],
    ['Red-tailed hawk', YEAR],
    ['Red-shouldered hawk', YEAR],
    ["Cooper's hawk", YEAR],
    ['American kestrel', YEAR],
    ['Turkey vulture', YEAR],
    ['Black vulture', YEAR],
    ['Great horned owl', YEAR],
    ['Barred owl', YEAR],
    ['Eastern screech owl', YEAR],
    ['Bald eagle', from(11, 3)],
    ['Dark-eyed junco', from(11, 3)],
    ['White-throated sparrow', from(10, 4)],
    ['White-crowned sparrow', from(10, 4)],
    ['Yellow-bellied sapsucker', from(10, 4)],
    ['Yellow-rumped warbler', from(10, 4)],
    ['Golden-crowned kinglet', from(10, 4)],
    ['Brown creeper', from(11, 3)],
    ['Hooded merganser', from(11, 3)],
    ['Sandhill crane', from(11, 2)],
    ['American woodcock', from(2, 4)],
    ['Red-winged blackbird', from(2, 11)],
    ['Common grackle', from(2, 11)],
    ['Tree swallow', from(3, 8)],
    ['Eastern phoebe', from(3, 10)],
    ['Brown thrasher', from(3, 10)],
    ['Chipping sparrow', from(3, 10)],
    ['Barn swallow', from(4, 9)],
    ['Purple martin', from(4, 8)],
    ['Chimney swift', from(4, 10)],
    ['Ruby-throated hummingbird', from(4, 9)],
    ['Green heron', from(4, 9)],
    ['Common yellowthroat', from(4, 9)],
    ['Yellow warbler', from(4, 8)],
    ['Rose-breasted grosbeak', [4, 5, 9, 10]],
    ['Baltimore oriole', from(5, 8)],
    ['Indigo bunting', from(5, 9)],
    ['Eastern kingbird', from(5, 8)],
    ['Great crested flycatcher', from(5, 8)],
    ['Gray catbird', from(5, 9)],
    ['Wood thrush', from(5, 9)],
    ['Scarlet tanager', from(5, 9)],
    ['Summer tanager', from(5, 9)],
    ['Red-eyed vireo', from(5, 9)],
    ['Yellow-billed cuckoo', from(5, 9)],
    ['Common nighthawk', from(5, 9)],
    ['Dickcissel', from(5, 8)]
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

  // A word's glyphs, each with the sound it makes: きのう is き ki, の no, う u. A small
  // ゃ, ゅ or ょ goes with the glyph before it (きょ kyo), and a small っ doubles the
  // consonant after it (がっこう is ga, k, ko, u).
  const KANA = {};
  for (const [c, row] of Object.entries({
    '': 'あいうえお', k: 'かきくけこ', s: 'さしすせそ', t: 'たちつてと', n: 'なにぬねの', h: 'はひふへほ', m: 'まみむめも', r: 'らりるれろ',
    g: 'がぎぐげご', z: 'ざじずぜぞ', d: 'だぢづでど', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ'
  })) [...row].forEach((glyph, i) => { KANA[glyph] = c + 'aiueo'[i]; });
  Object.assign(KANA, { し: 'shi', ち: 'chi', つ: 'tsu', ふ: 'fu', じ: 'ji', ぢ: 'ji', づ: 'zu', や: 'ya', ゆ: 'yu', よ: 'yo', わ: 'wa', を: 'o', ん: 'n' });

  function glyphSounds(kana) {
    const parts = [];
    for (const glyph of kana) {
      const small = 'ゃゅょ'.indexOf(glyph);
      if (small >= 0) {
        const last = parts[parts.length - 1];
        last.glyphs += glyph;
        last.sound = last.sound.slice(0, -1) + (/(sh|ch|j)i$/.test(last.sound) ? '' : 'y') + 'auo'[small];
      } else parts.push({ glyphs: glyph, sound: KANA[glyph] || '' });
    }
    parts.forEach((part, i) => { if (part.glyphs === 'っ') part.sound = parts[i + 1].sound[0]; });
    return parts;
  }

  // How often each hiragana is used: its count in the readings of the example sentences in
  // Tono, Yamazaki and Maekawa's Frequency Dictionary of Japanese, from
  // https://gist.github.com/fasiha/0f8a49868bbd0c532614 with きゃ and the like counted as
  // two. を is left out, as it is only a particle, and so is っ, which wasn't counted.
  const KANA_USE = {
    あ: 1076, い: 5943, う: 3551, え: 713, お: 1111, か: 3590, き: 1824, く: 2011, け: 878, こ: 1938,
    さ: 1192, し: 3783, す: 1420, せ: 826, そ: 662, た: 3489, ち: 1002, つ: 1386, て: 2008, と: 1631,
    な: 1856, に: 2435, ぬ: 54, ね: 350, の: 3334, は: 3331, ひ: 495, ふ: 342, へ: 186, ほ: 434,
    ま: 1500, み: 582, む: 227, め: 535, も: 869, や: 416, ゆ: 215, よ: 590, ら: 994, り: 1044,
    る: 1693, れ: 1415, ろ: 321, わ: 817, ん: 3682, が: 1980, ぎ: 262, ぐ: 80, げ: 237, ご: 350,
    ざ: 120, じ: 1374, ず: 172, ぜ: 117, ぞ: 106, だ: 1428, ぢ: 1, づ: 47, で: 1463, ど: 466,
    ば: 289, び: 204, ぶ: 258, べ: 217, ぼ: 110, ぱ: 57, ぴ: 17, ぷ: 18, ぺ: 5, ぽ: 22,
    ゃ: 371, ゅ: 694, ょ: 1599
  };

  // The Japanese word for each day of two years, after which it starts over. Every word is
  // in it, and some come round more often, so that over time each glyph is on the board
  // about as often as it is used.
  const JAPANESE_DAYS = 730;
  const JAPANESE_MOST = 12;   // times a word may come round in that

  function japaneseCalendar() {
    const glyphs = Object.keys(KANA_USE);
    const total = glyphs.reduce((sum, glyph) => sum + KANA_USE[glyph], 0);
    const goal = glyphs.map((glyph) => KANA_USE[glyph] / total);
    const words = JAPANESE.map(([, kana]) => [...kana].map((glyph) => glyphs.indexOf(glyph)).filter((g) => g >= 0));
    const times = words.map(() => 1);
    const shown = glyphs.map(() => 0);
    let all = 0;
    const show = (word, by) => { for (const g of word) shown[g] += by; all += by * word.length; };
    words.forEach((word) => show(word, 1));
    // Each day left goes to the word that brings the mix nearest the goal.
    for (let day = words.length; day < JAPANESE_DAYS; day++) {
      let best = -1, least = Infinity;
      words.forEach((word, w) => {
        if (times[w] >= JAPANESE_MOST) return;
        show(word, 1);
        let off = 0;
        for (let g = 0; g < goal.length; g++) off += (shown[g] / all - goal[g]) ** 2 / (goal[g] + 0.002);
        show(word, -1);
        if (off < least) { least = off; best = w; }
      });
      times[best]++;
      show(words[best], 1);
    }
    // A word's turns are evenly spaced, and neighbours on the list start far apart.
    const turns = [];
    times.forEach((n, w) => {
      const start = (w * 0.618034) % 1;
      for (let k = 0; k < n; k++) turns.push([(k + start) / n, w]);
    });
    return turns.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, w]) => JAPANESE[w]);
  }

  let calendar;   // worked out once, when first asked for

  function japaneseOn(date) {
    calendar = calendar || japaneseCalendar();
    const [written, kana, sound, meaning] = calendar[dayNumber(date) % calendar.length];
    return { written, kana, sound, meaning };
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
    return { name: shown[day][0] };
  }

  const api = { WORDS, JAPANESE, KANA_USE, BIRDS, wordOn, japaneseOn, glyphSounds, birdOn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Daily = api;
})(typeof self !== 'undefined' ? self : this);
