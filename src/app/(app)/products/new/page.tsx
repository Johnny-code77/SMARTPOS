import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui/misc";
import { loadProductFormOptions } from "../options";
import { ProductForm } from "../product-form";

export const metadata = { title: "Add product" };
export default async function NewProductPage() {
  const { active } = await getAppContext();
  if (!can(active.permissions, "products.manage")) redirect("/products");
  const opts = await loadProductFormOptions(await createClient(), active);
  return <div className="space-y-6"><PageHeader title="Add product" /><ProductForm {...opts} /></div>;
}
