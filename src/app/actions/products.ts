"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAppContext } from "@/lib/session";
import { can } from "@/lib/permissions";
import { fail, invalid, type ActionResult } from "@/lib/action";
import { friendlyDbError } from "@/lib/db-errors";
import { categorySchema, productSaveSchema } from "@/lib/validators/product";

const DENIED = "You do not have permission to manage products. Ask the business owner.";

export async function saveProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await getAppContext();
  if (!can(ctx.active.permissions, "products.manage")) return fail(DENIED);
  const parsed = productSaveSchema.safeParse(input); if (!parsed.success) return invalid(parsed.error); const v = parsed.data;
  const { data, error } = await (await createClient()).rpc("save_product", {
    p_business: ctx.active.businessId, p_product: v.id ?? null, p_name: v.name, p_category: v.categoryId, p_description: v.description,
    p_tax_key: v.taxKey, p_track_stock: v.trackStock, p_image_path: v.imagePath, p_branch: v.branchId,
    p_variants: v.variants.map((x) => ({
      id: x.id, name: x.name, sku: x.sku, barcode: x.barcode, price: x.price, wholesale_price: x.wholesalePrice,
      ...(x.costPrice !== undefined ? { cost_price: x.costPrice } : {}),
      ...(!x.id && x.openingQty ? { opening_qty: x.openingQty } : {}), archived: x.archived ?? false })),
  });
  if (error || !data) return fail(error ? friendlyDbError(error, "Could not save the product. Try again.") : "Could not save the product.");
  revalidatePath("/products"); revalidatePath("/inventory"); revalidatePath("/");
  return { ok: true, id: data as string };
}

async function updateOne(table: "products" | "product_categories", id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!can(ctx.active.permissions, "products.manage")) return fail(DENIED);
  const { error, count } = await (await createClient()).from(table).update(patch, { count: "exact" }).eq("id", id).eq("business_id", ctx.active.businessId);
  if (error) return fail(friendlyDbError(error, "Could not save the change."));
  if (!count) return fail("That item was not found, or you do not have permission to change it.");
  revalidatePath("/products"); revalidatePath("/inventory"); revalidatePath("/");
  return { ok: true };
}
export async function setProductArchived(id: string, archived: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Invalid product.");
  return updateOne("products", id, { archived_at: archived ? new Date().toISOString() : null });
}
export async function createCategory(input: unknown): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!can(ctx.active.permissions, "products.manage")) return fail(DENIED);
  const p = categorySchema.safeParse(input); if (!p.success) return invalid(p.error);
  const { error } = await (await createClient()).from("product_categories").insert({ business_id: ctx.active.businessId, name: p.data.name });
  if (error) return fail(error.code === "23505" ? "A category with that name already exists." : friendlyDbError(error, "Could not add the category."));
  revalidatePath("/products", "layout"); return { ok: true };
}
export async function renameCategory(id: string, input: unknown): Promise<ActionResult> {
  const p = categorySchema.safeParse(input); if (!p.success) return invalid(p.error);
  const r = await updateOne("product_categories", id, { name: p.data.name });
  return !r.ok && /already in use/.test(r.error) ? fail("A category with that name already exists.") : r;
}
export async function setCategoryArchived(id: string, archived: boolean) {
  return updateOne("product_categories", id, { archived_at: archived ? new Date().toISOString() : null });
}
