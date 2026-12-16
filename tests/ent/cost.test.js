import { it, expect } from 'vitest';
import { landed, summary } from '../../src/ent/cost.js';

const item = (o = {}) => ({ qty: 2, source: 'china', currency: 'USD', price_minor: 10000, freight_gel: 5000, customs_bp: 500, vat_bp: 1800, scenario: 50, ...o });
const R = { USD: 2_500_000 };

it('adds transport, customs on goods + transport, then VAT on all of it', () => {
  // 2 × 100 USD × 2.5 = 500 ₾; + 50 = 550; 5% = 27.50; 18% of 577.50 = 103.95
  expect(landed(item(), R)).toEqual({ goods: 50000, freight: 5000, customs: 2750, vat: 10395, total: 68145, unit: 34073, missing: [], assumed: [] });
});
it('a local price is final: no customs or VAT on top, and none is missing', () => {
  expect(landed(item({ source: 'local', currency: 'GEL', freight_gel: null, customs_bp: null, vat_bp: null }), {})).toMatchObject({ total: 20000, unit: 10000, missing: [] });
});
it('names what is unknown and still counts the known part', () => {
  expect(landed(item({ freight_gel: null, vat_bp: null }), R)).toMatchObject({ total: 52500, missing: ['freight', 'vat'] });
  expect(landed(item({ price_minor: null }), R).missing).toEqual(['price']);
  expect(landed(item(), {})).toMatchObject({ goods: 0, missing: ['rate'] });
});
it('an entered zero is known, not missing', () => {
  expect(landed(item({ freight_gel: 0, customs_bp: 0, vat_bp: 0 }), R)).toMatchObject({ total: 50000, missing: [] });
});
it('scenarios add up, skip the archive and count the doubtful lines', () => {
  const row = (scenario, total, o = {}) => ({ scenario, archived: 0, price_status: 'verified', cost: { total, missing: [] }, ...o });
  const s = summary([row(50, 100), row(75, 20, { price_status: 'unverified' }), row(100, 3, { cost: { total: 3, missing: ['price'] } }), row(50, 999, { archived: 1 })]);
  expect(s[50]).toEqual({ total: 100, lines: 1, incomplete: 0, unverified: 0 });
  expect(s[75]).toEqual({ total: 120, lines: 2, incomplete: 0, unverified: 1 });
  expect(s[100]).toEqual({ total: 123, lines: 3, incomplete: 1, unverified: 1 });
});
