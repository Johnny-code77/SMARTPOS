import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { LinkButton, PageHeader } from "@/components/ui/misc";
import { CategoryManager } from "./manager";

export const metadata = { title: "Categories" };
export default async function CategoriesPage() {
  const { active } = await getAppContext();
  if (!can(active.permissions, "products.manage")) redirect("/products");
  const db = await createClient();
  const [{ data: cats }, { data: prods }] = await Promise.all([
    db.from("product_categories").select("id, name, archived_at").eq("business_id", active.businessId).order("name"),
    db.from("products").select("category_id").eq("business_id", active.businessId).is("archived_at", null),
  ]);
  const counts = new Map<string, number>(); (prods ?? []).forEach((p) => p.category_id && counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1));
  return (
    <div className="space-y-6">
      <PageHeader title="Categories" subtitle="Group products so they are easy to find at the till." actions={<LinkButton variant="outline" href="/products">Back to products</LinkButton>} />
      <CategoryManager categories={(cats ?? []).map((c) => ({ id: c.id, name: c.name, archived: !!c.archived_at, products: counts.get(c.id) ?? 0 }))} />
    </div>
  );
}
