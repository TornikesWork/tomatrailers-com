-- Toma Finance, phase 1
CREATE TABLE fin_users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','accountant','staff')),
  pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  ai_consent_at INTEGER, created INTEGER NOT NULL);
CREATE TABLE fin_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE fin_login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX fin_login_attempts_ip ON fin_login_attempts (ip, at);
CREATE TABLE fin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, action TEXT NOT NULL, entity TEXT NOT NULL,
  entity_id TEXT, before TEXT, after TEXT, at INTEGER NOT NULL);
CREATE TABLE fin_accounts (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE fin_rates (
  date TEXT NOT NULL, currency TEXT NOT NULL, rate_micro INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('nbg','manual')), PRIMARY KEY (date, currency));
CREATE TABLE fin_entries (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '', document_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('posted','reversed')), reverses_id TEXT,
  created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_entries_date ON fin_entries (date);
-- One live (posted, non-reversal) entry per document: guards against double confirmation,
-- and frees the document again once its entry is reversed.
CREATE UNIQUE INDEX fin_entries_document ON fin_entries (document_id) WHERE document_id IS NOT NULL AND reverses_id IS NULL AND status = 'posted';
-- An entry can be reversed only once.
CREATE UNIQUE INDEX fin_entries_reverses ON fin_entries (reverses_id) WHERE reverses_id IS NOT NULL;
CREATE TABLE fin_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id TEXT NOT NULL, account_id TEXT NOT NULL,
  currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, rate_micro INTEGER NOT NULL,
  debit_gel INTEGER NOT NULL DEFAULT 0, credit_gel INTEGER NOT NULL DEFAULT 0);
CREATE INDEX fin_lines_entry ON fin_lines (entry_id);
CREATE INDEX fin_lines_account ON fin_lines (account_id);
CREATE TABLE fin_documents (
  id TEXT PRIMARY KEY, r2_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, sha256 TEXT UNIQUE NOT NULL, source TEXT NOT NULL DEFAULT 'upload',
  uploaded_by TEXT NOT NULL, no_ai INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('new','extracted','failed','confirmed','rejected','skipped')),
  extracted TEXT, ai_error TEXT, ai_attempts INTEGER NOT NULL DEFAULT 0, entry_id TEXT,
  created INTEGER NOT NULL);
CREATE INDEX fin_documents_uploader ON fin_documents (uploaded_by, created);
CREATE INDEX fin_documents_status ON fin_documents (status);
CREATE TABLE fin_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO fin_settings (key, value) VALUES ('locked_until', '0000-00-00');

-- Starter chart of accounts.
-- TODO verify against official Georgian chart of accounts (owner/accountant can edit in the app).
INSERT INTO fin_accounts (id, code, name, type) VALUES
  ('acc-1110', '1110', 'სალარო (GEL)', 'asset'),
  ('acc-1210', '1210', 'საბანკო ანგარიში GEL', 'asset'),
  ('acc-1220', '1220', 'საბანკო ანგარიში USD', 'asset'),
  ('acc-1230', '1230', 'ბარათი', 'asset'),
  ('acc-1410', '1410', 'კლიენტები', 'asset'),
  ('acc-1610', '1610', 'საქონელი/ნაწილები', 'asset'),
  ('acc-3110', '3110', 'მომწოდებლები', 'liability'),
  ('acc-5110', '5110', 'საწესდებო კაპიტალი', 'equity'),
  ('acc-6110', '6110', 'შემოსავალი გაყიდვიდან', 'income'),
  ('acc-6120', '6120', 'შემოსავალი ქირიდან', 'income'),
  ('acc-7110', '7110', 'მასალები', 'expense'),
  ('acc-7210', '7210', 'ტრანსპორტი/ფორვარდერი', 'expense'),
  ('acc-7310', '7310', 'ქირა', 'expense'),
  ('acc-7410', '7410', 'ხელფასი', 'expense'),
  ('acc-7510', '7510', 'მარკეტინგი', 'expense'),
  ('acc-7910', '7910', 'სხვა ხარჯი', 'expense');
