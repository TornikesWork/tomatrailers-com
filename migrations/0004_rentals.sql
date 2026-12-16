-- Rental fleet, bookings (end_date = return day, so a unit can go out again that day), payments and deposits.
CREATE TABLE fin_rental_units (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, daily_rate_minor INTEGER NOT NULL DEFAULT 0,
  deposit_minor INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);

CREATE TABLE fin_bookings (
  id TEXT PRIMARY KEY, unit_id TEXT NOT NULL, customer_id TEXT, customer_name TEXT NOT NULL DEFAULT '', phone TEXT,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL CHECK (end_date > start_date),
  price_minor INTEGER NOT NULL, deposit_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('booked','active','returned','cancelled')),
  note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX fin_bookings_unit ON fin_bookings (unit_id, start_date);

CREATE TABLE fin_booking_payments (
  id TEXT PRIMARY KEY, booking_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('rent','deposit','deposit_return')),
  date TEXT NOT NULL, amount_minor INTEGER NOT NULL, account_id TEXT NOT NULL, entry_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX fin_booking_payments_b ON fin_booking_payments (booking_id);

INSERT INTO fin_accounts (id, code, name, type) VALUES ('acc-3320', '3320', 'მიღებული გირაო (დეპოზიტი)', 'liability');
