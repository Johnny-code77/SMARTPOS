import { notFound, redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { imageUrl } from "@/lib/storage";
import { PageHeader } from "@/components/ui/misc";
import { loadProductFormOptions } from "../options";
import { ArchiveButton, ProductForm, type ProductInitial } from "../product-form";

export const metadata = { title: "Edit product" };
export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { active } = await getAppContext();
  if (!can(active.permissions, "products.manage")) redirect("/products");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  const { data: p } = await db.from("products").select("id, name, description, category_id, tax_key, track_stock, image_path, archived_at").eq("id", id).eq("business_id", active.businessId).maybeSingle();
  if (!p) notFound();
  const [{ data: variants }, { data: costs }, opts] = await Promise.all([
    db.from("product_variants").select("id, name, sku, barcode, price, wholesale_price, archived_at").eq("product_id", id).order("created_at"),
    db.rpc("variant_costs", { p_business: active.businessId, p_product: id }),
    loadProductFormOptions(db, active),
  ]);
  const costMap = new Map((costs as { variant_id: string; cost_price: number }[] | null ?? []).map((c) => [c.variant_id, c.cost_price]));
  const initial: ProductInitial = {
    id: p.id, name: p.name, description: p.description ?? "", categoryId: p.category_id ?? "", taxKey: p.tax_key ?? "", trackStock: p.track_stock,
    imagePath: p.image_path, imageUrl: imageUrl(db, "product-images", p.image_path), archived: !!p.archived_at,
    variants: (variants ?? []).map((v) => ({ id: v.id, name: v.name, sku: v.sku ?? "", barcode: v.barcode ?? "", price: v.price, wholesale: v.wholesale_price, cost: costMap.get(v.id) ?? 0, archived: !!v.archived_at })),
  };
  return <div className="space-y-6"><PageHeader title={p.name} subtitle={p.archived_at ? "This product is archived and hidden from sales." : undefined} actions={<ArchiveButton id={p.id} archived={!!p.archived_at} />} /><ProductForm {...opts} initial={initial} /></div>;
}
