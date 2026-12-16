-- One row per recurring cost and month actually posted, so a month can never be posted twice
-- and reversing one month re-opens only that month.
CREATE TABLE fin_recurring_posts (
  recurring_id TEXT NOT NULL, period TEXT NOT NULL, entry_id TEXT NOT NULL, created INTEGER NOT NULL,
  PRIMARY KEY (recurring_id, period));
CREATE INDEX fin_recurring_posts_entry ON fin_recurring_posts (entry_id);
INSERT INTO fin_recurring_posts (recurring_id, period, entry_id, created)
  SELECT id, last_period, last_entry_id, created FROM fin_recurring WHERE last_period IS NOT NULL AND last_entry_id IS NOT NULL;
