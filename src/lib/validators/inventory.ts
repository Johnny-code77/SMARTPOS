import { z } from "zod";
export const qty = z.number().finite().max(1_000_000_000);
export const REASONS = ["Received stock", "Damaged", "Expired", "Lost or stolen", "Counting correction", "Used in shop", "Other"] as const;
export const adjustSchema = z.object({
  branchId: z.string().uuid(), variantId: z.string().uuid(),
  mode: z.enum(["add", "remove", "set"]), quantity: qty.min(0, "Quantity cannot be negative"),
  reason: z.enum(REASONS), note: z.string().trim().max(200).optional(),
}).superRefine((v, ctx) => {
  if (v.mode !== "set" && v.quantity <= 0) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Enter a quantity above zero" });
  if (v.reason === "Other" && (v.note ?? "").length < 3) ctx.addIssue({ code: "custom", path: ["note"], message: "Describe the reason" });
});
export const transferSchema = z.object({
  fromBranchId: z.string().uuid(), toBranchId: z.string().uuid(), variantId: z.string().uuid(),
  quantity: qty.gt(0, "Enter a quantity above zero"), note: z.string().trim().max(200).optional(),
}).refine((v) => v.fromBranchId !== v.toBranchId, { path: ["toBranchId"], message: "Choose a different branch" });
export const stocktakeSchema = z.object({
  branchId: z.string().uuid(), note: z.string().trim().max(200).optional(),
  counts: z.array(z.object({ variantId: z.string().uuid(), counted: qty.min(0) })).min(1, "Enter at least one counted quantity").max(2000),
});
export const reorderSchema = z.object({ branchId: z.string().uuid(), variantId: z.string().uuid(), level: qty.min(0).nullable() });
/** Parses a quantity typed by a person (up to 3 decimals). Returns null when invalid. */
export const parseQty = (s: string): number | null => { const t = s.trim().replace(",", "."); return /^\d+(\.\d{1,3})?$/.test(t) ? Number(t) : null; };
