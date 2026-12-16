import { json, bad } from './http.js';
import { contains } from './listing.js';

// One box to find anything: entries, sales (number, title, VIN), bookings, parties, receipts, employees, purchases and their parts, work orders.
async function search({ req, env }) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return bad('მინიმუმ 2 სიმბოლო');
  const db = env.DB;
  const has = (col) => contains(col, '?1');
  const [entries, sales, bookings, parties, docs, employees, purchases, work_orders] = await db.batch([
    db.prepare(`SELECT e.id, e.date, e.memo, e.status, (SELECT SUM(debit_gel) FROM fin_lines l WHERE l.entry_id = e.id) AS total FROM fin_entries e WHERE ${has('e.memo')} ORDER BY e.date DESC LIMIT 20`).bind(q),
    db.prepare(`SELECT s.id, s.number, s.title, s.serial, s.date, s.status FROM fin_sales s LEFT JOIN fin_parties c ON c.id = s.customer_id WHERE ${has('s.number')} OR ${has('s.title')} OR ${has('s.serial')} OR ${has('s.note')} OR ${has('c.name')} ORDER BY s.date DESC LIMIT 20`).bind(q),
    db.prepare(`SELECT b.id, b.start_date, b.end_date, COALESCE(c.name, b.customer_name) AS customer_name, b.phone, u.name AS unit FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id WHERE ${has('b.customer_name')} OR ${has('c.name')} OR ${has('b.phone')} OR ${has('b.note')} ORDER BY b.start_date DESC LIMIT 20`).bind(q),
    db.prepare(`SELECT id, name, kind, tax_id FROM fin_parties WHERE ${has('name')} OR ${has('tax_id')} OR ${has('contact')} ORDER BY name LIMIT 20`).bind(q),
    db.prepare(`SELECT id, filename, status, created FROM fin_documents WHERE ${has('filename')} OR ${has('extracted')} ORDER BY created DESC LIMIT 20`).bind(q),
    db.prepare(`SELECT id, name, position FROM fin_employees WHERE ${has('name')} OR ${has('position')} ORDER BY name LIMIT 20`).bind(q),
    db.prepare(`SELECT p.id, p.number, p.date, p.status, s.name AS supplier_name FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id
      WHERE ${has('p.number')} OR ${has('p.note')} OR ${has('s.name')} OR EXISTS (SELECT 1 FROM fin_purchase_items i WHERE i.purchase_id = p.id AND (${has('i.name')} OR ${has('i.sku')})) ORDER BY p.date DESC LIMIT 20`).bind(q),
    db.prepare(`SELECT id, number, title, serial, start_date, status FROM fin_work_orders WHERE ${has('number')} OR ${has('title')} OR ${has('serial')} OR ${has('note')} ORDER BY start_date DESC LIMIT 20`).bind(q),
  ]);
  return json({ q, entries: entries.results, sales: sales.results, bookings: bookings.results, parties: parties.results, documents: docs.results, employees: employees.results, purchases: purchases.results, work_orders: work_orders.results });
}

export const routes = [{ method: 'GET', path: '/search', roles: ['owner', 'accountant'], handler: search }];
