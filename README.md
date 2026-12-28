# Rink Radar 2.0

Type a ZIP code, see every ice rink nearby, and get their public skate, stick & puck, pickup
hockey and freestyle sessions on one page. Schedules are re-read from each rink's own website
automatically, so nobody has to type them in.

```
ZIP code ──► rinks within your radius ──► sessions for the day you pick, sorted by time
                 (OpenStreetMap)              (pulled from each rink's site every 6 hours)
```

## How it stays accurate

| Piece | What it does | How often |
|---|---|---|
| `discover-rinks` | Finds every named ice rink in the US from OpenStreetMap | Weekly |
| `build-zips` | Builds the ZIP → location lookup from US Census data | Weekly |
| `find-sources` | Visits rink websites and works out how each publishes its schedule | Weekly, 150 rinks per run |
| `update-schedules` | Reads every known schedule and writes fresh session files | Every 6 hours |

Schedules are read three ways:

1. **DaySmart booking calendars** (SkateQuest, MedStar Capitals Iceplex, Ashburn Ice House, and
   many rinks nationwide): read straight from DaySmart's public data feed. Most reliable.
2. **iCal / Google Calendar feeds**: read directly.
3. **Everything else** (regular web pages and PDFs): the page is downloaded and Claude, through
   the Anthropic API, lists only the sessions the page shows, each with a word-for-word quote
   from the page. Any session whose quote isn't actually on the page is thrown out.

Safeguards:
- Every session is checked: real dates in the next 14 days, sane times, 15 minutes to 6 hours long.
- If a rink's update fails, its last good schedule stays up, and after 36 hours the site labels it
  "may be out of date".
- If a page suddenly yields far fewer sessions than last time (a redesigned page, a temporary
  error), the new result is held back until the next run confirms it.
- Every session shows when it was last checked and links to the rink's own schedule.
- The bot identifies itself, waits between requests to the same site and respects robots.txt.

## Setup (about 20 minutes, all free except a little API usage)

You need a GitHub account (free) and an Anthropic API account (pay-as-you-go).

### 1. Put the code on GitHub
1. Sign in at github.com and click **New repository**. Name it `rink-radar`, make it **Public**,
   and create it.
2. On the empty repo page, click **uploading an existing file**. Drag in everything from this
   folder, including the hidden `.github` folder. On a Mac, press **Cmd+Shift+.** in Finder to
   show hidden folders. Commit.
   (Or use GitHub Desktop: clone the empty repo, copy these files in, commit and push.)

### 2. Turn on the website and the bot
1. Repo **Settings → Pages**: under "Build and deployment", set **Source** to **GitHub Actions**.
2. Repo **Settings → Actions → General**: under "Workflow permissions", choose **Read and write
   permissions** and save.

### 3. Add your Anthropic API key (for rinks with plain web pages and PDFs)
1. Go to console.anthropic.com, add a small amount of credit, and **set a monthly spend limit**
   under Billing (start low, like $10).
2. Create an API key.
3. In the repo: **Settings → Secrets and variables → Actions → New repository secret**.
   Name `ANTHROPIC_API_KEY`, value: your key.

Page sources are read at most once a day each and use a small, inexpensive model by default.
DaySmart and calendar rinks don't use the API at all. Watch usage in the Anthropic console for the
first week.

### 4. Point the site at your repo
Edit `site/config.js` on GitHub and replace `YOUR-GITHUB-USERNAME` with your username. This makes
"Report a problem" and "Request this rink" open issues in your repo.

### 5. Run it for the first time
1. Open the **Actions** tab. If asked, click to enable workflows.
2. Choose **Discover rinks and schedule sources** → **Run workflow**. This builds the nationwide
   rink list and ZIP lookup, finds schedule sources for the first 150 rinks, then starts the
   schedule update and publishes the site.
3. When it finishes, your site is at `https://YOUR-GITHUB-USERNAME.github.io/rink-radar/`.

After that it runs itself: schedules every 6 hours, new rinks and sources every Monday.

## Day-to-day

**Never re-upload the `site/data` folder after the first setup.** The bot owns it: uploading it again replaces live schedules with the empty starter files. When updating code, upload only the specific files that changed.


**Is everything working?** Each run of "Update schedules and publish site" ends with a summary
table of any rink that failed, went stale or was held back. `site/data/status.json` has the
details for every rink.

**Add or fix a rink by hand.** Edit `config/sources.json`. Examples:

```json
{ "rinkId": "skatequest", "adapter": "daysmart", "company": "skatequest" }
{ "rinkId": "some-rink-w123", "adapter": "ics", "url": "https://calendar.google.com/calendar/ical/.../public/basic.ics" }
{ "rinkId": "cabin-john", "adapter": "page", "urls": ["https://.../public-sessions/"] }
{ "rinkId": "gardens", "adapter": "page", "render": true, "urls": ["https://..."] }
```

`rinkId` must match an `id` in `site/data/rinks.json`. Use `"render": true` for pages that only
fill in their schedule with JavaScript (the bot loads them in a headless browser first). Add
`"hint"` to give the page reader context, like `"Only Rink 1 is public"`. Add `"disabled": true`
to pause a source.

Two more options for page sources:

- `"follow": "calendar of activities"` reads the links on the page whose text matches that
  pattern (for example this month's and next month's calendar PDFs) instead of the page itself.
  `"followMax"` caps how many links it reads (default 3).
- `"model": "claude-sonnet-5-6"` uses a stronger model for that one source. Only use it for
  dense calendars that the default model misreads; it costs more per read.

The reader also drops any session whose start time doesn't appear in the quote it gives as
evidence, so a time that was converted wrong never reaches the site.

To see exactly what the reader sees and answers for a source, run
`node scripts/debug-page.mjs <rinkId>` (needs `ANTHROPIC_API_KEY`).

A rink that's missing or wrong in OpenStreetMap can be added or corrected in
`config/rinks.manual.json`. Manual entries always win.

**Sharpen a DaySmart rink.** Run `node scripts/daysmart-types.mjs <company>` on your computer to
list that rink's event types, then add a `typeMap` such as `{ "8": "skate", "17": "pickup" }`.

**Scale up faster.** In repo **Settings → Secrets and variables → Actions → Variables**:
- `RR_AUTO_PAGES` = `true` lets the weekly discovery add page sources automatically
  (otherwise only DaySmart and calendar sources are added; page suggestions wait in
  `config/sources.suggested.json` for you to approve)
- `RR_COUNTRIES` = `US,CA` to include Canada
- `RR_MODEL` to choose a different Claude model for page reading

Running "Discover rinks…" by hand with a bigger limit (for example 500) checks more rinks at once.

## Run it on your own computer (optional)

Needs Node.js 20 or newer. No packages to install.

```
npm test                         # run the tests
node scripts/serve.mjs           # preview the site at http://localhost:8080
node scripts/update-schedules.mjs --only skatequest   # try one rink (page rinks need ANTHROPIC_API_KEY set)
```

## Data and credits

Rink locations © OpenStreetMap contributors, available under the Open Database License. ZIP code
locations from the U.S. Census Bureau gazetteer. Session times come from each rink's own published
schedule. Always confirm with the rink.

See `ROADMAP.md` for what's next.
