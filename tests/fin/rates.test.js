import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getRate, setManualRate, parseRateMicro } from '../../src/fin/rates.js';
import { call, setupOwner } from './helpers.js';

const fixture = [{ date: '2026-12-01T00:00:00.000Z', currencies: [
  { code: 'USD', quantity: 1, rate: 2.7, rateFormated: '2.7000' },
  { code: 'EUR', quantity: 1, rate: 2.95, rateFormated: '2.9500' },
  { code: 'CNY', quantity: 10, rate: 3.8, rateFormated: '3.8000' },
] }];
const stub = () => { const f = async (url) => { f.calls.push(url); return new Response(JSON.stringify(fixture), { headers: { 'content-type': 'application/json' } }); }; f.calls = []; return f; };

describe('getRate', () => {
  it('fetches NBG, divides by quantity, caches', async () => {
    const f = stub();
    expect(await getRate(env.DB, '2026-12-01', 'USD', f)).toBe(2_700_000);
    expect(await getRate(env.DB, '2026-12-01', 'CNY', f)).toBe(380_000);
    expect(f.calls.length).toBe(1); // one fetch stores all currencies of that date
    expect(f.calls[0]).toContain('date=2026-12-01');
    expect(await getRate(env.DB, '2026-12-01', 'USD', f)).toBe(2_700_000);
    expect(f.calls.length).toBe(1);
  });
  it('GEL is 1 without fetch; failures give null', async () => {
    const f = stub();
    expect(await getRate(env.DB, '2026-12-01', 'GEL', f)).toBe(1_000_000);
    expect(f.calls.length).toBe(0);
    expect(await getRate(env.DB, '2026-12-01', 'USD', async () => { throw new Error('down'); })).toBeNull();
    expect(await getRate(env.DB, '2026-12-01', 'USD', async () => new Response('oops', { status: 500 }))).toBeNull();
    expect(await getRate(env.DB, '2026-12-01', 'XXX', f)).toBeNull();
  });
  it('manual rate overrides NBG', async () => {
    await getRate(env.DB, '2026-12-01', 'USD', stub());
    await setManualRate(env.DB, '2026-12-01', 'USD', 2_710_000);
    expect(await getRate(env.DB, '2026-12-01', 'USD', stub())).toBe(2_710_000);
  });
});

it('parseRateMicro', () => {
  expect(parseRateMicro('2.7')).toBe(2_700_000);
  expect(parseRateMicro('2,6543')).toBe(2_654_300);
  expect(parseRateMicro('0.3801234')).toBe(380_123);
  for (const b of ['', 'x', '-1', '0']) expect(parseRateMicro(b)).toBeNull();
});

it('PUT /rates requires owner/accountant and stores manual rate', async () => {
  const owner = await setupOwner();
  const r = await call('/api/fin/rates', { method: 'PUT', cookie: owner, body: { date: '2026-12-02', currency: 'USD', rate: '2.69' } });
  expect(r.status).toBe(200);
  const row = await env.DB.prepare("SELECT rate_micro, source FROM fin_rates WHERE date='2026-12-02' AND currency='USD'").first();
  expect(row).toEqual({ rate_micro: 2_690_000, source: 'manual' });
  expect((await call('/api/fin/rates', { method: 'PUT', cookie: owner, body: { date: 'bad', currency: 'USD', rate: '2' } })).status).toBe(400);
});
