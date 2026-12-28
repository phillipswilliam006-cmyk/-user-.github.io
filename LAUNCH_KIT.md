# Rink Radar launch kit ($0)

Everything here is free. Replace `YOUR-SITE` with your site address, for example
`https://phillipswilliam006-cmyk.github.io/rink-radar/`.

## 1. Fifteen-minute setup (once)

- [ ] **Rename the repo to `rink-radar`** (Settings → General → Repository name). Your address becomes
      `https://phillipswilliam006-cmyk.github.io/rink-radar/`. Update `repo:` in `site/config.js` to match.
- [ ] **Visitor stats (GoatCounter, free):** sign up at goatcounter.com, choose a code like `rinkradar`,
      and put it in `site/config.js` as `goatcounter: "rinkradar"`. You'll see visits, searches (first 3
      digits of the ZIP only) and clicks out to rink schedules, the best sign people find it useful.
- [ ] **Google Search Console (free):** search.google.com/search-console → Add property → URL prefix →
      your site address → verify with the "HTML file" method (download the file, upload it into the `site`
      folder on GitHub). Then Sitemaps → submit `sitemap.xml`. This gets your rink pages into Google.
- [ ] **Bing Webmaster Tools (free):** bing.com/webmasters → import from Google Search Console.
- [ ] **Check the share preview:** paste your link into a text to yourself. You should see the Rink Radar card.
- [ ] **Status check:** open `YOUR-SITE/status.html`. Fix any red or "empty" rinks before promoting.

## 2. Weekly routine (20 minutes)

1. Open `status.html`. Anything red, stale or 0 sessions? Fix or note it.
2. Spot-check 3 rinks against their own websites (rotate through the list).
3. Look at GoatCounter: visits, searches, outbound clicks. Write the numbers down.
4. Answer any GitHub issues (wrong times, rink requests, coach sign-ups).
5. Post one useful thing somewhere (an area page link, "outdoor rinks open this weekend", etc.).

**Targets for the first 6 weeks:** every DMV rink "ok" · 100 visitors a week · a third of them returning.

## 3. Pages worth sharing

| Page | Address |
|---|---|
| Homepage | `YOUR-SITE` |
| Stick & puck near DC this week | `YOUR-SITE/near/dc/stick-and-puck.html` |
| Pickup hockey near DC | `YOUR-SITE/near/dc/pickup-hockey.html` |
| Public skating near DC | `YOUR-SITE/near/dc/public-skate.html` |
| Outdoor rinks near DC | `YOUR-SITE/near/dc/outdoor-rinks.html` |
| Freestyle ice near DC | `YOUR-SITE/near/dc/freestyle.html` |
| Any single rink | `YOUR-SITE/rinks/cabin-john.html` (see `YOUR-SITE/rinks/index.html`) |

Every rink and area page has **Google Calendar / Apple** buttons. Subscribing puts every upcoming session
into someone's calendar, and it updates itself. That works as a free alert system, so mention it in posts.

## 4. Outreach drafts

### Email to a rink manager
> **Subject:** Your public sessions are listed on Rink Radar (free). Is everything right?
>
> Hi,
>
> I'm Will. I run Rink Radar, a free site that puts public skate, stick & puck, pickup and freestyle times
> from DC-area rinks on one page so skaters don't have to check a dozen websites. Your rink is listed here,
> pulled from your published schedule: YOUR-SITE/rinks/RINK-ID.html
>
> Could you take a quick look and tell me if anything is off? If your schedule lives somewhere better
> (a calendar feed or booking page), point me to it and I'll use that. Every listing links back to your
> own site for booking.
>
> If it's useful, feel free to share it with your skaters.
>
> Thanks,
> Will

### Reddit (r/washingtondc, r/nova, r/maryland; check each sub's self-promotion rules first)
> **Title:** I made a free site that shows every public skate, stick & puck and pickup hockey session in the DC area on one page
>
> In high school I built a little site listing DMV rink schedules, and I've just rebuilt it properly. It
> reads each rink's own schedule every few hours, so it stays current, and it includes the outdoor rinks
> (Sculpture Garden, Wharf, Canal Park, Reston, Silver Spring, etc.) for the season.
>
> Enter a ZIP, pick a day, see everything nearby. You can also subscribe to a rink or "stick & puck near DC"
> in Google/Apple Calendar.
>
> YOUR-SITE
>
> No ads, no sign-up. If a time is wrong or your rink is missing, tell me and I'll fix it.

### Hockey group / Facebook group / group chat
> For anyone hunting for ice: I built a free site that lists every stick & puck and pickup session at DC-area
> rinks for the next two weeks, updated automatically from the rinks' own schedules.
> Stick & puck this week: YOUR-SITE/near/dc/stick-and-puck.html
> Pickup: YOUR-SITE/near/dc/pickup-hockey.html
> You can add either to your calendar so new sessions show up on their own. Corrections welcome!

### Figure skating club
> Hi! I run Rink Radar, a free site that collects freestyle sessions across DC-area rinks on one page,
> updated from each rink's schedule: YOUR-SITE/near/dc/freestyle.html
> Skaters can subscribe in Google/Apple Calendar to get new freestyle ice automatically. Would you be open
> to sharing it with your members? Happy to fix anything that's wrong.

### Nextdoor / neighborhood list (seasonal)
> Looking for somewhere to skate over break? Here's every outdoor and indoor public skate near us this week,
> with times pulled from each rink's own site: YOUR-SITE/near/dc/public-skate.html
> Outdoor rinks only: YOUR-SITE/near/dc/outdoor-rinks.html

### Short pitch for a campus paper or local news
> **Subject:** Student rebuilds his high school project into a free ice-time finder for DC rinks
>
> Hi, I'm Will, a political science student at Syracuse. In high school I made "Rink Radar," a simple page
> listing DMV rink schedules. This winter I rebuilt it into a site that automatically reads every
> DC-area rink's schedule, including the outdoor holiday rinks, and shows all public skate, stick & puck
> and pickup times on one page. It's free and ad-free, and next I'm adding Syracuse-area rinks.
> YOUR-SITE. Happy to talk if it's a fit.

## 5. Next region: Syracuse
The weekly discovery now checks DC, MD, VA **and NY** rink websites first (change with the repo variable
`RR_FIND_STATES`). Once Syracuse rinks show up on `status.html`, the Syracuse area pages appear
automatically at `YOUR-SITE/near/syracuse/...`.

## 6. Coaches (later revenue, free sign-up now)
The footer has a "Coaches & trainers: get on the list" link that opens a GitHub form. Collect names now;
build the directory once there are enough of them and enough visitors.
