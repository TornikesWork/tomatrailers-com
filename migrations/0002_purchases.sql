-- Counterparties, purchases from suppliers and landed cost.
CREATE TABLE fin_parties (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('supplier','customer','both')),
  name TEXT NOT NULL, tax_id TEXT, country TEXT, contact TEXT, note TEXT,
  active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE INDEX fin_parties_name ON fin_parties (name);

CREATE TABLE fin_purchases (
  id TEXT PRIMARY KEY, number TEXT NOT NULL, supplier_id TEXT, date TEXT NOT NULL,
  currency TEXT NOT NULL, rate_micro INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','ordered','shipped','received','closed')),
  alloc TEXT NOT NULL DEFAULT 'value' CHECK (alloc IN ('value','weight')),
  note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_purchases_date ON fin_purchases (date);

CREATE TABLE fin_purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id TEXT NOT NULL,
  name TEXT NOT NULL, sku TEXT, qty REAL NOT NULL, unit_price_minor INTEGER NOT NULL, unit_weight_g INTEGER NOT NULL DEFAULT 0);
CREATE INDEX fin_purchase_items_p ON fin_purchase_items (purchase_id);

-- payment: paid to the supplier for the goods (not an extra cost).
-- freight / customs / vat / other: extra costs spread over the items.
CREATE TABLE fin_purchase_costs (
  id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('payment','freight','customs','vat','other')),
  date TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, rate_micro INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  entry_id TEXT CHECK (entry_id IS NULL OR entry_id <> 'stale'),
  created INTEGER NOT NULL);
CREATE INDEX fin_purchase_costs_p ON fin_purchase_costs (purchase_id);

INSERT INTO fin_accounts (id, code, name, type) VALUES ('acc-1810', '1810', 'ჩასათვლელი დღგ', 'asset');
-- VAT registration date; empty = not registered, import VAT is part of the cost.
INSERT INTO fin_settings (key, value) VALUES ('vat_from', '');
