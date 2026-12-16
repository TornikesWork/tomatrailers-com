-- Site sign-in (Google) and the one permission list for the site, the app and (later) finance.
-- The owner is whoever the OWNER_EMAIL secret names; no row can make somebody the owner.
CREATE TABLE site_people (
  id TEXT PRIMARY KEY, sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, picture TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','blocked')),
  created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE TABLE site_grants (person TEXT NOT NULL, resource TEXT NOT NULL, PRIMARY KEY (person, resource));
CREATE TABLE site_sessions (token_hash TEXT PRIMARY KEY, person TEXT NOT NULL, expires INTEGER NOT NULL);
