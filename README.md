# jaredluyster.com

Source for jaredluyster.com and its subdomains. Every site here is static: no build step and no
package manager. Each one is a folder, and a handful of Cloudflare Pages projects, plus GitHub
Pages, each serve a different slice of the repo.

This repo is **public**. Private data (calendar entries, comic plans, condo documents, access
allowlists) lives in Cloudflare R2 and Pages secrets, never in a commit.

## What deploys where

| Host | Serves | Deploys |
|---|---|---|
| Cloudflare Pages `jaredluyster-com` | The repo root: `jaredluyster.com`, `www`, and the tool subdomains below | Git-integrated, every push to `main` |
| Cloudflare Pages `mcboop-daily` | `news/` (news.) and `calendar/` (calendar.) | `.github/workflows/deploy-mcboop-daily.yml`, on pushes touching those folders |
| Cloudflare Pages `mcboop-sports` | `sports/` (sports.) | Git-integrated, root directory `sports/`, every push to `main` |
| Cloudflare Pages (bluegrasscube) | `bluegrasscube/` (bluegrasscube.) | Git-integrated, root directory `bluegrasscube/` |
| GitHub Pages | `docs/` (wizardbattle.) | Every push to `main` |
| Cloudflare Worker `roto-draft-room` | `roto-worker/`, the Roto multiplayer Durable Object | By hand: `npx wrangler deploy --config roto-worker/wrangler.toml` |

Not in this repo: the radio stream (private `radio-service` repo, self-hosted behind a Cloudflare
Tunnel; `radio/` here is only the player page), the BCS site (`bcs-website` repo) and
`bluegrasstcg.online` (`bluegrasstcg` repo).

## Tool subdomains on the root project

`functions/_middleware.ts` rewrites `<name>.jaredluyster.com` onto the matching folder. It also
404s files that must never be served (`wrangler.toml`, `roto-worker/`, anything under `tests/`).

| Subdomain | Folder | Backend |
|---|---|---|
| roto. | `roto/` | `functions/roto/api` → `roto-draft-room` Durable Object |
| social. | `social/` | `functions/social/api` → R2 |
| comic. | `comic/` | `functions/comic/api` → R2 (public reader, private planner) |
| fhcondos. | `fhcondos/` | `functions/fhcondos/api` → R2 |
| dvr. | `dvr/` | `functions/dvr/api` → R2 (YouTube queue; Plex is switched off) |
| dashboard. | `dashboard/` | `functions/dashboard/api` → Open-Meteo, NWS, RainViewer, ESPN, NPR (public, keyless, no storage) |
| redzone. | `redzone/` | Switched off: `DISABLED_TOOLS` in `functions/_middleware.ts` makes it answer 404. Keep `functions/redzone/_lib/access.ts`, the other private APIs use it |
| qr., rebuild., wintergreen., radio. | same names | none |

Private APIs check the Cloudflare Access JWT themselves (`functions/redzone/_lib/access.ts`) and
fail closed with a 503 until their allowlist secret is set.

To add a tool subdomain: add the folder, add it to `SUBDOMAIN_ROOTS` in
`functions/_middleware.ts`, then add the custom domain to the `jaredluyster-com` Pages project.

## Scheduled jobs

Three Windows Scheduled Tasks on JARED-SERVER each run a script from `scripts/` in their own
dedicated clone. They pull `main`, generate data, and commit and push only if something changed.
The push is what redeploys.

- **Sports Picks Ledger** (5:00 AM ET): `scripts/picks-ledger.sh` writes `sports/picks-history/`
  and `sports/system-bets/`.
- **Sports Daily Brief** (7:30 AM ET): `scripts/sports-brief.sh` writes
  `sports/brief/snapshot.json`.
- **Comic Tracker** (6:00 AM and 6:00 PM ET): `scripts/comic-tracker/run-comic-tracker.sh` writes `calendar/comics.json`.

One more runs from the main checkout and never commits:

- **DVR Plex Sync** (every 15 minutes): `scripts/dvr-plex-sync.ps1`. The DVR is YouTube only for now:
  `PLEX_ENABLED` is `false` in `functions/dvr/api/[[path]].ts`, so the API ignores what this uploads and
  the page shows no Plex. Stop the Scheduled Task on JARED-SERVER if you don't want it running; set the
  flag to `true` to bring Plex back.

The videos in a private YouTube playlist named "DVR" (YouTube lets no app read Watch Later) are sent to
the queue by hand from the Mac: double-click `scripts/dvr-sync.command` (needs Node). One-time setup: a
Google Cloud OAuth client (Desktop app) in `~/dvr-sync/google-client.json`; the first run opens the
read-only sign-in and asks for a Cloudflare R2 write token.

The queue is in release order, newest first, whenever a video was added. Dates come from the channels' feeds, or are looked up on YouTube one video at a time; a show's episodes stay in the show's own order.

The page groups the queue by category (Sports, Games, History and so on), newest first within each. The list of which channel goes where is `dvr/categories.js`; a video from any other channel sits under Other.

The iPhone Home Screen icon is `dvr-icon.png`, pasted into `dvr/index.html` as a data URI (iOS 27 reportedly can't load a linked one). Add it from Safari: Firefox on iPhone ignores it and makes a letter.

The DVR also adds the Dan Le Batard Show's live streams to the queue by itself
(`functions/dvr/_lib/live.ts`): when the page loads, and every 2 minutes while it stays open, it checks the channel's Streams tab (at most
every 5 minutes) and takes in the one on air and any finished
since December 14, 2026. One request checks at most 16 channels (`PER_CHECK`), and the page asks again at once until
all are done: Cloudflare's free plan allows 50 requests per load, and this way the channel list can keep growing.
It does the same with Zaslow Show 2.0's full episodes ("FULL SHOW" or "PART ONE"/"TWO" uploads
on that show's own channel, read from its public feed; each one waits until 5:30 PM Eastern on the
day it's uploaded), and with Pablo Torre Finds Out's (every
upload but Shorts and trailers). Every channel here also puts its latest video in the queue the first time it's followed, however old, so a new one never starts empty. From William Osman, William Osman 2, Safety Third, Football America, Epic History, UsefulCharts, Lucy Rohden, Max Fisher, Sam Ellis, Johnny Harris, The Stepback with Blake Griffin, College Football Happy Hour, Star Wars Explained, The Stupendous Wave, Michael MacKelvie, Technology Connections, Jomboy Media, jakkuh, Katie Nolan, LoadingReadyRun, LRRMTG, LGR, Secret Base, Good Work, Jack and Zo, Climate Town, We Got Ice, Michael Reeves, LRR Tabletop, PBS Terra, Morning Brew, Dig., Eddy Burback, NakeyJakey, Ahoy, The Present Past, History Abridged, Wendover Productions, Be Smart, sn0ren, Speeed, Christophe and Lume it
takes every upload that isn't a Short, and from DamiLee every one newer than the DamiLee show below. From Taskmaster it takes new full episodes and specials of the UK show only (no NZ, Australia, Junior, podcasts or clips), and from Saturday Night Live only the full Weekend Updates ("Weekend Update ft. ...").

Shows on YouTube that the DVR follows one episode at a time (Taskmaster, Road Quest, 99% Invisible's 100 Objects and DamiLee) come from a
catalog in the repo, `functions/dvr/_lib/shows.ts`. When a new series is posted, add its playlist
to `scripts/dvr-show-catalog.mjs`, run `node scripts/dvr-show-catalog.mjs`, and push; a show you
were caught up on picks up the new episodes by itself. DamiLee is a fixed list: the channel's uploads (no Shorts), oldest first, from
"What Happens when Humans are gone?" to "The Hut Behind the Deadly Race to the South Pole". Newer ones go in the queue instead. A show with `loop: true` in that script (Taskmaster and Road Quest) start over from their first episode
after the last, instead of waiting.

Dropout shows work the same way (Gladlands is the first), except that an episode opens on Dropout in a new tab: Dropout
lets no other site play its videos. Press Watched when you're done and the next one comes up. To add one, give
`scripts/dvr-show-catalog.mjs` an entry with `dropout: "<the season page's address after watch.dropout.tv/>"` and run
`node scripts/dvr-show-catalog.mjs <key>`, which leaves the other shows as they are.

## Tests

Node's built-in runner, no install needed:

```bash
node --test tests/*.test.mjs
node --test roto/tests/*.test.js roto-worker/tests/*.test.js qr/tests/qr.test.js
node --test comic/tests/api.test.mjs fhcondos/tests/api.test.mjs dvr/tests/api.test.mjs redzone/tests/*.test.*
```

Only `tests/news-worker.test.mjs` runs in CI, as part of the news + calendar deploy.

## Local preview

```bash
npx wrangler pages dev .        # root project, with functions/
npx wrangler pages dev sports   # sports, with its _worker.js
```

## Operations docs

`DEPLOY.md` and `INFRASTRUCTURE.md` hold per-site setup history, Access policies, R2 buckets and
machine details. They are gitignored on purpose and kept on JARED-SERVER only.
