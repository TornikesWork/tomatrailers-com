-- Toma Enterprise (workshop planning). Who may enter is site_people + site_grants ('enterprise').
CREATE TABLE ent_sessions (token_hash TEXT PRIMARY KEY, person TEXT NOT NULL, expires INTEGER NOT NULL);
