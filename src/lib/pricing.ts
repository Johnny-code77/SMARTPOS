/** PREVIEW ONLY. The database function complete_sale() is the authority and recomputes everything; this mirrors its rounding
 *  (half away from zero, integer minor units) so the cart total on screen matches what the server will record. */
const roundDiv = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d)); // n >= 0
export type PriceInput = { unitPrice: number; quantity: number; discount: number; taxRate: number };
export function priceLine({ unitPrice, quantity, discount, taxRate }: PriceInput, pricesIncludeTax: boolean, customerPct = 0) {
  const gross = roundDiv(unitPrice * Math.round(quantity * 1000), 1000);
  const custDisc = roundDiv(gross * Math.round(customerPct * 100), 10000);
  const totalDisc = Math.min(gross, discount + custDisc); const charge = gross - totalDisc; const r = Math.round(taxRate * 100);
  const tax = pricesIncludeTax ? roundDiv(charge * r, 10000 + r) : roundDiv(charge * r, 10000);
  return { gross, discount: totalDisc, tax, total: pricesIncludeTax ? charge : charge + tax };
}
export function priceCart(lines: PriceInput[], pricesIncludeTax: boolean, customerPct = 0) {
  return lines.reduce((a, l) => { const p = priceLine(l, pricesIncludeTax, customerPct); return { subtotal: a.subtotal + p.gross, discount: a.discount + p.discount, tax: a.tax + p.tax, total: a.total + p.total }; },
    { subtotal: 0, discount: 0, tax: 0, total: 0 });
}
/** Mirrors the server's tender rules: non-cash first, cash covers the rest, change only on cash. */
export function settle(total: number, tenders: { method: string; amount: number }[]) {
  const noncash = tenders.filter((t) => t.method !== "cash").reduce((a, t) => a + t.amount, 0); const cash = tenders.filter((t) => t.method === "cash").reduce((a, t) => a + t.amount, 0);
  const applied = Math.min(cash, Math.max(0, total - noncash)); return { paid: noncash + applied, change: cash - applied, due: Math.max(0, total - noncash - applied), overNonCash: noncash > total };
}
