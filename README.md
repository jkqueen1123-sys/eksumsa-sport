# EKSUMSA Sports

The official digital sports hub for the Ekiti State University Medical Students' Association.

## Current foundation

- Responsive single-page sports hub with mobile navigation.
- Programme directory with category filters.
- Match centre with separate fixture and result states.
- Football-only EKSUMSA Ballon d'Or scoring workspace.
- Draft v1 scoring rulebook saved under `docs/ballon-dor-rulebook-v1.md`.
- Sports newsroom landing section.
- Accessible layouts and reduced-motion support.

## Ballon d'Or scoring workspace

Open `/ballon-dor.html` to register players, enter match statistics, record team achievements and individual honours, generate the top-15 statistical shortlist, enter final voting and calculate the 50% / 35% / 15% award score.

**Prototype limitation:** scoring records are currently stored in the browser's local storage. They are not shared between administrators or devices and there is no administrator authentication yet. Export JSON backups regularly. A shared database and secure admin roles are the next integration phase.

The scoring engine is in `ballon-dor-engine.js`; the workspace UI is in `ballon-dor.html`, `ballon-dor.css` and `ballon-dor.js`.

## Deployment

This is a static website. Vercel serves the root `index.html` and the Ballon d'Or workspace directly; no build command or environment variables are required for this prototype.

Push updates to `main` to trigger the connected Vercel production deployment.

## Content integrity

Fixtures, results and news remain empty until official information is supplied and verified. Only verified match entries and awards contribute to Ballon d'Or points.

## Next development phase

Connect the scoring workspace to a shared database, administrator authentication, role permissions and an audit log. Then connect fixtures, teams, player profiles, news, registration and voting eligibility to the same data model.
