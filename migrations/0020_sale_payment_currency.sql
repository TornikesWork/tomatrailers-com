-- A payment in another currency also keeps what it was worth in the currency of the sale on the payment day.
-- Older payments keep NULL here: they are converted at the rate of the sale when read.
ALTER TABLE fin_sale_payments ADD COLUMN sale_currency TEXT;
ALTER TABLE fin_sale_payments ADD COLUMN sale_minor INTEGER;
