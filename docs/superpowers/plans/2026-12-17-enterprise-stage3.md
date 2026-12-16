# Enterprise Stage 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Three scenarios side by side: what the start costs, what is left of the budget, what one unit costs, and what is still unknown.

**Architecture:** `src/ent/plan.js` is pure arithmetic over rows; `src/ent/planning.js` reads and writes them; one answer (`GET /plan`) feeds three screens.

**Tech Stack:** Cloudflare Worker, D1, vanilla JS modules, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-enterprise-app-design.md` (sections 5, 6, 7, 8.3 to 8.5).

## Global Constraints
- As in stages 1 and 2. Unknown is never zero: each sum carries `incomplete` and `unverified` counts.

## Review Focus
- A product with no quantities (cargo trailer): its unit cost is "minimum", never a confident number (Task 1).
- Zero output in a scenario: no division by zero; unit cost is absent (Task 1).
- Waste must not buy a second axle; 10 × 1.1 must not round up to 12 (Task 1).
- Rent counted once in the unit cost, and not in the reserve (Task 1).
- Two edits of the same row: 409 (Task 2).

### Task 1: `plan.js`, `tests/ent/plan.test.js`
`planAll({scenarios, settings, products, bom, items, costs, rates}) -> {[tier]: Scenario}`, `unitLines(product, bom, rates, wasteBp)`.

### Task 2: `migrations/0017_enterprise_plan.sql`, `form.js` (shared checks), `store.js` (shared versioned write), `planning.js`, `tests/ent/planning.test.js`
`GET /plan`; `POST /bom`, `PUT /bom/:id`, `PUT /bom/:id/archive`; the same for `/costs`; `PUT /products/:id`, `PUT /scenarios/:tier`, `PUT /settings`.

### Task 3: `migrations/0018_enterprise_plan_seed.sql`
124 teardrop lines from the owner's Excel, cargo groups without quantities, cost lines without amounts, three scenarios.

### Task 4: `public/enterprise/plan.js`
Screens: სცენარები (home), BOM, ხარჯები. 390 px and desktop.
