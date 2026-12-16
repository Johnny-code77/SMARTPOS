"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAppContext } from "@/lib/session";
import { can } from "@/lib/permissions";
import { fail, invalid, type ActionResult } from "@/lib/action";
import { friendlyDbError } from "@/lib/db-errors";
import { adjustSchema, reorderSchema, stocktakeSchema, transferSchema } from "@/lib/validators/inventory";

async function guard() {
  const ctx = await getAppContext();
  return can(ctx.active.permissions, "inventory.adjust") ? ctx : null;
}
const DENIED = "You do not have permission to change stock. Ask a manager.";
const done = () => { revalidatePath("/inventory", "layout"); revalidatePath("/"); };

export async function adjustStock(input: unknown): Promise<ActionResult<{ newQuantity: number }>> {
  const ctx = await guard(); if (!ctx) return fail(DENIED);
  const p = adjustSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  const note = v.reason === "Other" ? v.note! : v.note ? `${v.reason}: ${v.note}` : v.reason;
  const db = await createClient(); const biz = ctx.active.businessId;
  if (v.mode === "set") {
    const { error } = await db.rpc("apply_stocktake", { p_business: biz, p_branch: v.branchId, p_counts: [{ variant_id: v.variantId, counted: v.quantity }], p_note: note });
    if (error) return fail(friendlyDbError(error, "Could not set the stock count."));
    done(); return { ok: true, newQuantity: v.quantity };
  }
  const { data, error } = await db.rpc("adjust_stock", { p_business: biz, p_branch: v.branchId, p_variant: v.variantId, p_delta: v.mode === "add" ? v.quantity : -v.quantity, p_note: note });
  if (error) return fail(friendlyDbError(error, "Could not adjust the stock."));
  done(); return { ok: true, newQuantity: Number(data) };
}

export async function transferStock(input: unknown): Promise<ActionResult> {
  const ctx = await guard(); if (!ctx) return fail(DENIED);
  const p = transferSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  const { error } = await (await createClient()).rpc("transfer_stock", { p_business: ctx.active.businessId, p_from: v.fromBranchId, p_to: v.toBranchId, p_variant: v.variantId, p_qty: v.quantity, p_note: v.note ?? null });
  if (error) return fail(friendlyDbError(error, "Could not transfer the stock."));
  done(); return { ok: true };
}

export async function runStocktake(input: unknown): Promise<ActionResult<{ counted: number; changed: number }>> {
  const ctx = await guard(); if (!ctx) return fail(DENIED);
  const p = stocktakeSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  const { data, error } = await (await createClient()).rpc("apply_stocktake", { p_business: ctx.active.businessId, p_branch: v.branchId,
    p_counts: v.counts.map((c) => ({ variant_id: c.variantId, counted: c.counted })), p_note: v.note ?? null });
  if (error) return fail(friendlyDbError(error, "Could not save the stocktake."));
  const r = data as { counted: number; changed: number }; done(); return { ok: true, counted: r.counted, changed: r.changed };
}

export async function setReorderLevel(input: unknown): Promise<ActionResult> {
  const ctx = await guard(); if (!ctx) return fail(DENIED);
  const p = reorderSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  const { error } = await (await createClient()).rpc("set_reorder_level", { p_business: ctx.active.businessId, p_branch: v.branchId, p_variant: v.variantId, p_level: v.level });
  if (error) return fail(friendlyDbError(error, "Could not save the reorder level."));
  done(); return { ok: true };
}
