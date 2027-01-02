// Which stories the board's headlines tile shows, and in what order: useful local news, the
// big national and world stories, the followed teams, and AI, security, science and games. Pure
// picking over items already fetched (espn-news.mjs does the fetching), so it is easy to test.

const HOUR = 60 * 60 * 1000;
// Nothing older than this goes up, even if a section is short or empty for a while. Government
// sources post a few times a week, so their items carry their own, longer `hours`.
const MAX_AGE_HOURS = 12;

// ESPN team news. `path` and `id` are ESPN's; the teams are the ones the sports tile follows
// (DEFAULT_FOLLOWED_TEAMS in dashboard/js/dashboard-sports.js).
export const TEAM_FEEDS = [
  { label: 'Kentucky', path: 'basketball/mens-college-basketball', id: 96 },
  { label: 'Kentucky', path: 'football/college-football', id: 96 },
  { label: 'Kentucky', path: 'basketball/womens-college-basketball', id: 96 },
  { label: 'Louisville', path: 'basketball/mens-college-basketball', id: 97 },
  { label: 'Louisville', path: 'football/college-football', id: 97 },
  { label: 'Louisville', path: 'basketball/womens-college-basketball', id: 97 },
  { label: 'Reds', path: 'baseball/mlb', id: 17 },
  { label: 'Bengals', path: 'football/nfl', id: 4 },
  { label: 'FC Cincinnati', path: 'soccer/usa.1', id: 18267 },
  { label: 'Liverpool', path: 'soccer/eng.1', id: 364 },
  { label: 'Seahawks', path: 'football/nfl', id: 26 },
  { label: 'Mariners', path: 'baseball/mlb', id: 12 },
  { label: 'Kraken', path: 'hockey/nhl', id: 124292 },
  { label: 'Panthers', path: 'hockey/nhl', id: 26 },
  { label: 'Timbers', path: 'soccer/usa.1', id: 9723 },
  { label: 'Thorns', path: 'soccer/usa.nwsl', id: 15362 },
  { label: 'Racing Louisville', path: 'soccer/usa.nwsl', id: 20905 },
];

// Crime, crashes and funerals.
const LOCAL_DROP = /\b(shoot\w*|shot|stabb\w*|murder\w*|homicide|kill\w*|dead|dies|died|death\w*|fatal\w*|crash\w*|wreck|collision|hit by|struck by|critical condition|injur\w*|arrest\w*|charg(ed|es)|accused|convicted|sentenced|court|trial|jail|prison|custody|suspects?|police|deputies|sheriff\S*|troopers|coroner|DUI|theft|robb\w*|assault\w*|abuse|standoff|chase|citation|funeral|obituar\w*|mourns?|remembers?|legacy|house fire|home fire)\b/i;
// A crash that shuts a road is still worth knowing about.
const ROAD_SHUT = /\b(road|lanes?|highway|interstate|I-\d+|street|bridge)\b.*\b(closed|closes|closure|shut|blocked|reopens?)\b|\b(closed|closes|closure|shuts?|blocked|reopens?)\b.*\b(road|lanes?|highway|interstate|I-\d+|street|bridge)\b/i;
const LOCAL_USEFUL = /\b(weather|snow\w*|ice|icy|freez\w*|cold|heat|storms?|flood\w*|tornado\w*|winds?|outages?|earthquake|traffic|roads?|lanes?|detours?|construction|bridge|I-64|I-75|New Circle|closed|closures?|closing|reopen\w*|schools?|FCPS|library|parks?|council|mayor|city of|water|sewer|billing|utility|utilities|trash|recycl\w*|tax(es)?|Lextran|airport|opens?|opening|events?|festival|parade|concert|fireworks|things to do|free|hospital|blood|vaccin\w*|recall\w*|election|voters?|voting|budget|restaurants?|downtown|shortage)\b/i;
const NEARBY = /\b(Lexington|Fayette|LFUCG|Bluegrass|Central Kentucky)\b/i;
export const NAMES_KENTUCKY = /\b(Kentucky\w*|Ky\.?|KY|Beshear|Frankfort|Lexington|Fayette|Bluegrass)\b/;
// Kentucky towns too far off for their services and events to matter here.
const FAR = /\b(Louisville|Jefferson County|Middlesboro|Corbin|London|Pikeville|Paducah|Bowling Green|Owensboro|Hopkinsville|Ashland|Covington|Knox County|Laurel County|(Western|Eastern|Northern|Southern) Kentucky|Tennessee|Cincinnati)\b/i;

// Crime anywhere. Narrower than the local list: deaths, courts and police also turn up in
// national stories about storms, wars and rulings, and those stay.
const CRIME = /\b(shooting|shooter|gunman|gunmen|gunfire|shot (dead|and killed)|shoots|stabb\w*|murder\w*|homicide|manslaughter|slaying|rap(e|ed|ist)|sexual(ly)? (assault|abuse)\w*|sex (crimes?|offen\w*|traffick\w*)|kidnap\w*|abduct\w*|robb(ed|ery|eries|ers?)|burglar\w*|carjack\w*|arson\w*|serial killer|killer|suspects?|manhunt|arrested|charged with|DNA evidence)\b/i;

// Not a story of its own: programs, roundups, shopping, advice, lists.
const NOT_NEWS = /\b(news brief|newsletter|podcast|deals?|discounts?|coupons?|gift guide|best price|tips for|simple ways|how to|what to know|what to expect|here's (what|how|why)|things to|to watch in|in memoriam|top picks|our picks|best .*(20\d\d|ever)|top \d+|\d+ best|the best|review|ranking|ranked|quiz|crossword|sweepstakes|charity drive|from the archives|release schedule|explained|cards to buy)\b|\. And, |\?$|^(commentary|column|watch|watch live|video|photos|in pictures|opinion|feature|replay|exclusive discounts)\b.{0,12}:|\$\d+ off|low price/i;

// The only tech stories wanted are about AI and cybersecurity.
export const AI_SECURITY = /\b(AI|A\.I\.|artificial intelligence|chatbots?|OpenAI|ChatGPT|Anthropic|LLMs?|deepfakes?|cyber\w*|hack(s|ed|ers?|ing)?|data breach\w*|malware|ransomware|phishing|spyware|botnets?|zero[- ]days?|vulnerabilit\w*|security (flaws?|holes?|bugs?)|flaws?|exploit\w*|backdoor\w*|infostealer\w*|encryption)\b/i;
// Gadgets and the like never go up, in any section, unless the story is about their security.
const CONSUMER_TECH = /\b(iphones?|ipads?|ios \d+|android|smartphones?|galaxy (s|z|a|watch|buds|tab)\w*|pixel \d\w*|laptops?|macbooks?|headphones?|earbuds?|airpods|smartwatch\w*|apple watch|smart (glasses|home|speakers?|rings?|tvs?)|gadgets?|accessor(y|ies)|usb|chargers?|power banks?|robot vacuums?|e-?readers?|kindle|CES)\b/i;
const SECURITY = /\b(cyber\w*|hack\w*|breach\w*|malware|ransomware|phishing|spyware|vulnerabilit\w*|flaws?|zero[- ]days?|security)\b/i;
const consumerTech = (title) => CONSUMER_TECH.test(title) && !SECURITY.test(title);

// Human interest: none of it, local or national.
const HUMAN_INTEREST = /\b(heartwarming|heartfelt|inspir(es?|ed|ing|ation\w*)|hero(es|ic)?|good samaritan|beloved|surpris(es|ed) (with|by)|reunit\w*|birthday|turns 1\d\d|miracle|against all odds|to honou?r|in (his|her|their) (honou?r|memory)|gives? back|kindness|dreams?|journey|passion|meet the|(shares?|sharing) (\w+ )?(story|stories|hopes|memories)|hopes for|first baby|back to life|goes viral)\b/i;

const STOP_WORDS = new Set(('a an and are as at be been but by for from had has have he her his how in into is it its more new '
  + 'no not now of off on or our out over said say says she than that the their them they this to up us was we were what when '
  + 'where who why will with you your after about against amid before between could during first former just may one two three '
  + 'under would years year day days today people trump trumps president u.s america american americans world news 2026 2027').split(' '));

const time = (item) => Date.parse(item.pubDate) || 0;
const newest = (a, b) => time(b) - time(a);
const recent = (item, now) => time(item) >= now - (item.hours || MAX_AGE_HOURS) * HOUR && time(item) < now + HOUR;

// Google News titles end " - Publisher".
export function cleanTitle(item) {
  const suffix = item.source ? ` - ${item.source}` : '';
  const title = String(item.title || '').trim();
  return suffix && title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = item.title.toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
}

// Useful things first, nearest first, then state news (`item.state`, from the statewide outlets).
export function pickLocal(items, now, limit = 6) {
  const kept = items
    .filter((item) => recent(item, now) && !HUMAN_INTEREST.test(item.title))
    // Government sources skip the rest: their headlines often end in a question, or mention police budgets.
    .filter((item) => item.government || !NOT_NEWS.test(item.title))
    .filter((item) => item.government || !LOCAL_DROP.test(item.title) || ROAD_SHUT.test(item.title))
    .filter((item) => item.government || NEARBY.test(item.title) || !FAR.test(item.title))
    .map((item) => ({ item, near: item.lexington || NEARBY.test(item.title) ? 1 : 0, useful: item.government || LOCAL_USEFUL.test(item.title) ? 2 : item.state ? 1 : 0 }))
    .sort((a, b) => (b.near + b.useful) - (a.near + a.useful) || newest(a.item, b.item));
  const useful = kept.filter((entry) => entry.useful);
  // A slow day leaves the section short or empty: filling it would let in human interest.
  return dedupe(useful.map((entry) => entry.item)).slice(0, limit);
}

function words(title) {
  return new Set(title.toLowerCase().replace(/[’']s?\b/g, '').replace(/u\.n\./g, 'un').split(/[^a-z0-9.]+/)
    .map((word) => word.replace(/^\.+|\.+$/g, ''))
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map((word) => (word.length > 4 ? word.replace(/(ing|ed|es|s)$/, '') : word)));
}

// A story is big when several outlets are running it. Each group is measured against its
// first story, so one thread can't chain unrelated stories together.
export function pickBig(outlets, now, limit = 5) {
  const groups = [];
  for (const { name, items } of outlets) {
    for (const raw of items) {
      const item = { ...raw, title: cleanTitle(raw), source: raw.source && name === 'Google' ? raw.source : name };
      if (!recent(item, now) || NOT_NEWS.test(item.title) || HUMAN_INTEREST.test(item.title) || consumerTech(item.title)) continue;
      const own = words(item.title);
      const group = groups.find((g) => [...own].filter((word) => g.words.has(word)).length >= 2);
      if (group) {
        group.items.push(item);
        group.outlets.add(item.source);
      } else {
        groups.push({ words: own, items: [item], outlets: new Set([item.source]) });
      }
    }
  }
  // Any outlet's wording can give it away, so the whole story goes.
  const ranked = groups.filter((group) => !group.items.some((item) => CRIME.test(item.title))).sort((a, b) => b.outlets.size - a.outlets.size);
  const big = ranked.filter((group) => group.outlets.size > 1);
  const picked = [];
  for (const group of big.length >= 3 ? big : ranked.slice(0, 3)) {
    const item = group.items.sort(newest)[0];
    // Outlets can word one story so differently that it makes two groups.
    const own = words(item.title);
    if (!picked.some((other) => [...words(other.title)].filter((word) => own.has(word)).length >= 3)) picked.push(item);
  }
  return picked.slice(0, limit);
}

// Regular columns, and league-wide or gambling pieces.
const TEAM_FILLER = /as it happened|transfer rumou?rs|round-?up|news and notes|\bnews:|open thread|discussion|survey|nominations?|predictions?|prognostications|power rankings|\bodds\b|\bbets?\b|podcast|how to watch|what to watch|mailbag/i;

// `results` pairs each TEAM_FEEDS entry with ESPN's articles for it; `sites` are other
// outlets' team pages. Two stories a team, so a busy one leaves room for the others.
export function pickTeams(results, now, sites = [], limit = 6) {
  const espn = results.flatMap(({ team, articles }) => (articles || [])
    .filter((article) => ['Story', 'HeadlineNews', 'Recap'].includes(article.type))
    // An article tagged with many teams is a league-wide list, not news about this one.
    .filter((article) => {
      const ids = new Set((article.categories || []).filter((c) => c.type === 'team' && c.teamId).map((c) => c.teamId));
      return ids.has(team.id) && ids.size <= 2;
    })
    .map((article) => ({ title: article.headline || '', pubDate: article.published, source: 'ESPN', label: team.label })));
  const others = sites.flatMap(({ name, label, items }) => items
    .filter((item) => !NOT_NEWS.test(item.title))
    .map((item) => ({ title: item.title, pubDate: item.pubDate, source: name, label })));
  const counts = new Map();
  return dedupe([...espn, ...others].sort(newest))
    .filter((item) => item.title && recent(item, now) && !TEAM_FILLER.test(item.title))
    .filter((item) => {
      counts.set(item.label, (counts.get(item.label) || 0) + 1);
      return counts.get(item.label) <= 2;
    })
    .slice(0, limit);
}

// Wargamer runs a lot of essays and guides; these are the titles that report something.
export const TABLETOP_NEWS = /\b(announc\w*|reveal\w*|launch\w*|release[sd]?|new|ban(s|ned)?|unban\w*|errata|nerfs?|returns?|cancel\w*|sells?|sold|price|leak\w*|confirm\w*)\b/i;

// Help pages, explainers and year-end lists.
const EXPLAINER = /^(how|why|what|when|these|the meaning)\b|\b(map and guide|settings|fix it|on this day|photo of the day|(best|biggest|top|wildest)\b.*\b20\d\d)\b/i;

// The newest few from each source, so a busy one doesn't fill the section.
export function pickTopics(sources, now, limit = 8) {
  const picked = sources.flatMap(({ name, label, items, max, only }) => items
    .map((item) => ({ ...item, title: cleanTitle(item), source: name, label }))
    // The gaming sites write some very long headlines; they'd be small type on the board.
    .filter((item) => recent(item, now) && item.title.length <= 110 && !NOT_NEWS.test(item.title) && !consumerTech(item.title))
    .filter((item) => !EXPLAINER.test(item.title) && (!only || only.test(item.title)))
    .sort(newest)
    .slice(0, max));
  return dedupe(picked.sort(newest)).slice(0, limit);
}

// One from each section in turn, so a glance over a minute gets some of everything.
export function interleave(sections) {
  const out = [];
  const longest = Math.max(0, ...sections.map((section) => section.items.length));
  for (let i = 0; i < longest; i++) {
    for (const { label, items } of sections) {
      if (items[i]) {
        const { title, source, pubDate, dateOnly } = items[i];
        out.push({ label: items[i].label || label, title: cleanTitle(items[i]), source, pubDate, ...(dateOnly && { dateOnly }) });
      }
    }
  }
  return out;
}
