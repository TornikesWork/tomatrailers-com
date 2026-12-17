-- The same person's number at auth.tomatrailers.com. The account's own id, address and history stay.
ALTER TABLE fin_users ADD COLUMN auth TEXT;
CREATE UNIQUE INDEX fin_users_auth ON fin_users (auth);
