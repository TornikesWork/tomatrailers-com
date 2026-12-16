# Enterprise Stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** `enterprise.tomatrailers.com` opens only for people with the `enterprise` grant, shows a shell, and its tables are backed up daily.

**Architecture:** A module in the existing Worker: `src/ent/*` + `public/enterprise/*`, routed by host like finance. Google sign-in reuses `src/site/google.js`; permission is the existing site list.

**Tech Stack:** Cloudflare Worker, D1, R2, vanilla JS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-enterprise-app-design.md` (sections 3, 4, 9). Stages 2 to 4 get their own plans.

## Global Constraints
- No change in `src/fin`, `public/finance`, `tests/fin`. No writes to `fin_*`.
- Migrations only add; tables are `ent_*`. UI is Georgian.
- Nothing is pushed, deployed or migrated remotely without the owner's yes.

## Review Focus
- Grant taken away with a session open: next request is 401 (Task 1).
- A finance-only person opens enterprise: refused (Task 1).
- A reader sends a write: 403; a write with a foreign or missing Origin: 403 (Task 1).
- The finance backup fails: the enterprise backup still runs, and the reverse (Task 2).
- The old cookie of a blocked person: 401 (Task 1).

### Task 1: Host, sign-in, permission
**Files:** create `migrations/0014_enterprise.sql`, `src/ent/{auth,google,router,host}.js`, `public/enterprise/{index.html,app.js,style.css,favicon.svg,robots.txt}`, `tests/ent/{helpers,auth.test,hosts.test}.js`; modify `src/worker.js`, `src/site/access.js`, `public/app.js`, `wrangler.jsonc`, `vitest.config.mjs`, `tests/site/access.test.js` (owner link list only).

**Interfaces (produces):**
- `createSession(db, personId) -> token`, `currentUser(req, env) -> {id,email,name,owner}|null` (auth.js)
- `enterpriseSignIn(req, env, url) -> Response` (google.js)
- `handleEnterprise(req, env, ctx) -> Response`; a route is `{method, path, handler, anyone?}`; every non-GET route is owner-only unless `anyone` (router.js)
- `enterpriseHost(req, env, ctx, url) -> Response` (host.js)

- [ ] Write the tests from Review Focus plus host separation; run, see them fail
- [ ] Implement; `npx vitest run tests/ent tests/site` passes
- [ ] Commit

### Task 2: Backup
**Files:** create `src/ent/backup.js`, `tests/ent/backup.test.js`; modify `src/worker.js` (`scheduled`).

**Interfaces:** `backupEnterprise(env, now?) -> key`, key `ent-backups/YYYY-MM-DD.json`, all `ent_*` tables except `ent_sessions`; `entDaily(env)` also drops expired sessions.

- [ ] Tests: dump content, no sessions, isolation both ways; run, see them fail
- [ ] Implement; the whole `npm test` passes; commit

### Task 3: Check
- [ ] `git diff origin/main --stat -- src/fin public/finance tests/fin` is empty
- [ ] Local run on a local database: login screen and shell at 390 px and desktop; docs (README, CLAUDE.md) updated; commit
