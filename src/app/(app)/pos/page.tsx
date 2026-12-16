import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { imageUrl, one } from "@/lib/storage";
import { EmptyState } from "@/components/ui/misc";
import { loadBranches } from "../inventory/branches";
import { PosScreen, type CatalogItem } from "./pos-screen";

export const metadata = { title: "Checkout" };
export default async function PosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active, userId } = await getAppContext();
  if (!can(active.permissions, "sales.create")) redirect("/");
  const db = await createClient(); const biz = active.businessId; const { usable, selected } = await loadBranches(db, active, one(sp.branch));
  if (!selected) return <EmptyState title="No branch available">Ask the business owner to add a branch in Settings.</EmptyState>;
  const [levels, prods, cats, custs, settings, terms] = await Promise.all([
    db.from("stock_levels").select("variant_id, product_id, product_name, variant_name, sku, barcode, price, quantity, track_stock, status, category_id").eq("business_id", biz).eq("branch_id", selected.id).order("product_name").limit(1500),
    db.from("products").select("id, image_path, tax_key").eq("business_id", biz).is("archived_at", null).limit(1500),
    db.from("product_categories").select("id, name").eq("business_id", biz).is("archived_at", null).order("name"),
    db.from("customers").select("id, name, phone, discount_percent, credit_limit, balance").eq("business_id", biz).is("archived_at", null).order("name").limit(500),
    db.from("business_settings").select("prices_include_tax, tax_rates, payment_mode").eq("business_id", biz).single(),
    db.from("terminals").select("id, name").eq("business_id", biz).eq("branch_id", selected.id).eq("is_active", true).order("created_at").limit(1),
  ]);
  if (levels.error || settings.error || !settings.data) throw new Error("Could not load the checkout");
  const rates = (settings.data.tax_rates ?? []) as { key: string; rate: number }[]; const pmap = new Map((prods.data ?? []).map((p) => [p.id, p]));
  const items: CatalogItem[] = (levels.data ?? []).filter((l) => pmap.has(l.product_id)).map((l) => {
    const p = pmap.get(l.product_id)!; return { id: l.variant_id, name: l.product_name, variant: l.variant_name === "Default" ? "" : l.variant_name, sku: l.sku, barcode: l.barcode, price: Number(l.price),
      stock: l.track_stock ? Number(l.quantity) : null, status: l.status, categoryId: l.category_id, image: imageUrl(db, "product-images", p.image_path), taxRate: rates.find((r) => r.key === p.tax_key)?.rate ?? 0 };
  });
  return <PosScreen userId={userId} businessId={biz} currency={active.business.currency} branchId={selected.id} branches={usable} terminalId={terms.data?.[0]?.id ?? null} items={items} categories={cats.data ?? []}
    customers={custs.data ?? []} pricesIncludeTax={settings.data.prices_include_tax} testMode={settings.data.payment_mode === "test"}
    taxRates={rates as { key: string; name?: string; rate: number }[]} canDiscount={can(active.permissions, "sales.discount")} canCustom={can(active.permissions, "sales.custom_item")} canAddCustomer={can(active.permissions, "customers.manage")} />;
}
