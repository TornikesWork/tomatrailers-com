-- Products with their material lists, other costs, and the three scenarios. NULL means unknown, not zero.
CREATE TABLE ent_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE ent_products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, hours REAL CHECK (hours > 0), variants TEXT NOT NULL DEFAULT '[]', sort INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
-- Quantity and transport are for one unit of the product. whole: bought in whole pieces; waste: the waste percent applies.
CREATE TABLE ent_bom (
  id TEXT PRIMARY KEY, product TEXT NOT NULL, grp TEXT NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', variant TEXT NOT NULL DEFAULT '',
  qty REAL CHECK (qty > 0), unit TEXT NOT NULL, whole INTEGER NOT NULL DEFAULT 1, waste INTEGER NOT NULL DEFAULT 0, approx INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL CHECK (source IN ('local','china','ukraine','other')),
  currency TEXT NOT NULL CHECK (currency IN ('GEL','USD','EUR','CNY','UAH')), price_minor INTEGER CHECK (price_minor >= 0),
  freight_gel INTEGER CHECK (freight_gel >= 0), customs_bp INTEGER CHECK (customs_bp >= 0), vat_bp INTEGER CHECK (vat_bp >= 0),
  price_status TEXT NOT NULL DEFAULT 'unverified' CHECK (price_status IN ('unverified','verified')),
  price_source TEXT NOT NULL DEFAULT '', price_date TEXT, note TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
CREATE INDEX ent_bom_product ON ent_bom (product, sort);
-- once: at the start; monthly; unit: for every unit made (product empty = every product).
CREATE TABLE ent_costs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('once','monthly','unit')), product TEXT NOT NULL DEFAULT '',
  amount_minor INTEGER CHECK (amount_minor >= 0), scenario INTEGER NOT NULL DEFAULT 50 CHECK (scenario IN (50,75,100)),
  price_status TEXT NOT NULL DEFAULT 'unverified' CHECK (price_status IN ('unverified','verified')), note TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
CREATE TABLE ent_scenarios (
  tier INTEGER PRIMARY KEY CHECK (tier IN (50,75,100)), budget_minor INTEGER NOT NULL, rent_months REAL NOT NULL, stock_months REAL NOT NULL,
  units TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
