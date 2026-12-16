/* Geometry of the floor plan. Pure: millimetres in, rectangles and problems out. */
export const TUBE = 6000; // a steel tube as it is sold
const STEP = 100, GAP = 100;
export const rect = ([x, y, w, h]) => ({ x, y, w, h });
export const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
export const distance = (a, b) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));
const grow = (r, by) => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/** The trailer in the assembly zone and the straight way it needs to the gate wall. `way` is null if the gate is not in line with the assembly. */
export function exit(building, zones, trailer) {
  if (!trailer?.l_mm || !trailer.w_mm || !zones.assembly || !zones.gate) return null;
  const a = rect(zones.assembly), g = rect(zones.gate), { l_mm: l, w_mm: w } = trailer;
  const lies = a.y < g.y + g.h && g.y < a.y + a.h, stands = a.x < g.x + g.w && g.x < a.x + a.w;
  if (!lies && !stands) return { trailer: { x: a.x + (a.w - l) / 2, y: a.y + (a.h - w) / 2, w: l, h: w }, way: null };
  if (lies) {
    const t = { x: a.x + (a.w - l) / 2, y: g.y + (g.h - w) / 2, w: l, h: w }, right = g.x + g.w / 2 > a.x + a.w / 2;
    return { trailer: t, way: right ? { x: t.x + l, y: t.y, w: building.l_mm - t.x - l, h: w } : { x: 0, y: t.y, w: t.x, h: w } };
  }
  const t = { x: g.x + (g.w - w) / 2, y: a.y + (a.h - l) / 2, w, h: l }, down = g.y + g.h / 2 > a.y + a.h / 2;
  return { trailer: t, way: down ? { x: t.x, y: t.y + l, w, h: building.w_mm - t.y - l } : { x: t.x, y: 0, w, h: t.y } };
}

const shape = (it, [x, y, turned]) => ({ x, y, w: turned ? it.w_mm : it.l_mm, h: turned ? it.l_mm : it.w_mm });
/** The first free place in a zone, along the long side first; null if there is none. */
function freeSpot(it, zone, taken) {
  for (const turned of [0, 1]) {
    const s = shape(it, [0, 0, turned]);
    for (let y = zone.y; y + s.h <= zone.y + zone.h; y += STEP) {
      for (let x = zone.x; x + s.w <= zone.x + zone.w; x += STEP) {
        const r = { x, y, w: s.w, h: s.h };
        if (!taken.some((t) => overlap(r, t))) return [x, y, turned];
      }
    }
  }
  return null;
}

/** Every piece that stands on the floor: where it is (`r`), or why it is not drawn (`size` unknown, no `room`). Pieces the owner has placed stay put. */
export function layout(zones, items, out) {
  const pieces = items.filter((i) => i.floor).flatMap((item) => Array.from({ length: Math.min(50, Math.ceil(item.qty)) }, (_, n) => ({ key: `${item.id}#${n}`, item, n, spot: item.spots[n] || null })));
  for (const p of pieces) p.why = p.item.l_mm && p.item.w_mm ? '' : 'size';
  const sized = pieces.filter((p) => !p.why);
  for (const p of sized) if (p.spot) p.r = shape(p.item, p.spot);
  const taken = [...sized.filter((p) => p.r).map((p) => grow(p.r, GAP)), ...[out?.trailer, out?.way].filter(Boolean)];
  for (const p of sized.filter((x) => !x.r)) {
    const at = zones[p.item.zone] && freeSpot(p.item, rect(zones[p.item.zone]), taken);
    if (!at) { p.why = 'room'; continue; }
    p.auto = at; p.r = shape(p.item, at); taken.push(grow(p.r, GAP));
  }
  return pieces;
}

/** What does not fit, as [kind, who, with whom]. */
export function problems(building, zones, pieces, out) {
  const all = { x: 0, y: 0, w: building.l_mm, h: building.w_mm }, drawn = pieces.filter((p) => p.r);
  const list = pieces.filter((p) => p.why === 'room').map((p) => ['room', p]);
  drawn.forEach((p, i) => {
    if (!inside(p.r, all)) list.push(['outside', p]);
    if (out && (overlap(p.r, out.trailer) || (out.way && overlap(p.r, out.way)))) list.push(['way', p]);
    for (const q of drawn.slice(i + 1)) if (overlap(p.r, q.r)) list.push(['overlap', p, q]);
  });
  if (out && !inside(out.trailer, rect(zones.assembly))) list.push(['trailer']);
  if (out && !out.way) list.push(['line']);
  if (out?.way && building.gate_mm && building.gate_mm < Math.min(out.trailer.w, out.trailer.h)) list.push(['gate']);
  if (zones.metal && Math.max(zones.metal[2], zones.metal[3]) < TUBE) list.push(['tube']);
  return list;
}
