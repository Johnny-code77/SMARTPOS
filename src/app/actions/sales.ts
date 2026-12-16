"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAppContext } from "@/lib/session";
import { can } from "@/lib/permissions";
import { fail, invalid, type ActionResult } from "@/lib/action";
import { friendlyDbError } from "@/lib/db-errors";
import { customerSchema, saleSchema } from "@/lib/validators/sales";

export type SaleResult = { saleId: string; receiptNumber: string; total: number; taxTotal: number; amountPaid: number; change: number; balanceDue: number; stockConflict: boolean; priceMismatch: boolean; isTest: boolean; duplicate: boolean };
// Database errors our own SQL raises on purpose (validation, permission, duplicates): retrying the same sale will never succeed.
const PERMANENT = new Set(["22023", "P0001", "P0002", "42501", "23505", "23503", "23514"]);

/** The browser sends ids and quantities only. Prices, tax, discounts' limits, stock and payment rules are enforced in the database.
 *  Also used by the offline queue (offlineCreatedAt set): it must never redirect, so a signed-out session is reported as retryable. */
export async function completeSale(input: unknown): Promise<ActionResult<{ sale: SaleResult }>> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Your session has expired. Sign in again; this sale is safe and will be sent then.", true);
  const parsed = saleSchema.safeParse(input); if (!parsed.success) return invalid(parsed.error); const v = parsed.data;
  const ctx = await getAppContext(); const m = ctx.memberships.find((x) => x.businessId === v.businessId); // the business the sale was rung up in
  if (!m) return fail("You no longer have access to the business this sale belongs to.");
  if (!can(m.permissions, "sales.create")) return fail("You do not have permission to make sales.");
  const offline = !!v.offlineCreatedAt;
  const body = { client_sale_id: v.clientSaleId, branch_id: v.branchId, terminal_id: v.terminalId, customer_id: v.customerId, notes: v.notes ?? null,
    lines: v.lines.map((l) => ({ variant_id: l.variantId, quantity: l.quantity, discount: l.discount })),
    custom: v.custom.map((c) => ({ name: c.name, unit_price: c.unitPrice, quantity: c.quantity, tax_key: c.taxKey })),
    payments: v.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference ?? null })),
    ...(offline ? { offline_created_at: v.offlineCreatedAt, expected_total: v.expectedTotal ?? null } : {}) };
  const { data, error } = await supabase.rpc(offline ? "sync_offline_sale" : "complete_sale", { p_business: v.businessId, p: body });
  if (error || !data) {
    if (!error) return fail("The sale could not be recorded.", true);
    return fail(friendlyDbError(error, "The sale could not be recorded. Nothing was charged. Try again."), !PERMANENT.has(error.code ?? ""));
  }
  const r = data as Record<string, unknown>; revalidatePath("/inventory", "layout"); revalidatePath("/");
  return { ok: true, sale: { saleId: r.sale_id as string, receiptNumber: r.receipt_number as string, total: Number(r.total), taxTotal: Number(r.tax_total), amountPaid: Number(r.amount_paid),
    change: Number(r.change), balanceDue: Number(r.balance_due), stockConflict: !!r.stock_conflict, priceMismatch: !!r.price_mismatch, isTest: !!r.is_test, duplicate: !!r.duplicate } };
}

export async function reviewSyncRecord(id: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Invalid record.");
  const { error } = await (await createClient()).rpc("review_sync_record", { p_business: ctx.active.businessId, p_id: id });
  if (error) return fail(friendlyDbError(error, "Could not mark this as reviewed."));
  revalidatePath("/sync-issues"); revalidatePath("/"); return { ok: true };
}

export async function createCustomerQuick(input: unknown): Promise<ActionResult<{ customer: { id: string; name: string; phone: string | null; discount_percent: number; credit_limit: number; balance: number } }>> {
  const ctx = await getAppContext();
  if (!can(ctx.active.permissions, "customers.manage")) return fail("You do not have permission to add customers.");
  const p = customerSchema.safeParse(input); if (!p.success) return invalid(p.error);
  const { data, error } = await (await createClient()).from("customers").insert({ business_id: ctx.active.businessId, name: p.data.name, phone: p.data.phone })
    .select("id, name, phone, discount_percent, credit_limit, balance").single();
  if (error || !data) return fail(error?.code === "23505" ? "A customer with that phone number already exists." : "Could not add the customer.");
  return { ok: true, customer: data };
}
