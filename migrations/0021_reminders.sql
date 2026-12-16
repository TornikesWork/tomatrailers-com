-- Things to remember with a date: insurance, inspection, a call to a supplier. repeat_months = 0 means once.
CREATE TABLE fin_reminders (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, due_date TEXT NOT NULL,
  day INTEGER NOT NULL, -- day of the month asked for, so the 31st comes back after February
  repeat_months INTEGER NOT NULL DEFAULT 0 CHECK (repeat_months IN (0, 1, 3, 6, 12)),
  done_at INTEGER, created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_reminders_due ON fin_reminders (done_at, due_date);
