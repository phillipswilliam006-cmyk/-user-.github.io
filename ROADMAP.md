# Rink Radar roadmap

## Now (v2.0)
- ZIP code or current-location search with a radius
- Every nearby rink from OpenStreetMap, with live schedules where a source is known
- Public skate, stick & puck, pickup hockey and freestyle on one page, by day
- Automatic schedule updates every 6 hours, automatic discovery of new rinks weekly
- Freshness labels, report-a-problem and request-a-rink links

## Next
- Check each DMV rink's first results against its own site and tune its source (typeMaps, hints)
- Grow coverage state by state with `find-sources`, starting with the Northeast and Midwest
- Alerts: email or push when a session you care about is added or changes
- Prices and skate rental info per rink

## Later (noted, not started)
- **Rink reviews**: ratings and short reviews per rink (ice quality, crowding, rentals, parking).
  Needs user accounts and moderation, so a small backend database (for example Supabase) instead of
  static files.
- **Coach and trainer marketplace**: local skating coaches, hockey skills trainers and private
  instructors can list themselves by area, rink and specialty; skaters can browse and contact them.
  Needs accounts, profile moderation and possibly payments.
