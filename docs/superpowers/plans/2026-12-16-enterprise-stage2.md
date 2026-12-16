# Enterprise Stage 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The owner keeps the shopping list with landed cost, sources and statuses, and sees what is still unknown.

**Architecture:** A pure calculation module, two route modules on the stage 1 router, one screen. Seed data is its own migration.

**Tech Stack:** Cloudflare Worker, D1, vanilla JS modules, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-enterprise-app-design.md` (sections 5, 6, 7, 8.2, 8.5).

## Global Constraints
- As in stage 1. Money is integer tetri; rates are GEL ×1e6 per unit; percents are basis points.
- Empty is unknown, never zero. A sum with an unknown line is shown as "მინიმუმ".
- A seeded price has a link and a date and is `unverified`.

## Review Focus
- Empty transport or duty on an import: the line is "არასრული", the known part still counts (Task 1).
- Two people save the same item: the second gets 409 and nothing is logged for it (Task 2).
- The bank's service is down or sends junk: old rates stay (Task 2).
- "Verified" with no price: refused (Task 2).
- "1,5", "1 200,50", a negative number and text as numbers (Task 2).

### Task 1: Calculation
Create `src/ent/cost.js`, `tests/ent/cost.test.js`.
`landed(item, rates) -> {goods, freight, customs, vat, total, unit, missing: string[]}`; `summary(rows) -> {50,75,100: {total, lines, incomplete, unverified}}`, cumulative.

### Task 2: Data and API
Create `migrations/0015_enterprise_items.sql`, `src/ent/{rates,items}.js`, `tests/ent/{rates,items}.test.js`; modify `src/ent/router.js`.
`GET /items`, `POST /items`, `PUT /items/:id` (full item + `version`), `PUT /items/:id/archive` (`{version, archived}`), `GET /rates`, `PUT /rates/:currency`, `POST /rates/refresh`.

### Task 3: Seed
Create `migrations/0016_enterprise_seed.sql`; test that every seeded price has a link, a date and `unverified`.

### Task 4: Screen
Modify `public/enterprise/*`: list with filters (zone, source, status, scenario), cost breakdown, form, rates, archive. 390 px and desktop.
