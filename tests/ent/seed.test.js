import { it, expect } from 'vitest';
import { env } from 'cloudflare:workers';
import { CATEGORIES, ZONES } from '../../src/ent/items.js';

it('the first list is a proposal, and no price is there without a link and a date', async () => {
  const { results } = await env.DB.prepare('SELECT * FROM ent_items').all();
  expect(results.length).toBe(71);
  for (const r of results) {
    expect(CATEGORIES, r.id).toContain(r.category);
    expect(ZONES, r.id).toContain(r.zone);
    expect(r, r.id).toMatchObject({ proposed: 1, price_status: 'unverified', status: 'planned', customs_bp: null, vat_bp: null, freight_gel: null });
    if (r.price_minor !== null) {
      expect(r.price_source, r.id).toMatch(/^https:\/\//);
      expect(r.price_date, r.id).toBe('2026-12-16');
      expect(r.price_minor, r.id).toBeGreaterThan(0);
    }
  }
});

it('a seeded line can be saved from the form without losing its link', async () => {
  const { results } = await env.DB.prepare('SELECT price_source FROM ent_items').all();
  expect(Math.max(...results.map((r) => r.price_source.length))).toBeLessThanOrEqual(2000);
});
