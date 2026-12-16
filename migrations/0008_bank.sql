-- Bank statement lines imported from a CSV; each is categorised and posted, or ignored.
CREATE TABLE fin_bank_lines (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, date TEXT NOT NULL, currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, description TEXT NOT NULL DEFAULT '', hash TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new','posted','ignored')),
  entry_id TEXT CHECK (entry_id IS NULL OR entry_id <> 'stale'), category_id TEXT,
  imported_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_bank_lines_status ON fin_bank_lines (status, date);
