import { z } from "zod";
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const minor = z.number().int("Enter a valid amount").min(0, "Amount cannot be negative").max(99_999_999_999);
export const variantSaveSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Name the variant").max(80),
  sku: text(64), barcode: text(64),
  price: minor, costPrice: minor.optional(), wholesalePrice: minor.nullish().transform((v) => v ?? null),
  openingQty: z.number().min(0).max(1_000_000_000).optional(),
  archived: z.boolean().optional(),
});
export const productSaveSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Enter a product name").max(160),
  categoryId: z.string().uuid().nullable(), description: text(2000), taxKey: z.string().max(30).nullable(),
  trackStock: z.boolean(), imagePath: z.string().max(300).nullable(),
  branchId: z.string().uuid().nullable(),
  variants: z.array(variantSaveSchema).min(1, "Add at least one variant").max(50),
}).refine((v) => new Set(v.variants.filter((x) => x.sku).map((x) => x.sku!.toLowerCase())).size === v.variants.filter((x) => x.sku).length, { message: "Two variants share the same SKU" })
  .refine((v) => new Set(v.variants.filter((x) => x.barcode).map((x) => x.barcode)).size === v.variants.filter((x) => x.barcode).length, { message: "Two variants share the same barcode" });
export const categorySchema = z.object({ name: z.string().trim().min(1, "Enter a category name").max(80) });
