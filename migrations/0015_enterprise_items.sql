-- Shopping list of the workshop. Money is tetri, percents are basis points; NULL means unknown, not zero.
CREATE TABLE ent_rates (
  currency TEXT PRIMARY KEY CHECK (currency IN ('USD','EUR','CNY','UAH')), rate_micro INTEGER NOT NULL CHECK (rate_micro > 0),
  date TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('nbg','manual')));
CREATE TABLE ent_items (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, zone TEXT NOT NULL,
  qty REAL NOT NULL CHECK (qty > 0), unit TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('local','china','ukraine','other')),
  currency TEXT NOT NULL CHECK (currency IN ('GEL','USD','EUR','CNY','UAH')), price_minor INTEGER CHECK (price_minor >= 0),
  freight_gel INTEGER CHECK (freight_gel >= 0), customs_bp INTEGER CHECK (customs_bp >= 0), vat_bp INTEGER CHECK (vat_bp >= 0),
  price_status TEXT NOT NULL DEFAULT 'unverified' CHECK (price_status IN ('unverified','verified')),
  price_source TEXT NOT NULL DEFAULT '', price_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','ordered','transit','received')),
  scenario INTEGER NOT NULL DEFAULT 50 CHECK (scenario IN (50,75,100)),
  kw REAL, phase INTEGER CHECK (phase IN (1,3)), note TEXT NOT NULL DEFAULT '',
  proposed INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
CREATE TABLE ent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
  before TEXT, after TEXT, at INTEGER NOT NULL);
