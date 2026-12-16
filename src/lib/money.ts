/** Money is always an integer count of minor units (thebe / cents). Never use floats for amounts. */
export type CurrencyCode = "LSL" | "ZAR";
export const CURRENCIES: Record<CurrencyCode, { name: string; symbol: string; minorDigits: number }> = {
  LSL: { name: "Lesotho Loti (Maloti)", symbol: "M", minorDigits: 2 },
  ZAR: { name: "South African Rand", symbol: "R", minorDigits: 2 },
};

export function formatMoney(minor: number, currency: CurrencyCode = "LSL", locale = "en-ZA"): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError("Amount must be a safe integer of minor units");
  const { symbol, minorDigits } = CURRENCIES[currency];
  const abs = Math.abs(minor) / 10 ** minorDigits;
  const body = new Intl.NumberFormat(locale, { minimumFractionDigits: minorDigits, maximumFractionDigits: minorDigits }).format(abs);
  return `${minor < 0 ? "-" : ""}${symbol}${body}`;
}

/** Parses user input such as "12.50" or "1 200,5" into minor units. Returns null if invalid. */
export function parseMoney(input: string, minorDigits = 2): number | null {
  const cleaned = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!new RegExp(`^\\d+(\\.\\d{1,${minorDigits}})?$`).test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const minor = Number(whole) * 10 ** minorDigits + Number(frac.padEnd(minorDigits, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}
