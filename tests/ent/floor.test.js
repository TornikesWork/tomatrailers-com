import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exit, layout, problems, distance, overlap, inside, rect } from '../../public/enterprise/floor.js';
import { E, fakeGoogle, google, reader, hit } from './helpers.js';

const B = { l_mm: 20000, w_mm: 10000, gate_mm: 3000 };
const Z = { assembly: [3000, 3000, 14000, 4000], gate: [17000, 3000, 3000, 4000], metal: [0, 0, 7000, 3000] };
const T = { l_mm: 4000, w_mm: 2000 };
const item = (o = {}) => ({ id: 'a', name: 'a', qty: 1, floor: 1, zone: 'metal', l_mm: 2000, w_mm: 1000, spots: [], ...o });
const kinds = (b, z, items, t = T) => { const out = exit(b, z, t); return problems(b, z, layout(z, items, out), out).map((p) => p[0]); };

describe('geometry', () => {
  it('the trailer goes straight to the gate wall, whichever side that is', () => {
    expect(exit(B, Z, T)).toEqual({ trailer: { x: 8000, y: 4000, w: 4000, h: 2000 }, way: { x: 12000, y: 4000, w: 8000, h: 2000 } });
    expect(exit(B, { ...Z, gate: [0, 3000, 3000, 4000] }, T).way).toEqual({ x: 0, y: 4000, w: 8000, h: 2000 });
    expect(exit(B, { ...Z, gate: [8000, 7000, 4000, 3000] }, T)).toEqual({ trailer: { x: 9000, y: 3000, w: 2000, h: 4000 }, way: { x: 9000, y: 7000, w: 2000, h: 3000 } });
    expect(exit(B, { ...Z, gate: [17000, 7000, 3000, 3000] }, T).way).toBe(null);
    expect(exit(B, Z, { l_mm: null, w_mm: null })).toBe(null);
  });
  it('places pieces inside their zone, apart from each other and from the way out', () => {
    const out = exit(B, Z, T), ps = layout(Z, [item({ qty: 3 }), item({ id: 'b', zone: 'assembly', qty: 4, w_mm: 800 })], out);
    expect(ps.every((p) => p.r && inside(p.r, rect(Z[p.item.zone])))).toBe(true);
    expect(problems(B, Z, ps, out)).toEqual([]);
  });
  it('an unknown size is said, not guessed; small things are not on the floor', () => {
    expect(layout(Z, [item({ l_mm: null })], null)).toMatchObject([{ why: 'size' }]);
    expect(layout(Z, [item({ floor: 0 })], null)).toEqual([]);
  });
  it('turns a piece that fits only the other way, and says when there is no room', () => {
    expect(layout({ metal: [0, 0, 1000, 3000] }, [item()], null)[0]).toMatchObject({ auto: [0, 0, 1], r: { w: 1000, h: 2000 } });
    expect(kinds(B, Z, [item({ qty: 20 })])).toContain('room');
  });
  it('reports overlap, the blocked way, outside the building, gate, tube', () => {
    expect(kinds(B, Z, [item({ qty: 2, spots: [[0, 0, 0], [1900, 0, 0]] })])).toEqual(['overlap']);
    expect(kinds(B, Z, [item({ qty: 2, spots: [[0, 0, 0], [2000, 0, 0]] })])).toEqual([]); // touching is fine
    expect(kinds(B, Z, [item({ spots: [[15000, 4500, 0]] })])).toEqual(['way']);
    expect(kinds(B, Z, [item({ spots: [[19000, 0, 0]] })])).toEqual(['outside']);
    expect(kinds({ ...B, gate_mm: 1900 }, Z, [])).toEqual(['gate']);
    expect(kinds(B, { ...Z, metal: [0, 0, 5900, 3000] }, [])).toEqual(['tube']);
    expect(kinds(B, Z, [], { l_mm: 15000, w_mm: 2000 })).toContain('trailer');
  });
  it('distance between zones', () => {
    expect(distance(rect([0, 0, 10, 10]), rect([13, 14, 5, 5]))).toBe(5);
    expect(distance(rect([0, 0, 10, 10]), rect([10, 0, 5, 5]))).toBe(0);
    expect(overlap(rect([0, 0, 10, 10]), rect([10, 0, 5, 5]))).toBe(false);
  });
});

describe('api', () => {
  let owner;
  beforeEach(async () => { await fakeGoogle(); owner = (await google('owner')).cookie; });
  afterEach(() => vi.restoreAllMocks());
  const put = (path, body, cookie = owner) => hit('/api/ent' + path, { method: 'PUT', body: JSON.stringify(body), headers: { cookie, origin: E, 'content-type': 'application/json' } });
  const floor = async (cookie = owner) => (await hit('/api/ent/floor', { headers: { cookie } })).json();

  it('the first plan is sound in every scenario: nothing overlaps, the way is free, the gate is unknown', async () => {
    const d = await floor();
    expect(d.floor).toMatchObject({ l_mm: 20000, w_mm: 10000, gate_mm: null });
    const zones = Object.values(d.floor.zones).map(rect);
    zones.forEach((a, i) => zones.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    for (const t of [50, 75, 100]) {
      const items = d.items.filter((i) => i.scenario <= t), out = exit(d.floor, d.floor.zones, d.products[0]);
      expect(problems(d.floor, d.floor.zones, layout(d.floor.zones, items, out), out)).toEqual([]);
    }
  });
  it('saves the building and refuses a zone outside it', async () => {
    const { floor: f } = await floor(), body = { version: f.version, l_mm: '25000', w_mm: '10000', gate_mm: '3000', zones: f.zones };
    expect((await put('/floor', { ...body, l_mm: '15000' })).status).toBe(400);
    expect((await put('/floor', { ...body, zones: {} })).status).toBe(400);
    expect((await put('/floor', body)).status).toBe(200);
    expect((await put('/floor', body)).status).toBe(409);
    expect((await floor()).floor).toMatchObject({ l_mm: 25000, gate_mm: 3000 });
  });
  it('saves where pieces stand; editing the line keeps the places', async () => {
    const of = async () => (await floor()).items.find((i) => i.id === 'bench-asm');
    expect((await put('/items/bench-asm/spots', { version: 1, spots: [null, [100, 200, 1]] })).status).toBe(200);
    expect((await put('/items/bench-asm/spots', { version: 1, spots: [] })).status).toBe(409);
    for (const spots of ['x', [[1, 2]], [[-1, 0, 0]], [[0.5, 0, 0]], [[0, 0, 2]]]) expect((await put('/items/bench-asm/spots', { version: 2, spots })).status).toBe(400);
    const r = await of();
    expect(r.spots).toEqual([null, [100, 200, 1]]);
    expect((await put('/items/bench-asm', { ...r, price: '', floor: 'on', l_mm: '1800' })).status).toBe(200);
    expect(await of()).toMatchObject({ l_mm: 1800, floor: 1, spots: [null, [100, 200, 1]] });
  });
  it('a reader sees the plan but cannot change it', async () => {
    const c = await reader();
    expect((await floor(c)).items.length).toBeGreaterThan(0);
    expect((await put('/floor', {}, c)).status).toBe(403);
    expect((await put('/items/desk/spots', {}, c)).status).toBe(403);
  });
});
