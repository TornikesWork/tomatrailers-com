// What a payment (alias p) takes off the price of its sale (alias s), in the currency of the sale. The owner's rule of 2026-12-17:
// a payment in another currency counts at the rate of the payment day, stored with it in sale_minor. Payments recorded before that,
// or before the sale changed its currency, count at the rate of the sale.
export const PAYMENT_WORTH = `(CASE WHEN p.currency = s.currency THEN p.amount_minor WHEN p.sale_currency = s.currency THEN p.sale_minor
  ELSE CAST(ROUND(1.0 * p.amount_minor * p.rate_micro / s.rate_micro) AS INTEGER) END)`;
export const SALE_PAID = `(SELECT COALESCE(SUM(${PAYMENT_WORTH}), 0) FROM fin_sale_payments p WHERE p.sale_id = s.id)`;

export const convert = (amount, rate, saleRate) => Math.round((amount * rate) / saleRate);
// The same rule in JS, for a payment and a sale already read.
export function paymentWorth(p, s) {
  if (p.currency === s.currency) return p.amount_minor;
  return p.sale_currency === s.currency && p.sale_minor != null ? p.sale_minor : convert(p.amount_minor, p.rate_micro, s.rate_micro);
}
