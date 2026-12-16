import { describe, expect, it } from "vitest";
import { formatMoney, parseMoney } from "../src/lib/money";
import { loginSchema, registerSchema } from "../src/lib/validators/auth";
import { onboardingSchema, taxSettingsSchema } from "../src/lib/validators/business";

describe("money", () => {
  it("formats LSL and ZAR in minor units", () => {
    expect(formatMoney(123456, "LSL")).toMatch(/^M1\D?234[.,]56$/);
    expect(formatMoney(-500, "ZAR")).toMatch(/^-R5[.,]00$/);
  });
  it("rejects non-integer amounts", () => { expect(() => formatMoney(10.5)).toThrow(); });
  it("parses user input without float error", () => {
    expect(parseMoney("12.50")).toBe(1250); expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("19.99")).toBe(1999); expect(parseMoney("1 200,5")).toBe(120050);
    expect(parseMoney("12.345")).toBeNull(); expect(parseMoney("-3")).toBeNull(); expect(parseMoney("abc")).toBeNull();
  });
});
describe("auth validation", () => {
  it("normalises email and requires fields", () => {
    expect(loginSchema.parse({ email: " A@B.CO ", password: "x" }).email).toBe("a@b.co");
    expect(loginSchema.safeParse({ email: "nope", password: "" }).success).toBe(false);
  });
  it("enforces password strength and confirmation", () => {
    const base = { fullName: "Thabo M", email: "t@m.ls" };
    expect(registerSchema.safeParse({ ...base, password: "short1", confirm: "short1" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "onlyletterslong", confirm: "onlyletterslong" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "goodpass1234", confirm: "different1234" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "goodpass1234", confirm: "goodpass1234" }).success).toBe(true);
  });
});
describe("business validation", () => {
  const base = { name: "Shop", currency: "LSL", chargesTax: false, pricesIncludeTax: true };
  it("does not hardcode tax: none required unless chargesTax", () => { expect(onboardingSchema.safeParse(base).success).toBe(true); });
  it("requires tax details when charging tax and bounds the rate", () => {
    expect(onboardingSchema.safeParse({ ...base, chargesTax: true }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...base, chargesTax: true, taxName: "VAT", taxRate: 150 }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...base, chargesTax: true, taxName: "VAT", taxRate: 15 }).success).toBe(true);
  });
  it("validates tax settings consistency", () => {
    const ok = { currency: "ZAR", pricesIncludeTax: false, allowNegativeStock: false, taxRates: [{ key: "vat", name: "VAT", rate: 15 }], defaultTaxKey: "vat" };
    expect(taxSettingsSchema.safeParse(ok).success).toBe(true);
    expect(taxSettingsSchema.safeParse({ ...ok, defaultTaxKey: "x" }).success).toBe(false);
    expect(taxSettingsSchema.safeParse({ ...ok, taxRates: [ok.taxRates[0], ok.taxRates[0]] }).success).toBe(false);
  });
});

import { resolveRange, addDays, todayIn, isIsoDate } from "../src/lib/dates";
import { parseQty, adjustSchema, stocktakeSchema } from "../src/lib/validators/inventory";
import { productSaveSchema } from "../src/lib/validators/product";
const U = "11111111-1111-4111-8111-111111111111";

describe("date ranges (business timezone)", () => {
  // 2026-12-13 23:30 UTC is already 2026-12-14 in Maseru (UTC+2) but still the 13th in UTC.
  const now = new Date("2026-12-13T23:30:00Z");
  it("uses the business timezone for 'today'", () => {
    expect(todayIn("Africa/Maseru", now)).toBe("2026-12-14");
    expect(todayIn("UTC", now)).toBe("2026-12-13");
  });
  it("resolves presets", () => {
    expect(resolveRange("today", "Africa/Maseru", undefined, undefined, now)).toMatchObject({ from: "2026-12-14", to: "2026-12-14", group: "day" });
    expect(resolveRange("7d", "Africa/Maseru", undefined, undefined, now)).toMatchObject({ from: "2026-12-08", to: "2026-12-14" });
    expect(resolveRange("month", "Africa/Maseru", undefined, undefined, now).from).toBe("2026-12-01");
    expect(resolveRange("year", "Africa/Maseru", undefined, undefined, now)).toMatchObject({ from: "2026-01-01", group: "month" });
    expect(resolveRange("year", "UTC", undefined, undefined, new Date("2026-03-10T12:00:00Z"))).toMatchObject({ group: "week" });
  });
  it("sanitises custom ranges", () => {
    expect(resolveRange("custom", "UTC", "2026-12-10", "2026-12-05", now)).toMatchObject({ from: "2026-12-05", to: "2026-12-10" });
    expect(resolveRange("custom", "UTC", "2026-12-10", "2030-01-01", now).to).toBe("2026-12-13");
    expect(resolveRange("custom", "UTC", "garbage", "2026-02-30", now).preset).toBe("7d");
    expect(resolveRange("bogus", "UTC", undefined, undefined, now).preset).toBe("7d");
  });
  it("helpers", () => { expect(addDays("2026-02-28", 1)).toBe("2026-03-01"); expect(isIsoDate("2026-02-30")).toBe(false); });
});
describe("inventory validation", () => {
  it("parses quantities", () => { expect(parseQty("2.5")).toBe(2.5); expect(parseQty("3,25")).toBe(3.25); expect(parseQty("1.2345")).toBeNull(); expect(parseQty("-1")).toBeNull(); });
  it("requires quantity and a described reason", () => {
    const base = { branchId: U, variantId: U, mode: "add", quantity: 0, reason: "Damaged" };
    expect(adjustSchema.safeParse(base).success).toBe(false);
    expect(adjustSchema.safeParse({ ...base, quantity: 2 }).success).toBe(true);
    expect(adjustSchema.safeParse({ ...base, quantity: 2, reason: "Other" }).success).toBe(false);
    expect(adjustSchema.safeParse({ ...base, mode: "set", quantity: 0 }).success).toBe(true);
  });
  it("requires at least one stocktake count", () => { expect(stocktakeSchema.safeParse({ branchId: U, counts: [] }).success).toBe(false); });
});
describe("product validation", () => {
  const ok = { name: "Bread", categoryId: null, description: "", taxKey: null, trackStock: true, imagePath: null, branchId: null, variants: [{ name: "Default", price: 1500 }] };
  it("accepts a minimal product", () => { expect(productSaveSchema.safeParse(ok).success).toBe(true); });
  it("rejects float prices, missing variants and duplicate SKUs", () => {
    expect(productSaveSchema.safeParse({ ...ok, variants: [{ name: "x", price: 10.5 }] }).success).toBe(false);
    expect(productSaveSchema.safeParse({ ...ok, variants: [] }).success).toBe(false);
    expect(productSaveSchema.safeParse({ ...ok, variants: [{ name: "a", price: 1, sku: "S1" }, { name: "b", price: 1, sku: "s1" }] }).success).toBe(false);
  });
});

import { priceLine, priceCart, settle } from "../src/lib/pricing";
describe("cart pricing preview (must match complete_sale in SQL tests)", () => {
  it("tax-inclusive: 2 x M115.00 at 15% => total 230.00, VAT 30.00", () => {
    expect(priceLine({ unitPrice: 11500, quantity: 2, discount: 0, taxRate: 15 }, true)).toMatchObject({ total: 23000, tax: 3000 });
  });
  it("discount reduces the taxable amount: 11500 - 1000 => VAT 1370", () => {
    expect(priceLine({ unitPrice: 11500, quantity: 1, discount: 1000, taxRate: 15 }, true)).toMatchObject({ total: 10500, tax: 1370 });
  });
  it("tax-exclusive adds tax on top", () => { expect(priceLine({ unitPrice: 10000, quantity: 1, discount: 0, taxRate: 15 }, false)).toMatchObject({ total: 11500, tax: 1500 }); });
  it("customer discount of 10%", () => { expect(priceLine({ unitPrice: 11500, quantity: 1, discount: 0, taxRate: 15 }, true, 10).total).toBe(10350); });
  it("custom item with tax and fractional quantities", () => {
    expect(priceLine({ unitPrice: 3000, quantity: 1, discount: 0, taxRate: 15 }, true).tax).toBe(391);
    expect(priceLine({ unitPrice: 1999, quantity: 0.5, discount: 0, taxRate: 0 }, true).total).toBe(1000);
  });
  it("never goes below zero", () => { expect(priceLine({ unitPrice: 100, quantity: 1, discount: 500, taxRate: 15 }, true).total).toBe(0); });
  it("sums a cart", () => { expect(priceCart([{ unitPrice: 5000, quantity: 2, discount: 0, taxRate: 0 }, { unitPrice: 11500, quantity: 1, discount: 0, taxRate: 15 }], true)).toMatchObject({ total: 21500, tax: 1500 }); });
  it("settles tenders like the server", () => {
    expect(settle(10000, [{ method: "mobile_money", amount: 4000 }, { method: "cash", amount: 10000 }])).toEqual({ paid: 10000, change: 4000, due: 0, overNonCash: false });
    expect(settle(11500, [{ method: "cash", amount: 1500 }])).toMatchObject({ due: 10000, change: 0 });
    expect(settle(1000, [{ method: "card", amount: 2000 }]).overNonCash).toBe(true);
  });
});
