# Toma Finance — Phase 1 (Foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working `/finance` section on tomatrailers.com: individual logins with roles, a document inbox (upload → R2), Gemini extraction with human confirmation, a double-entry ledger with multi-currency (GEL base, NBG rates), audit log, period lock and daily backup.

**Architecture:** Same Cloudflare Worker (`src/worker.js`) delegates `/api/fin/*` to a new `src/fin/` module set; data in the existing D1 `DB` (new tables via D1 migrations), files in a new R2 bucket `DOCS`. Frontend is a separate no-build vanilla-JS SPA at `public/finance/` with hash routing (`#/inbox`), Georgian UI. Cron triggers retry AI extraction and write backups.

**Tech Stack:** Cloudflare Workers, D1, R2, Cron Triggers, WebCrypto (PBKDF2, SHA-256), Google Gemini REST API, vitest 4 + `@cloudflare/vitest-pool-workers` 0.23.

**Spec:** `docs/superpowers/specs/2026-12-16-finance-app-design.md` (Phase 1 = §7 item 1, plus §6.6 backup).

## Global Constraints

- Existing site routes (`/api/models`, `/api/contact`, `/api/admin/*`, `/img/*`) and `ADMIN_PASSWORD` admin must keep working unchanged.
- All money stored as integers in minor units (tetri/cents). No floats in storage or in GEL conversion (use BigInt).
- Base currency GEL; supported: `GEL, USD, EUR, CNY`. Rates stored as integer `rate_micro` (GEL per 1 unit × 1,000,000), source NBG or manual.
- Roles: `owner`, `accountant`, `staff`. Role checked on the server on every request.
- AI never posts entries; only a human confirm creates a ledger entry.
- Posted entries are never deleted or edited; correction = reversal entry. Entries dated on/before `locked_until` cannot be posted or reversed.
- Every mutation writes an audit row (user, action, entity, id, before, after, time).
- AI runs on a document only if the uploader has `ai_consent_at` set and the document is not flagged `no_ai`.
- No tax rates are hard-coded in Phase 1.
- UI text in Georgian. No build step for frontend.
- Secrets: `FIN_SETUP_TOKEN`, `GEMINI_API_KEY`. Var: `GEMINI_MODEL` (implementer picks the current cheapest Gemini model that accepts images+PDF and JSON schema output; verify on ai.google.dev).
- Max upload 20 MB; accepted MIME: `image/jpeg, image/png, image/webp, image/heic, image/heif, application/pdf`.

## Review Focus

1. Same invoice arriving twice (identical bytes) → second upload returns 409 with the existing document id, no new R2 object. *(Task 6 test)*
2. Gemini 429 / network error / non-JSON / invalid date or currency → document status `failed` with `ai_error`, `ai_attempts` incremented, retried by cron up to 5 attempts; manual confirm still works. *(Task 7 tests; manual confirm in Task 8)*
3. Georgian-style amounts typed by hand (`1 234,50`, `1,234.50`, `1234.5`) parse to the same minor units; garbage rejected. *(Task 2 test)*
4. Staff opening another user's document by id → 404; staff calling ledger endpoints → 403. *(Tasks 3, 5 and 6 tests)*
5. iPhone HEIC upload accepted and stored; UI shows a download link when the browser can't preview it. *(Task 6 test, Task 10 manual check)*

---

## File Structure

| File | Responsibility |
|---|---|
| `migrations/0001_finance.sql` | All Phase 1 tables + seed chart of accounts |
| `src/fin/http.js` | `json`, `bad`, `readJson` helpers for finance routes |
| `src/fin/money.js` | amount parsing, minor units, GEL conversion |
| `src/fin/auth.js` | password hashing, sessions, login rate limit, `requireUser`, `requireRole` |
| `src/fin/audit.js` | `audit()` writer |
| `src/fin/users.js` | setup + user management routes |
| `src/fin/ledger.js` | accounts, post/reverse entries, balances, lock |
| `src/fin/rates.js` | NBG fetch + cache + manual rates |
| `src/fin/documents.js` | upload, dedupe, list, serve file |
| `src/fin/ai.js` | Gemini extraction + retry |
| `src/fin/confirm.js` | document → entry |
| `src/fin/backup.js` | daily JSON dump to R2 |
| `src/fin/router.js` | `handleFinance(req, env, ctx)` dispatch |
| `src/fin/scheduled.js` | `handleScheduled(event, env, ctx)` |
| `src/worker.js` | modify: delegate `/api/fin/*`, add `scheduled` export |
| `wrangler.jsonc` | modify: R2 `DOCS`, crons, `migrations_dir`, `GEMINI_MODEL` |
| `vitest.config.js`, `tests/fin/*.test.js` | tests |
| `public/finance/index.html`, `app.js`, `style.css`, `manifest.webmanifest` | frontend |

---

### Task 1: Test harness, migration and wiring

**Files:**
- Create: `vitest.config.js`, `migrations/0001_finance.sql`, `src/fin/http.js`, `src/fin/router.js`, `src/fin/scheduled.js`, `tests/fin/schema.test.js`
- Modify: `package.json`, `wrangler.jsonc`, `src/worker.js`

**Interfaces:**
- Produces: `handleFinance(req: Request, env, ctx): Promise<Response>`; `handleScheduled(event, env, ctx): Promise<void>`; `json(data, status=200, headers={})`, `bad(msg, status=400)`, `readJson(req): Promise<object|null>` from `src/fin/http.js`.
- Schema (exact columns; later tasks rely on them):
  - `fin_users(id TEXT PK, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','accountant','staff')), pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, ai_consent_at INTEGER, created INTEGER NOT NULL)`
  - `fin_sessions(token_hash TEXT PK, user_id TEXT NOT NULL, expires INTEGER NOT NULL)`
  - `fin_login_attempts(ip TEXT NOT NULL, at INTEGER NOT NULL)`
  - `fin_audit(id INTEGER PK AUTOINCREMENT, user_id TEXT, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, before TEXT, after TEXT, at INTEGER NOT NULL)`
  - `fin_accounts(id TEXT PK, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('asset','liability','equity','income','expense')), active INTEGER NOT NULL DEFAULT 1)`
  - `fin_rates(date TEXT NOT NULL, currency TEXT NOT NULL, rate_micro INTEGER NOT NULL, source TEXT NOT NULL CHECK(source IN ('nbg','manual')), PRIMARY KEY(date,currency))`
  - `fin_entries(id TEXT PK, date TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '', document_id TEXT, status TEXT NOT NULL CHECK(status IN ('posted','reversed')), reverses_id TEXT, created_by TEXT NOT NULL, created INTEGER NOT NULL)`
  - `fin_lines(id INTEGER PK AUTOINCREMENT, entry_id TEXT NOT NULL, account_id TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, rate_micro INTEGER NOT NULL, debit_gel INTEGER NOT NULL DEFAULT 0, credit_gel INTEGER NOT NULL DEFAULT 0)` — `amount_minor` is the absolute original-currency amount.
  - `fin_documents(id TEXT PK, r2_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT UNIQUE NOT NULL, source TEXT NOT NULL DEFAULT 'upload', uploaded_by TEXT NOT NULL, no_ai INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL CHECK(status IN ('new','extracted','failed','confirmed','rejected','skipped')), extracted TEXT, ai_error TEXT, ai_attempts INTEGER NOT NULL DEFAULT 0, entry_id TEXT, created INTEGER NOT NULL)`
  - `fin_settings(key TEXT PK, value TEXT NOT NULL)`; seed `('locked_until','0000-00-00')`.
  - Indexes on `fin_lines(entry_id)`, `fin_lines(account_id)`, `fin_documents(uploaded_by, created)`, `fin_documents(status)`, `fin_entries(date)`.
  - Seed accounts (codes editable later; spec §6.4 says official Georgian chart must be verified — add SQL comment `-- TODO verify against official Georgian chart of accounts`): `1110 სალარო (GEL)` asset, `1210 საბანკო ანგარიში GEL` asset, `1220 საბანკო ანგარიში USD` asset, `1230 ბარათი` asset, `1610 საქონელი/ნაწილები` asset, `3110 მომწოდებლები` liability, `1410 კლიენტები` asset, `5110 საწესდებო კაპიტალი` equity, `6110 შემოსავალი გაყიდვიდან` income, `6120 შემოსავალი ქირიდან` income, `7110 მასალები` expense, `7210 ტრანსპორტი/ფორვარდერი` expense, `7310 ქირა` expense, `7410 ხელფასი` expense, `7510 მარკეტინგი` expense, `7910 სხვა ხარჯი` expense.

- [ ] **Step 1:** `npm i -D vitest@^4.1 @cloudflare/vitest-pool-workers@0.23` and add `"test": "vitest run"` to `package.json`.
- [ ] **Step 2:** In `wrangler.jsonc` add `"migrations_dir": "migrations"` to the D1 entry, `"r2_buckets": [{ "binding": "DOCS", "bucket_name": "tomatrailers-fin-docs" }]`, `"triggers": { "crons": ["*/15 * * * *", "0 2 * * *"] }`, and `"GEMINI_MODEL"` in `vars`.
- [ ] **Step 3:** Write `vitest.config.js` per the `@cloudflare/vitest-pool-workers` 0.23 README: use `wrangler.jsonc`, apply D1 migrations before tests (`readD1Migrations` + a setup file calling `applyD1Migrations`), bindings `FIN_SETUP_TOKEN: 'setup-test'`, `GEMINI_API_KEY: 'test'`.
- [ ] **Step 4: Write failing test** `tests/fin/schema.test.js`:

```js
it('creates finance tables and seeds accounts', async () => {
  const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fin_%'").all();
  expect(t.results.map(r => r.name).sort()).toEqual(['fin_accounts','fin_audit','fin_documents','fin_entries','fin_lines','fin_login_attempts','fin_rates','fin_sessions','fin_settings','fin_users']);
  const a = await env.DB.prepare('SELECT COUNT(*) n FROM fin_accounts').first();
  expect(a.n).toBe(16);
});
it('unknown finance route is 404 JSON and site routes still work', async () => {
  const r = await SELF.fetch('https://x/api/fin/nope');
  expect(r.status).toBe(404);
  expect((await SELF.fetch('https://x/api/models')).status).toBe(200);
});
```

- [ ] **Step 5:** Run `npm test` → FAIL (no tables / route).
- [ ] **Step 6:** Write the migration; in `src/worker.js` add `if (p.startsWith('/api/fin/')) return handleFinance(req, env, ctx);` immediately after the same-origin check (keeps CSRF origin check for finance too), change `fetch(req, env)` to `fetch(req, env, ctx)`, add `async scheduled(event, env, ctx) { await handleScheduled(event, env, ctx); }`. `handleFinance` initially returns `bad('Not found', 404)`; `handleScheduled` is a no-op.
- [ ] **Step 7:** Run `npm test` → PASS.
- [ ] **Step 8:** Commit `git commit -m "finance: test harness, schema migration, routing"`.

---

### Task 2: Money

**Files:** Create `src/fin/money.js`, `tests/fin/money.test.js`

**Interfaces:**
- Produces: `CURRENCIES = ['GEL','USD','EUR','CNY']`; `parseAmount(input: string|number): number|null` → minor units (2 decimals), null if invalid or negative; `toGelMinor(amountMinor: number, rateMicro: number): number` → BigInt math, round half away from zero; `formatMinor(minor: number): string` → `"1234.50"`.

- [ ] **Step 1: Failing tests:**

```js
expect(parseAmount('1 234,50')).toBe(123450);
expect(parseAmount('1,234.50')).toBe(123450);
expect(parseAmount('1234.5')).toBe(123450);
expect(parseAmount('1234')).toBe(123400);
expect(parseAmount(12.34)).toBe(1234);
expect(parseAmount('12,345')).toBe(1234500); // comma + 3 digits = thousands separator
expect(parseAmount('12,34')).toBe(1234);
for (const bad of ['', 'abc', '-5', '1.2.3', '1,2,3.4.5', '12.345']) expect(parseAmount(bad)).toBeNull();
expect(toGelMinor(10000, 2_700_000)).toBe(27000);     // 100.00 USD @2.7 = 270.00 GEL
expect(toGelMinor(1, 2_650_000)).toBe(3);             // 0.0265 → 0.03
expect(toGelMinor(100000000000, 3_123_456)).toBe(312345600000);
expect(formatMinor(123450)).toBe('1234.50');
```

- [ ] **Step 2:** Run `npx vitest run tests/fin/money.test.js` → FAIL.
- [ ] **Step 3:** Implement. Parsing rule: strip spaces; if both `,` and `.` present, the last one is the decimal separator and the other is thousands; if only `,`: decimal if followed by 1–2 digits at end, thousands if groups of exactly 3; more than 2 decimal digits → null.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: money parsing and GEL conversion"`.

---

### Task 3: Auth, sessions, roles, setup

**Files:** Create `src/fin/auth.js`, `src/fin/audit.js`, `src/fin/users.js`, `tests/fin/auth.test.js`; Modify `src/fin/router.js`

**Interfaces:**
- Produces:
  - `hashPassword(pw: string, saltB64?: string): Promise<{hash, salt}>` — PBKDF2-SHA256, 100,000 iterations (Workers maximum), 16-byte salt, base64url.
  - `verifyPassword(pw, hash, salt): Promise<boolean>` constant-time compare.
  - `createSession(db, userId): Promise<string>` — random 32-byte token returned; stores SHA-256 of token; 12 h expiry.
  - `requireUser(req, env): Promise<User|null>` — reads cookie `toma_fin`, joins active user. `User = {id,email,name,role,ai_consent_at}`.
  - `requireRole(user, ...roles): boolean`.
  - `audit(db, userId, action, entity, entityId, before, after): D1PreparedStatement` (returned, so callers can batch it with the change).
  - Routes:
    - `POST /api/fin/setup {token, email, name, password}` — only if `fin_users` is empty and `token === env.FIN_SETUP_TOKEN`; creates `owner` with `ai_consent_at = now`; otherwise 403.
    - `POST /api/fin/login {email, password}` — 10 failures per IP per 15 min → 429; on success `Set-Cookie: toma_fin=<token>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`.
    - `POST /api/fin/logout` — deletes session, clears cookie.
    - `GET /api/fin/me` → `{user}` or 401.
    - `GET/POST /api/fin/users`, `PUT /api/fin/users/:id` (owner only): fields `email, name, role, password?, active, ai_consent (bool)`. Owner cannot demote or deactivate the last active owner (400).
  - Password min length 10.
  - Cookie path is `/` because files are served from `/api/fin/documents/:id/file` and the SPA is at `/finance`.

- [ ] **Step 1: Failing tests** (helper `login(email,pw)` returns cookie header):
  - setup with wrong token → 403; correct → 200; second setup → 403.
  - login wrong password → 401; 11th failed attempt from same `cf-connecting-ip` → 429.
  - `/me` with cookie → role `owner`; without → 401; after logout → 401.
  - owner creates `staff` user; staff `GET /api/fin/users` → 403.
  - owner `PUT` self to `accountant` while sole owner → 400.
  - every create/update writes a `fin_audit` row with `action` in `('user.create','user.update')` and `after` JSON without `pw_hash`/`pw_salt`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the functions and routes with the signatures above.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: users, sessions, roles, audit"`.

---

### Task 4: Rates

**Files:** Create `src/fin/rates.js`, `tests/fin/rates.test.js`

**Interfaces:**
- Produces: `getRate(db, date: 'YYYY-MM-DD', currency, fetchFn = fetch): Promise<number|null>` → `rate_micro`; GEL → `1_000_000` always; checks `fin_rates` cache first, else NBG, stores with source `nbg`; returns null if unavailable. `setManualRate(db, date, currency, rateMicro)` upserts with source `manual` (manual overrides nbg). Route `PUT /api/fin/rates {date, currency, rate}` (owner/accountant), `rate` parsed as a decimal string to micro.
- NBG endpoint: verify the current official JSON endpoint on nbg.gov.ge before coding (believed to be `https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?date=YYYY-MM-DD`, which returns `rate` per `quantity` units — divide by quantity, e.g. CNY may be quoted per 10). Put the URL in one constant with a comment linking the source.

- [ ] **Step 1: Failing tests** with a stub `fetchFn` returning a fixture in the verified NBG shape: USD rate 2.7 qty 1 → `2_700_000`; CNY rate 3.8 qty 10 → `380_000`; second call doesn't call `fetchFn` (cache); `fetchFn` throwing → null; manual rate set then `getRate` → manual value; GEL → `1_000_000` without fetch.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: NBG and manual exchange rates"`.

---

### Task 5: Ledger

**Files:** Create `src/fin/ledger.js`, `tests/fin/ledger.test.js`; Modify `src/fin/router.js`

**Interfaces:**
- Consumes: `parseAmount`, `toGelMinor`, `CURRENCIES` (Task 2); `getRate` (Task 4); `audit`, `requireUser`, `requireRole` (Task 3).
- Produces:
  - `postEntry(env, user, {date, memo, document_id?, lines:[{account_id, side:'debit'|'credit', amount, currency, rate?}]}, fetchFn?): Promise<{id}>` — throws `LedgerError(message, status)`.
    Rules: ≥2 lines; every amount > 0; account exists and active; currency in `CURRENCIES`; rate = explicit `rate` (decimal string) or `getRate`, else `LedgerError('კურსი ვერ მოიძებნა: USD 2026-12-16', 422)`; GEL totals of debits must equal credits exactly — if the only mismatch is ≤ 1 tetri per non-GEL line due to rounding, add the difference to the largest non-GEL line; otherwise 422 `'დებეტი და კრედიტი არ ემთხვევა'`; `date > locked_until`, else 423. Entry + lines + audit in one `db.batch`.
  - `reverseEntry(env, user, entryId, memo): Promise<{id}>` — creates mirror entry with swapped sides, same rates, `reverses_id`; marks original `reversed`; 409 if already reversed; 423 if either date is locked (reversal dated today).
  - `getBalances(db, {to?: date}): Promise<[{account_id, code, name, type, debit_gel, credit_gel, balance_gel}]>`.
  - Routes (owner/accountant only, staff → 403): `GET /api/fin/accounts`, `POST /api/fin/accounts` + `PUT /api/fin/accounts/:id` (`code,name,type,active`), `GET /api/fin/entries?from&to&account_id&limit=100&offset` (with lines), `POST /api/fin/entries`, `POST /api/fin/entries/:id/reverse {memo}`, `GET /api/fin/balances?to`, `PUT /api/fin/settings/locked_until {date}` (owner only).

- [ ] **Step 1: Failing tests:**
  - GEL expense 150.00: debit 7310 / credit 1110 → balances `7310 = 15000`, `1110 = -15000`.
  - USD 100 @2.7 (explicit rate) debit 7110 / credit 1220 → `debit_gel 27000` on both sides.
  - Unbalanced (100 vs 90 GEL) → 422; single line → 422; amount `'0'` → 422; inactive account → 422.
  - USD without rate and stub fetch failing → 422 with message containing `კურსი`.
  - reverse → original `reversed`, balances back to 0; reverse again → 409.
  - `locked_until = '2026-11-30'`: post dated `2026-11-15` → 423; reverse an entry dated in locked period → 423.
  - staff `GET /api/fin/entries` → 403.
  - post writes `fin_audit` action `entry.post`; reverse writes `entry.reverse`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: double-entry ledger, reversals, period lock, balances"`.

---

### Task 6: Documents inbox

**Files:** Create `src/fin/documents.js`, `tests/fin/documents.test.js`; Modify `src/fin/router.js`

**Interfaces:**
- Consumes: Task 3 auth/audit.
- Produces:
  - `POST /api/fin/documents` — raw body; headers `content-type` (must be in accepted MIME list, else 415), `x-filename` (URI-encoded, ≤200 chars), `x-no-ai: 1` optional. >20 MB → 413. SHA-256 of bytes; if exists → 409 `{error, id}`. R2 key `docs/YYYY/MM/<uuid>`; insert with status `new`, or `skipped` when `no_ai` or uploader has no `ai_consent_at`. Calls `ctx.waitUntil(extractDocument(env, id))` when status `new` (Task 7 provides it; until then a no-op import). Returns `{document}`. All roles.
  - `GET /api/fin/documents?status&limit=50&offset` — staff see only `uploaded_by = self`; others all. Fields exclude `r2_key`.
  - `GET /api/fin/documents/:id` — staff on another's doc → 404.
  - `GET /api/fin/documents/:id/file` — same access rule; streams R2 with stored mime, `content-disposition: inline; filename*=UTF-8''...`, `cache-control: private, no-store`.
  - `POST /api/fin/documents/:id/reject {reason}` — owner/accountant; status `rejected`, audit `document.reject`.
  - Audit `document.upload` on upload.

- [ ] **Step 1: Failing tests:** upload JPEG bytes → 200 status `new`, object exists in `env.DOCS`; same bytes again → 409 with same id and R2 object count unchanged; `image/heic` accepted; `text/plain` → 415; 21 MB → 413; `x-no-ai: 1` → `skipped`; staff A uploads, staff B `GET /documents/:id` and `/file` → 404, B's list empty; owner sees it; file endpoint returns identical bytes.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: document inbox with R2 storage and dedupe"`.

---

### Task 7: Gemini extraction and retry

**Files:** Create `src/fin/ai.js`, `tests/fin/ai.test.js`; Modify `src/fin/scheduled.js`, `src/fin/documents.js`

**Interfaces:**
- Consumes: documents table, R2, `fin_accounts`.
- Produces:
  - `extractDocument(env, docId, fetchFn = fetch): Promise<void>` — only for status `new` or `failed` with `ai_attempts < 5`. Loads bytes from R2, base64, calls `POST https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent` with header `x-goog-api-key`, `inline_data {mime_type, data}`, `generationConfig.responseMimeType = 'application/json'` and a `responseSchema` for `Extraction`. Prompt (Georgian/English) includes the active expense/asset account list `code — name` and asks for the best `suggested_account_code`.
  - `Extraction = {vendor_name: string|null, vendor_tax_id: string|null, doc_number: string|null, doc_date: 'YYYY-MM-DD'|null, currency: 'GEL'|'USD'|'EUR'|'CNY'|null, total: string|null, vat: string|null, items: [{description, quantity, unit_price, amount}], suggested_account_code: string|null, confidence: number}`.
  - `validateExtraction(obj): Extraction` — coerces: invalid date → null; currency not in list → null; `total`/`vat` must pass `parseAmount` else null; unknown account code → null; confidence clamped to 0..1.
  - On success: status `extracted`, `extracted` = JSON, `ai_attempts+1`, `ai_error` null. On any failure (HTTP ≥400 incl. 429, network, unparsable JSON): status `failed`, `ai_error` = short message (`'429 limit'`, etc.), `ai_attempts+1`.
  - `retryPending(env, fetchFn?)` — up to 10 docs with status in (`new`,`failed`) and `ai_attempts < 5`, oldest first, sequential.
  - `POST /api/fin/documents/:id/extract` (owner/accountant) — manual re-run, resets nothing but calls `extractDocument` even at attempts ≥5.
  - `handleScheduled`: cron `*/15 * * * *` → `retryPending`.

- [ ] **Step 1: Failing tests** (stub `fetchFn`):
  - valid Gemini response (`candidates[0].content.parts[0].text` = JSON) → `extracted`, `extracted.total === '150.00'`, `suggested_account_code === '7310'`.
  - response with `doc_date: '15/12/2026'`, `currency: 'RUB'`, account `'9999'` → those fields null, status `extracted`.
  - 429 → `failed`, `ai_error` contains `429`, attempts 1; after 5 failures `retryPending` skips it.
  - non-JSON text → `failed`.
  - request sent includes `x-goog-api-key` and `inline_data.mime_type` equal to doc mime.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: Gemini extraction with validation and retry"`.

---

### Task 8: Confirm document → ledger entry

**Files:** Create `src/fin/confirm.js`, `tests/fin/confirm.test.js`; Modify `src/fin/router.js`

**Interfaces:**
- Consumes: `postEntry` (Task 5), documents (Task 6).
- Produces: `POST /api/fin/documents/:id/confirm {date, memo, lines}` (owner/accountant; same `lines` shape as `postEntry`) — allowed for status `new|extracted|failed|skipped`; else 409. Posts entry with `document_id`, sets doc `confirmed` + `entry_id`, audit `document.confirm`. If `postEntry` throws, document unchanged.

- [ ] **Step 1: Failing tests:** extracted doc confirmed with balanced lines → doc `confirmed`, entry has `document_id`; confirming again → 409; unbalanced lines → 422 and doc still `extracted`; `skipped` doc (no AI) can be confirmed manually; staff → 403.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: confirm document into ledger entry"`.

---

### Task 9: Daily backup

**Files:** Create `src/fin/backup.js`, `tests/fin/backup.test.js`; Modify `src/fin/scheduled.js`

**Interfaces:**
- Produces: `backupToR2(env, now = new Date()): Promise<string>` → writes `backups/YYYY-MM-DD.json` to `DOCS` with `{version:1, created, tables:{fin_users (without pw_hash, pw_salt), fin_accounts, fin_rates, fin_entries, fin_lines, fin_documents, fin_audit, fin_settings}}`, returns key. Cron `0 2 * * *` → `backupToR2`. `GET /api/fin/backups/latest` (owner) → `{key, created}`.

- [ ] **Step 1: Failing tests:** after posting one entry, `backupToR2` writes a key; parsed JSON has 1 entry, ≥2 lines, users without `pw_hash`; dispatch `handleScheduled({cron:'0 2 * * *'})` writes a backup and `{cron:'*/15 * * * *'}` does not.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `"finance: daily backup to R2"`.

---

### Task 10: Frontend (`/finance`)

**Files:** Create `public/finance/index.html`, `public/finance/app.js`, `public/finance/style.css`, `public/finance/manifest.webmanifest`

**Interfaces:**
- Consumes: all `/api/fin/*` routes above.
- Screens (hash routes, Georgian):
  - `#/setup` (shown when `/me` 401 and setup allowed — try login first; setup link on login page), `#/login`.
  - `#/inbox` — upload zone (drag & drop + file input `accept="image/*,application/pdf" multiple`, checkbox „AI-ს გარეშე“), per-file progress, 409 shows „ეს დოკუმენტი უკვე ატვირთულია“ with link; list with status badges (ახალი / ამოკითხული / შეცდომა / დადასტურებული / უარყოფილი / AI-ს გარეშე).
  - `#/doc/:id` — left: preview (`<img>` for jpeg/png/webp, `<iframe>` for pdf, download link for heic/heif); right (owner/accountant): extracted fields + confirm form pre-filled: line 1 debit = suggested account, amount = total, currency; line 2 credit = account chosen from asset/liability list; add/remove lines; live debit/credit check; rate field shown for non-GEL (blank = NBG). Buttons: დადასტურება, უარყოფა, ხელახლა ამოკითხვა.
  - `#/entries` — list with filters, reverse button with memo prompt.
  - `#/accounts` — balances table; owner/accountant can add/edit accounts; owner sets „დახურული პერიოდი“.
  - `#/users` — owner only: create/edit users, role, active, AI consent checkbox.
- Nav hides items by role. Staff see only `#/inbox`. Mobile-first layout (single column < 700px). Manifest `start_url: "/finance/"`, `display: "standalone"`; link from `index.html`.
- Link to `/finance` from the existing admin panel is optional; do not change public site navigation.

- [ ] **Step 1:** Build screens.
- [ ] **Step 2: Manual verification** with `npx wrangler dev` (`.dev.vars`: `ADMIN_PASSWORD`, `FIN_SETUP_TOKEN`, `GEMINI_API_KEY`), Playwright at 390×844 and 1280×800: setup owner → login → upload a JPEG receipt and a PDF → confirm one manually (with AI key absent it ends `failed`) → entry appears → balances show it → reverse → balances 0 → create staff user → staff sees only inbox and only own docs. Upload a `.heic` → download link shown. Screenshot each screen; check no console errors.
- [ ] **Step 3:** Run `npm test` → all PASS (no regressions).
- [ ] **Step 4:** Commit `"finance: web UI"`.

---

### Task 11: Docs and deploy notes

**Files:** Modify `README.md`

- [ ] **Step 1:** Add „Finance (/finance)“ section: bindings (`DOCS` R2 bucket `tomatrailers-fin-docs` — create with `npx wrangler r2 bucket create tomatrailers-fin-docs`; R2 may require billing on the Cloudflare account), secrets (`wrangler secret put FIN_SETUP_TOKEN`, `GEMINI_API_KEY`), `npx wrangler d1 migrations apply tomatrailers-com-db --remote`, first-owner setup at `/finance/#/setup`, crons, backup location and restore steps (download JSON from R2, re-insert), note that Gemini free tier data may be used by Google and that a Google AI subscription does not raise API limits.
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Commit `"finance: README setup and deploy notes"`.
