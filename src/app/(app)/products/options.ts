import type { SupabaseClient } from "@supabase/supabase-js";
import type { Membership } from "@/lib/session";
import { can } from "@/lib/permissions";

/** Everything the product form needs besides the product itself. */
export async function loadProductFormOptions(db: SupabaseClient, active: Membership) {
  const biz = active.businessId;
  const [cats, settings, branches] = await Promise.all([
    db.from("product_categories").select("id, name").eq("business_id", biz).is("archived_at", null).order("name"),
    db.from("business_settings").select("tax_rates, default_tax_key").eq("business_id", biz).single(),
    db.from("branches").select("id, name").eq("business_id", biz).eq("is_active", true).order("created_at"),
  ]);
  const branchList = (branches.data ?? []).filter((b) => !active.branchId || b.id === active.branchId);
  return {
    businessId: biz, currency: active.business.currency,
    categories: (cats.data ?? []) as { id: string; name: string }[],
    taxRates: (settings.data?.tax_rates ?? []) as { key: string; name: string; rate: number }[],
    defaultTaxKey: (settings.data?.default_tax_key ?? null) as string | null,
    branches: branchList as { id: string; name: string }[],
    canSetOpeningStock: can(active.permissions, "inventory.adjust"),
  };
}
export type ProductFormOptions = Awaited<ReturnType<typeof loadProductFormOptions>>;
