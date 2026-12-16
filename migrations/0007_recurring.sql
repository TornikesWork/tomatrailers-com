-- Monthly fixed costs (rent, internet, subscriptions): shown as due each month, posted with one click.
CREATE TABLE fin_recurring (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, expense_account_id TEXT NOT NULL, pay_account_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL, day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 28),
  last_period TEXT CHECK (last_period IS NULL OR last_period <> 'stale'), last_entry_id TEXT,
  active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
