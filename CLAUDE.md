# Toma Finance — handover for any new session

Owner: Toma Trailers LLC (Georgia). O1 cargo trailers + teardrop campers (sales, some rentals), parts from China, TikTok marketing.
This repo also holds tomatrailers.com: since 2026-12-18 its own Worker `tomatrailers-site` in `site/` (one-page showcase, edited from the auth.tomatrailers.com panel through the `SiteContent` entrypoint; deployed by hand with `npm run deploy:site`, not by pushing main; see README). The finance app lives at finance.tomatrailers.com; the root Worker `tomatrailers-com` serves only finance and enterprise and must never get tomatrailers.com or www back in its routes.

## How to talk to the owner (IMPORTANT)
- Reply in Georgian, short and concrete, English technical terms in parentheses. The owner does NOT know English: translate any English text you show.
- Do not ask for approval at every step. Standing instruction: work autonomously, deploy, test, keep improving.
- Never invent prices, standards or laws; check and cite the source. Flag technical/legal/financial risks plainly.
- Never ask for secrets in chat. Secrets live only in Cloudflare dashboard (Workers & Pages → tomatrailers-com → Settings → Variables and Secrets).
- Do not delete the Cloudflare service token "Claude test" and do not attach it to Toma Finance (used by another chat for app.tomatrailers.com).
- Do not show environment/approval cards that confuse the owner; do not propose cloud-environment changes.
- No model names in commits. Commit trailer: `Co-Authored-By: Claude <noreply@anthropic.com>`.

## Stack
- Cloudflare Worker (src/worker.js) + D1 (migrations/, auto-applied) + R2 bucket DOCS + crons (*/15 AI retry, daily backup/cleanup).
- Frontend: vanilla JS SPA, Georgian UI: public/finance/app.js, style.css. Hash routes. Backend: src/fin/*.js (router.js registers all routes).
- Access: NO outer lock (the owner removed Cloudflare Access on 2026-12-16). The only gate: the shared window auth.tomatrailers.com (src/fin/window.js; needs FINANCE_GOOGLE=1 and the `AUTH` binding). People and their levels (accountant, staff) are set at auth.tomatrailers.com/panel and asked on every request by `levelOf` in src/fin/auth.js (app, Telegram, email); the owner is OWNER_EMAIL and works even if that service is down. An account is found by its `auth` number or, once, through the Google number site_people already knew: never by address alone, and its address never changes there. Without the `AUTH` binding the old Google sign-in and the list at tomatrailers.com/people come back. Public routes are only signin, setup, login, logout (setup and login refuse in Google mode). Never add another public finance route. Before deleting FINANCE_GOOGLE, turn Access back on, or the password form is open to the internet.
- Deploy: push to GitHub `main` → Workers Builds runs `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.
- Tests: `npm test` runs both Workers (`npx vitest run` = finance/enterprise; `npx vitest run --config site/vitest.config.mjs` = the site). (vitest + @cloudflare/vitest-plugin, helpers in tests/fin/helpers.js). Page HTML: `node --test tests/ui/render.mjs`. Look without a server: `node tests/ui/demo.mjs`, open tests/ui/demo-built.html. All must pass before pushing. Local run: `npx wrangler dev --port 8799` → http://localhost:8799/finance/ (Playwright is available in cloud sessions).

## Design rules that must not be broken
- Money is integer tetri (minor units). Double-entry ledger: src/fin/ledger.js `postEntry`. Never edit posted entries; reverse them (`reverseEntry`).
- Race guards: use the `CASE ... ELSE 'stale'` + `CHECK (col <> 'stale')` pattern inside the same D1 batch; see payroll/bank/sales for examples. Reversal must reset module records (payroll, recurring, bank lines, deposits).
- VAT 18% (setting `vat_from`; owner is not yet a VAT payer). Payroll rules are dated rows in fin_tax_rules (income tax 20%, pension 2%+2%); rates came from secondary sources and MUST be confirmed by the accountant.
- Roles: owner, accountant, staff (staff see only inbox/doc/more/help).
- Chart of accounts is provisional (24 accounts); schema/backup tests expect 24.
- Gemini: model gemini-flash-latest (fallback flash-lite), secret GEMINI_API_KEY. Free key now; paid key later = just replace the secret. 429 does not consume ai_attempts; other errors stop after 5.

## Modules done
Inbox with AI receipt reading, quick income/expense/transfer, purchases with landed cost, sales (advances, profit per unit), rentals (calendar, deposits), payroll, recurring expenses, bank CSV import, production/work orders + stock with reorder alerts (fin_stock_min, keyed by part code or name), party statements, search, P&L / balance sheet / VAT report, CSV exports with Georgian headers (journal, trial balance, sales), printable invoice/rental confirmation (not a tax invoice), backup, help page.

## Unverified / known risks
- Real TBC/Bank of Georgia CSV formats never seen; Gemini, Telegram bot and email routing not tested live; payroll rates + deadlines need accountant confirmation.
- The cloud sandbox cannot reach tomatrailers.com, so live UI was never checked there. Live checks must come from a local session with a logged-in browser.

## Work list
docs/BACKLOG.md is the shared work list (a scheduled night run uses it too). Read it first, update it when you finish.

## Ideas not yet done
Live QA pass on every screen (mobile 390px + desktop), real bank CSV tests, RS.ge export formats (ask accountant), accessibility pass.

## Git
Commit as `Claude <noreply@anthropic.com>` (through GIT_AUTHOR_* / GIT_COMMITTER_* variables); never put the owner's email in commands or scripts.
Branch work on `claude/*` is fine; final deploy = push to `main` (git push origin <branch>:main). If two sessions work at once, `git pull` first.

## Enterprise (workshop planning)
- `src/ent/*`, `public/enterprise/*`, tables `ent_*`, host `ENTERPRISE_HOST`. Design: docs/superpowers/specs/2026-12-16-enterprise-app-design.md.
- Sign-in and permissions: the shared window auth.tomatrailers.com (`src/ent/window.js`, binding `AUTH`, asked on every request); people are let in at auth.tomatrailers.com/panel, not at /people. Without the `AUTH` line in wrangler.jsonc the old Google sign-in and the /people list come back. Never find a person by email there, never store an address with `emailOk` false.
- Never write to `fin_*` from it. Non-GET routes are owner-only unless marked `anyone`. Unknown prices stay empty and marked, never zero or guessed.
- For this app the owner asked for a direct yes before any push to main, remote migration or DNS change.
