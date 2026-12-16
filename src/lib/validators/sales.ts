import { z } from "zod";
const minor = z.number().int().min(0).max(99_999_999_999);
export const saleSchema = z.object({
  businessId: z.string().uuid(), clientSaleId: z.string().uuid(), offlineCreatedAt: z.string().datetime({ offset: true }).optional(), expectedTotal: minor.optional(), branchId: z.string().uuid(), terminalId: z.string().uuid().nullable(), customerId: z.string().uuid().nullable(),
  notes: z.string().trim().max(500).optional(),
  lines: z.array(z.object({ variantId: z.string().uuid(), quantity: z.number().gt(0).max(1_000_000), discount: minor.default(0) })).max(200),
  custom: z.array(z.object({ name: z.string().trim().min(1).max(120), unitPrice: minor, quantity: z.number().gt(0).max(1_000_000), taxKey: z.string().max(30).nullable() })).max(200),
  payments: z.array(z.object({ method: z.enum(["cash", "card", "mobile_money", "bank_transfer"]), amount: minor.min(1), reference: z.string().trim().max(100).optional() })).max(10),
}).refine((v) => v.lines.length + v.custom.length > 0, { message: "Add at least one item" });
export const customerSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name").max(160),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
});
