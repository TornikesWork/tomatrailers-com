-- The same person's number at auth.tomatrailers.com. The row's own id and Google number stay, so sessions, the log and the old sign-in keep working.
ALTER TABLE site_people ADD COLUMN auth TEXT;
CREATE UNIQUE INDEX site_people_auth ON site_people (auth);
