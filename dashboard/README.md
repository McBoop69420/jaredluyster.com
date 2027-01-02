# dashboard.jaredluyster.com

A wall dashboard on one screen: clock, current conditions, hourly and 5-day forecast, local
radar, sports scores and headlines. The layout shifts with the time of day (`?layout=morning`,
`midday` or `evening` holds one).

Based on **Weatherscan Local XL** by Mist Weather Media (Joe Molinelli, COLSTER, PicelBoi,
JensonWx, SSPWXR, zachNet), released under the GPL in [LICENSE](LICENSE). The classic slideshow,
the cycling 4-box layout, the audio, the setup wizard's art and the Electron/kiosk wrappers were
dropped; what is left is the "board" view.

## How it fits the site

It is a normal tool subdomain: `functions/_middleware.ts` serves this folder at
`dashboard.jaredluyster.com/`, and the page reads its data from `/dashboard/api/*`
(`functions/dashboard/api/[[path]].ts`) by that absolute path, as the other tools do.

| Route | Source |
|---|---|
| `/dashboard/api/twc/...` | Open-Meteo (weather, forecast, UV), NWS (alerts), RainViewer (radar frames and tiles). `functions/dashboard/_lib/twc.mjs` answers in the response shapes the page was written for (the Weather Company API it was built on no longer issues keys). |
| `/dashboard/api/sports` | ESPN scoreboards (`_lib/espn-news.mjs`); college basketball is cut to games between two NET top-40 teams, plus the NCAA tournament, and the NBA and NHL to national broadcasts (ESPN+ doesn't count) |
| `/dashboard/api/news` | Google News top stories (NPR if that fails), NPR science and the local stations' feeds or a Google News search for the home city (`_lib/espn-news.mjs`). `board` in the answer is what the headlines tile shows (see below) |

Everything is public, read-only and keyless: there is no Access gate, no secret and no R2 bucket.
Responses are cached at Cloudflare's edge per URL (weather 5-10 min, sports 1 min, news 5 min,
radar tiles for a day), so a screen refreshing constantly costs the upstreams one request per TTL.

## Things to know

- The home city (Lexington, KY) is set in `js/config.js` / `js/location.js`. The radar basemap is
  pre-cut to that window (`images/maps/local-*.png`, 540x360); a different city needs new cuts,
  see the note above `DASHBOARD_RADAR_ART_LAYERS` in `js/dashboard-weather.js`.
- `data/us-cities.json` (GeoNames cities over 5,000 people) names places and finds nearby towns
  without a geocoder; Nominatim is only a fallback for points far from any listed city.
- The bird of the day's photos come from Wikipedia, team logos come from ESPN's CDN and the moon phase from icalendar37.net, both loaded by the
  visitor's browser.
- Local preview: `npx wrangler pages dev .` from the repo root, then open
  `http://dashboard.localhost:8788/`.
- A fullscreen button shows in the bottom-right corner when the mouse moves (or press F); see `js/fullscreen.js`.
- Tests: `node --test tests/dashboard-api.test.mjs`.
- The site caches CSS and JS for a day (`_headers`), so `index.html` stamps its own scripts and
  stylesheets with `?v=...`. Change that stamp whenever you edit one of them, or visitors keep
  the old copy until the cache expires.
- An open board checks its own page every 3 minutes and reloads when those stamps change
  (`js/self-update.js`), so an edit with no new stamp isn't picked up. It holds off while the
  fullscreen button is on, since a reload would drop out of full screen.

## On a phone

An upright phone (600px wide or less) gets the same tiles in one column that scrolls: clock, conditions,
the two taking-turns places side by side, sports, headlines and the wizard. Each tile is
zoomed to the screen rather than redrawn, and sports scrolls in its own window as on the wall (PHONE in `board.css`, `BOARD_PHONE` in `js/board.js`).

## No radar when it's dry

When the newest radar frame shows no rain or snow (`radarPixelsShowRain` in `js/radar-frames.js`) the
radar isn't shown. With the first frame that shows some, it takes turns with the hourly and 5-day forecasts.
`?radar=off` or `?radar=on` holds it out or in.

## Headlines

One story at a time, in full, 12 seconds each. Nothing over 12 hours old, except CivicLex and the
Kentucky Legislature's news releases, which stay up two days. `_lib/board-news.mjs` picks them: useful local news
(no crime, crashes, funerals or human interest) and Kentucky state news (WUKY, Kentucky Today and Kentucky Lantern stories that don't mention Kentucky count as national),
national and world stories that more than one outlet is running (no crime),
ESPN and BBC Sport stories about the followed teams (no fan sites), AI and cybersecurity stories (no consumer tech), and science and games. The word lists and the team
list are at the top of that file; a team added to the sports tile needs adding there too.

## Words and bird of the day

The lists are in `js/daily.js`, and the date alone picks from them. The birds are ones seen around
Lexington that month. Each has a handful of photos in `js/bird-photos.js` (file names on Wikimedia Commons),
and a different one goes up each time the bird's turn comes round. A bird with none there gets the photo on
its Wikipedia page, so a new bird's name must be a page title there. The
Japanese word has a panel for each glyph with its sound under it, and the meaning below. Each time it comes
round it is on the next of four cards, each with its own Google Font: a shop curtain, a notebook page, a video
game's screen and a poster (`BOARD_KANA_LOOKS` in `js/board.js`, styles in `board.css`). Look at
every glyph before adding one: many fonts join or loop ど and も, which isn't the shape that is taught.
The words aren't shown equally often: over two years each hiragana comes up about as often as it is used in
Japanese (`KANA_USE` in `js/daily.js`, with its source). Adding a word needs no other change; the calendar works
itself out again, though that moves the days the other words fall on.
The row under the conditions has two halves that go through the same slides (hourly, 5-day, radar when
wet, word, bird, Japanese word), two or three apart and changing half a turn out of step (`BOARD_SLIDES` in
`js/board.js`).

## Weekends and holidays

The 5-day forecast tints weekends and names the holidays listed in `js/holidays.js`.

## High or low

Beside the current temperature the board shows the day's high from 5 AM to 2 PM, then the overnight low
(the coldest hour before 9 AM, from the hourly forecast). The rule is in `js/next-extreme.js`.

## Close games

Live games that are late and close are pinned at the top of the Sports tile under "Turn it on", with
the channel. What counts is in `js/close-games.js`: for example the 4th quarter within 8 points in
the NFL, college football and NBA, the 3rd period within a goal in the NHL, the 7th inning on within 2 runs in MLB, and
the 60th minute on within a goal in soccer.
