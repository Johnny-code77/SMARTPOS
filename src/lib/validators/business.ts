import { z } from "zod";
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));
export const currencySchema = z.enum(["LSL", "ZAR"]);
export const taxRateSchema = z.object({
  key: z.string().trim().min(1).max(30).regex(/^[a-z0-9_-]+$/i), name: z.string().trim().min(1).max(40),
  rate: z.coerce.number().min(0).max(100),
});
export const onboardingSchema = z.object({
  name: z.string().trim().min(1, "Enter your business name").max(120),
  address: optionalText(300), phone: optionalText(40),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")).transform((v) => v || null),
  currency: currencySchema,
  chargesTax: z.boolean(),
  taxName: z.string().trim().max(40).optional(),
  taxRate: z.coerce.number().min(0, "Rate cannot be negative").max(100, "Rate cannot exceed 100").optional(),
  pricesIncludeTax: z.boolean(),
}).superRefine((v, ctx) => {
  if (v.chargesTax) {
    if (!v.taxName) ctx.addIssue({ code: "custom", path: ["taxName"], message: "Name the tax (for example VAT)" });
    if (v.taxRate === undefined || Number.isNaN(v.taxRate)) ctx.addIssue({ code: "custom", path: ["taxRate"], message: "Enter the tax rate" });
  }
});
export const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your business name").max(120),
  legalName: optionalText(160), address: optionalText(300), phone: optionalText(40), taxNumber: optionalText(60),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")).transform((v) => v || null),
});
export const taxSettingsSchema = z.object({
  currency: currencySchema, pricesIncludeTax: z.boolean(),
  taxRates: z.array(taxRateSchema).max(10), defaultTaxKey: z.string().nullable(),
  allowNegativeStock: z.boolean(),
}).refine((v) => v.defaultTaxKey === null || v.taxRates.some((r) => r.key === v.defaultTaxKey), { message: "Default tax must be one of the listed rates" })
  .refine((v) => new Set(v.taxRates.map((r) => r.key)).size === v.taxRates.length, { message: "Tax keys must be unique" });
export const branchSchema = z.object({ name: z.string().trim().min(1, "Enter a branch name").max(120), address: optionalText(300), phone: optionalText(40) });
export const terminalSchema = z.object({ branchId: z.string().uuid(), name: z.string().trim().min(1, "Enter a terminal name").max(80) });
