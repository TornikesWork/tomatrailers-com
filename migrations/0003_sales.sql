-- Products (campers, trailers), sales with advances, delivery and profit per unit.
CREATE TABLE fin_products (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('camper','trailer','other')),
  name TEXT NOT NULL, price_minor INTEGER NOT NULL DEFAULT 0, cost_minor INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);

CREATE TABLE fin_sales (
  id TEXT PRIMARY KEY, number TEXT NOT NULL, date TEXT NOT NULL, customer_id TEXT, product_id TEXT,
  title TEXT NOT NULL, serial TEXT, currency TEXT NOT NULL, price_minor INTEGER NOT NULL, rate_micro INTEGER NOT NULL,
  cost_gel INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('quote','reserved','delivered','cancelled')),
  delivered_on TEXT, revenue_entry_id TEXT CHECK (revenue_entry_id IS NULL OR revenue_entry_id <> 'stale'),
  note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_sales_date ON fin_sales (date);

CREATE TABLE fin_sale_payments (
  id TEXT PRIMARY KEY, sale_id TEXT NOT NULL, date TEXT NOT NULL, currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, rate_micro INTEGER NOT NULL, account_id TEXT NOT NULL,
  entry_id TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX fin_sale_payments_s ON fin_sale_payments (sale_id);

INSERT INTO fin_accounts (id, code, name, type) VALUES
  ('acc-3410', '3410', 'გადასახდელი დღგ', 'liability'),
  ('acc-7010', '7010', 'გაყიდული პროდუქციის თვითღირებულება', 'expense');
