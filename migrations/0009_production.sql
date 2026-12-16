-- Production: a work order per camper/trailer built. Materials are taken from received purchases
-- at their landed unit cost; what is left of each purchase line is the stock on hand.
CREATE TABLE fin_work_orders (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, title TEXT NOT NULL, serial TEXT, product_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','done','cancelled')),
  start_date TEXT NOT NULL, done_date TEXT, labor_hours REAL NOT NULL DEFAULT 0, labor_rate_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', sale_id TEXT CHECK (sale_id IS NULL OR sale_id <> 'stale'),
  created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE fin_wo_materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT, wo_id TEXT NOT NULL, purchase_item_id INTEGER, name TEXT NOT NULL,
  qty REAL NOT NULL CHECK (qty > 0), unit_cost_gel INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_wo_materials_wo ON fin_wo_materials (wo_id);
CREATE INDEX fin_wo_materials_item ON fin_wo_materials (purchase_item_id);
