-- Messages from the contact form on tomatrailers.com. The table already exists where the old site made it at run time.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT, phone TEXT, msg TEXT,
  lang TEXT, ip TEXT, sent INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
