-- Optional currency of a money account (NULL = any). Used to stop importing a USD statement into a GEL account.
ALTER TABLE fin_accounts ADD COLUMN currency TEXT;
UPDATE fin_accounts SET currency = 'GEL' WHERE id IN ('acc-1110', 'acc-1210');
UPDATE fin_accounts SET currency = 'USD' WHERE id = 'acc-1220';
