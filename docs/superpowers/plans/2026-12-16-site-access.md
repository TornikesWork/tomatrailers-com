# Site sign-in and owner panel (phase 1)

**Goal:** Google sign-in on tomatrailers.com, one permission list, checked on the server by the site and the app.

**Approved in chat (2026-12-16):** one list on the site (not separate lists per app). Phase 2 (later): finance signs in with Google and checks the same list; finance roles stay.

## Decisions
- Tables in the site's D1: `site_people`, `site_sessions`, `site_grants`. Status `pending|approved|blocked` plus grants `app`, `finance`.
- Owner = secret `OWNER_EMAIL`, never stored as a role; always approved with every grant.
- Without `GOOGLE_CLIENT_ID`/`SECRET`/`OWNER_EMAIL` sign-in is off and no button shows (safe to deploy early).
- The app asks the site through a service binding (`Access.check`, not reachable from the internet). Unknown people are added as pending, so every request shows up in one panel. Any error refuses access.
- `www.tomatrailers.com` redirects to the apex.
- `/privacy` static page (needed to publish the Google client).
- `/admin` password panel stays as is.

## Tasks
1. Site: migration `0012_access.sql`, `src/site/access.js`, wiring in `src/worker.js`; test `tests/site/access.test.js` first.
2. Site: header sign-in menu, owner panel `/people`, `public/privacy.html`, README.
3. App: `cloud/src/accounts.js` asks `env.SITE.check`; `wrangler.jsonc` service binding; test first.
4. Run all tests, check in the browser.

## Rollout (owner's go-ahead needed)
Site migration + deploy, then secrets, then app deploy (the binding needs the site's `Access` entrypoint to exist), then check with a second account, then turn off Cloudflare Access on the app.
