import { json, bad } from './http.js';

// One box to find anything: entries, sales (number, title, VIN), bookings, parties, receipts, employees, purchases and their parts, work orders.
async function search({ req, env }) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return bad('მინიმუმ 2 სიმბოლო');
  const like = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  const db = env.DB;
  const L = "LIKE ?1 ESCAPE '\\'";
  const [entries, sales, bookings, parties, docs, employees, purchases, work_orders] = await db.batch([
    db.prepare(`SELECT e.id, e.date, e.memo, e.status, (SELECT SUM(debit_gel) FROM fin_lines l WHERE l.entry_id = e.id) AS total FROM fin_entries e WHERE e.memo ${L} ORDER BY e.date DESC LIMIT 20`).bind(like),
    db.prepare(`SELECT s.id, s.number, s.title, s.serial, s.date, s.status FROM fin_sales s LEFT JOIN fin_parties c ON c.id = s.customer_id WHERE s.number ${L} OR s.title ${L} OR s.serial ${L} OR s.note ${L} OR c.name ${L} ORDER BY s.date DESC LIMIT 20`).bind(like),
    db.prepare(`SELECT b.id, b.start_date, b.end_date, COALESCE(c.name, b.customer_name) AS customer_name, b.phone, u.name AS unit FROM fin_bookings b JOIN fin_rental_units u ON u.id = b.unit_id LEFT JOIN fin_parties c ON c.id = b.customer_id WHERE b.customer_name ${L} OR c.name ${L} OR b.phone ${L} OR b.note ${L} ORDER BY b.start_date DESC LIMIT 20`).bind(like),
    db.prepare(`SELECT id, name, kind, tax_id FROM fin_parties WHERE name ${L} OR tax_id ${L} OR contact ${L} ORDER BY name LIMIT 20`).bind(like),
    db.prepare(`SELECT id, filename, status, created FROM fin_documents WHERE filename ${L} OR extracted ${L} ORDER BY created DESC LIMIT 20`).bind(like),
    db.prepare(`SELECT id, name, position FROM fin_employees WHERE name ${L} OR position ${L} ORDER BY name LIMIT 20`).bind(like),
    db.prepare(`SELECT p.id, p.number, p.date, p.status, s.name AS supplier_name FROM fin_purchases p LEFT JOIN fin_parties s ON s.id = p.supplier_id
      WHERE p.number ${L} OR p.note ${L} OR s.name ${L} OR EXISTS (SELECT 1 FROM fin_purchase_items i WHERE i.purchase_id = p.id AND (i.name ${L} OR i.sku ${L})) ORDER BY p.date DESC LIMIT 20`).bind(like),
    db.prepare(`SELECT id, number, title, serial, start_date, status FROM fin_work_orders WHERE number ${L} OR title ${L} OR serial ${L} OR note ${L} ORDER BY start_date DESC LIMIT 20`).bind(like),
  ]);
  return json({ q, entries: entries.results, sales: sales.results, bookings: bookings.results, parties: parties.results, documents: docs.results, employees: employees.results, purchases: purchases.results, work_orders: work_orders.results });
}

export const routes = [{ method: 'GET', path: '/search', roles: ['owner', 'accountant'], handler: search }];
