-- Texts, photos and links of the tomatrailers.com page, edited from the panel at auth.tomatrailers.com.
-- One row per saved version; the page shows the newest. Older rows let the panel undo a change.
CREATE TABLE site_content (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  data TEXT NOT NULL,
  by TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
