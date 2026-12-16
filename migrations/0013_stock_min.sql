-- Reorder level per part. `key` is the part's code, or its name when it has no code (see stockGroups in production.js).
CREATE TABLE fin_stock_min (
  key TEXT PRIMARY KEY,
  min_qty REAL NOT NULL CHECK (min_qty >= 0),
  updated INTEGER NOT NULL
);
