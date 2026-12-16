export const CURRENCIES = ['GEL', 'USD', 'EUR', 'CNY'];

const validThousands = (s, sep) => {
  const g = s.split(sep);
  return /^\d{1,3}$/.test(g[0]) && g.slice(1).every((x) => /^\d{3}$/.test(x));
};

// Returns minor units (2 decimals) or null. Anything over 10 billion is treated as a typo.
const MAX_MINOR = 1e12;
export function parseAmount(input) {
  const v = parseRaw(input);
  return v == null || v > MAX_MINOR ? null : v;
}
function parseRaw(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    return Math.round(input * 100);
  }
  if (typeof input !== 'string') return null;
  const s = input.replace(/[\s ]/g, '');
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  let intPart, dec = '';
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decSep = lastDot > lastComma ? '.' : ',';
    const thSep = decSep === '.' ? ',' : '.';
    const i = s.lastIndexOf(decSep);
    intPart = s.slice(0, i); dec = s.slice(i + 1);
    if (intPart.includes(decSep) || !validThousands(intPart, thSep)) return null;
    intPart = intPart.split(thSep).join('');
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = s.split(sep);
    if (parts.length === 2 && /^\d{1,2}$/.test(parts[1]) && /^\d+$/.test(parts[0])) {
      intPart = parts[0]; dec = parts[1];
    } else if (sep === ',' && validThousands(s, ',')) {
      intPart = parts.join('');
    } else return null;
  } else intPart = s;
  if (!/^\d+$/.test(intPart) || !/^\d{0,2}$/.test(dec)) return null;
  return Number(intPart) * 100 + Number((dec + '00').slice(0, 2));
}

// amountMinor × rateMicro / 1e6, rounded half away from zero, using BigInt.
export function toGelMinor(amountMinor, rateMicro) {
  const p = BigInt(amountMinor) * BigInt(rateMicro);
  const q = p / 1000000n, r = p % 1000000n;
  const abs = r < 0n ? -r : r;
  return Number(abs * 2n >= 1000000n ? q + (p < 0n ? -1n : 1n) : q);
}

export function formatMinor(minor) {
  const neg = minor < 0, a = Math.abs(minor);
  return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
}
