# EKSUMSA Sports

The official digital sports hub for the Ekiti State University Medical Students' Association.

## Current foundation

- Responsive single-page sports hub with mobile navigation.
- Programme directory with category filters.
- Public live Match Centre with fixtures, live scoreboards, team statistics and written commentary.
- Restricted Match Operations Desk for authorised staff to publish fixtures and post real-time match updates.
- Football-only EKSUMSA Ballon d'Or scoring workspace, restricted to sports administrators and linked player-profile access.
- Draft v1 scoring rulebook saved under `docs/ballon-dor-rulebook-v1.md`.
- Sports newsroom landing section.
- Accessible layouts and reduced-motion support.

## Ballon d'Or scoring workspace

Open `/ballon-dor.html` to register players, enter Ballon d’Or performance records, record team achievements and individual honours, generate the top-15 statistical shortlist, enter final voting and calculate the 50% / 35% / 15% award score. Staff accounts are redirected away from this workspace.

**Shared database:** the Ballon d’Or workspace uses Supabase Auth (email sign-in links), a central PostgreSQL database and row-level security. Only approved addresses in `public.admin_users` can open the workspace. The first administrator email must be added by the project owner before sign-in is available. The page uses the publishable key only; privileged database credentials are never included in the website.

The scoring engine is in `ballon-dor-engine.js`; the workspace UI is in `ballon-dor.html`, `ballon-dor.css` and `ballon-dor.js`.

## Live Match Centre and staff operations

- Public audience page: `/match-center.html` — published fixtures, live scores, match clock, team statistics and written event commentary.
- Staff page: `/match-center-admin.html` — fixture publishing, match status and clock controls, goal/card/substitution events, written commentary and home/away statistics.
- Goal events update the scoreboard automatically. Deleting an event recalculates the score from the remaining goal events.
- Supabase Realtime publishes changes in matches, events and team statistics to public viewers. Anonymous access is read-only; staff updates are authorised by the active `sports_user_roles` staff role or an active sports administrator.
- Staff cannot read or submit Ballon d’Or player, scoring, team-honour or individual-honour records. Player accounts remain linked to their own Ballon d’Or profiles.

## Deployment

This is a static website. Vercel serves the root `index.html` and the Ballon d'Or workspace directly; no build command or environment variables are required for this prototype.

Push updates to `main` to trigger the connected Vercel production deployment.

## Content integrity

Fixtures, results and news remain empty until official information is supplied and verified. Only verified match entries and awards contribute to Ballon d'Or points.

## Next development phase

Next phase: connect the main match centre, team and player directory, fixtures, newsroom, registration and voting eligibility to the same governed data model. Add a dedicated audit log and competition administration screens.
