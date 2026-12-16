// Checks of what the forms send. A wrong value is a 400 that names the field.
import { readJson } from '../fin/http.js';
import { parseAmount } from '../fin/money.js';
import { isDate } from '../fin/rates.js';
import { FOREIGN } from './rates.js';

export const TIERS = [50, 75, 100];
export const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
export const body = async (req) => (await readJson(req)) || fail('მოთხოვნა არასწორია');
export const blank = (v) => v === undefined || v === null || String(v).trim() === '';
export const text = (v, n) => String(v ?? '').trim().slice(0, n);
export const oneOf = (v, list, what) => (list.includes(v) ? v : fail(`${what}: აირჩიეთ სიიდან`));
export const money = (v, what) => (blank(v) ? null : parseAmount(typeof v === 'number' ? v : String(v)) ?? fail(`${what}: თანხა არასწორია`));
export function number(v, what, max, places) {
  if (blank(v)) return null;
  const s = String(v).replace(/\s/g, '').replace(',', '.');
  const n = Number(s);
  if (!/^\d+(\.\d+)?$/.test(s) || n > max) fail(`${what}: რიცხვი არასწორია`);
  return Math.round(n * 10 ** places) / 10 ** places;
}
export const mm = (v, what) => number(v, what, 100000, 0) || null;
export const percent = (v, what) => { const n = number(v, what, 100, 2); return n === null ? null : Math.round(n * 100); };
export const must = (v, what) => (v === null ? fail(`${what}: შეავსეთ`) : v);
export const priceStatus = (v, amount) => (oneOf(v, ['unverified', 'verified'], 'ფასის სტატუსი') === 'verified' && amount === null ? fail('დადასტურებულს ფასი უნდა ჰქონდეს') : v);

/** The price part, the same for the shopping list and the material lists. */
export function price(b) {
  const p = {
    source: oneOf(b.source, ['local', 'china', 'ukraine', 'other'], 'წყარო'), currency: oneOf(b.currency, ['GEL', ...FOREIGN], 'ვალუტა'),
    price_minor: money(b.price, 'ფასი'), freight_gel: money(b.freight, 'ტრანსპორტი'), customs_bp: percent(b.customs, 'ბაჟი'), vat_bp: percent(b.vat, 'დღგ'),
    price_source: text(b.price_source, 2000), price_date: text(b.price_date, 10) || null,
  };
  if (p.price_date && !isDate(p.price_date)) fail('ფასის თარიღი არასწორია');
  return { ...p, price_status: priceStatus(b.price_status, p.price_minor) };
}
