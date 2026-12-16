"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAppContext, getMemberships } from "@/lib/session";
import { can } from "@/lib/permissions";
import { branchSchema, onboardingSchema, profileSchema, taxSettingsSchema, terminalSchema } from "@/lib/validators/business";

import { fail, invalid, type ActionResult } from "@/lib/action";
import { friendlyDbError } from "@/lib/db-errors";
export type { ActionResult };

async function setActiveBusiness(id: string) {
  (await cookies()).set("active_business", id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

export async function createBusiness(input: unknown): Promise<ActionResult> {
  const parsed = onboardingSchema.safeParse(input); if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data; await getMemberships(); // ensures a signed-in user
  const taxRates = v.chargesTax ? [{ key: "standard", name: v.taxName!, rate: v.taxRate! }] : [];
  const { data, error } = await (await createClient()).rpc("register_business", {
    p_name: v.name, p_address: v.address, p_phone: v.phone, p_email: v.email, p_currency: v.currency,
    p_prices_include_tax: v.pricesIncludeTax, p_tax_rates: taxRates, p_default_tax_key: taxRates.length ? "standard" : null,
  });
  if (error || !data) return fail(/limit/i.test(error?.message ?? "") ? "This account has reached its business limit." : "We could not create the business. Try again.");
  await setActiveBusiness(data as string);
  return { ok: true };
}

export async function switchBusiness(businessId: string) {
  const { memberships } = await getMemberships();
  if (memberships.some((m) => m.businessId === businessId)) { await setActiveBusiness(businessId); revalidatePath("/", "layout"); }
}

/** Runs an update and confirms a row changed: RLS silently filters rows the user may not edit. */
async function guarded(perm: "settings.manage", run: (businessId: string, db: Awaited<ReturnType<typeof createClient>>) => Promise<{ error: { message: string; code?: string } | null; count: number }>, fallback: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!can(ctx.active.permissions, perm)) return fail("You do not have permission to change this. Ask the business owner.");
  const { error, count } = await run(ctx.active.businessId, await createClient());
  if (error) return fail(/duplicate key|already exists/i.test(error.message) ? "That name is already in use." : friendlyDbError(error, fallback));
  if (count === 0) return fail("You do not have permission to change this. Ask the business owner.");
  revalidatePath("/", "layout"); return { ok: true };
}

export async function updateProfile(input: unknown): Promise<ActionResult> {
  const p = profileSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  return guarded("settings.manage", async (id, db) => {
    const r = await db.from("businesses").update({ name: v.name, legal_name: v.legalName, address: v.address, phone: v.phone, email: v.email, tax_number: v.taxNumber }, { count: "exact" }).eq("id", id);
    return { error: r.error, count: r.count ?? 0 };
  }, "Could not save the business profile.");
}

export async function updateTaxSettings(input: unknown): Promise<ActionResult> {
  const p = taxSettingsSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  return guarded("settings.manage", async (id, db) => {
    const cur = await db.from("businesses").update({ currency: v.currency }, { count: "exact" }).eq("id", id);
    if (cur.error || !cur.count) return { error: cur.error, count: 0 };
    const r = await db.from("business_settings").update({ prices_include_tax: v.pricesIncludeTax, tax_rates: v.taxRates,
      default_tax_key: v.defaultTaxKey, allow_negative_stock: v.allowNegativeStock }, { count: "exact" }).eq("business_id", id);
    return { error: r.error, count: r.count ?? 0 };
  }, "Could not save currency and tax settings.");
}

export async function setLogoPath(path: string | null): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (path !== null && !new RegExp(`^${ctx.active.businessId}/[A-Za-z0-9._-]+$`).test(path)) return fail("Invalid logo path.");
  return guarded("settings.manage", async (id, db) => {
    const r = await db.from("businesses").update({ logo_path: path }, { count: "exact" }).eq("id", id);
    return { error: r.error, count: r.count ?? 0 };
  }, "Could not save the logo.");
}

export async function createBranch(input: unknown): Promise<ActionResult> {
  const p = branchSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  return guarded("settings.manage", async (id, db) => {
    const r = await db.from("branches").insert({ business_id: id, name: v.name, address: v.address, phone: v.phone });
    return { error: r.error, count: r.error ? 0 : 1 };
  }, "Could not add the branch.");
}

export async function createTerminal(input: unknown): Promise<ActionResult> {
  const p = terminalSchema.safeParse(input); if (!p.success) return invalid(p.error); const v = p.data;
  return guarded("settings.manage", async (id, db) => {
    const r = await db.from("terminals").insert({ business_id: id, branch_id: v.branchId, name: v.name });
    return { error: r.error, count: r.error ? 0 : 1 };
  }, "Could not add the terminal.");
}
