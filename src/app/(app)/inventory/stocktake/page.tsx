import { redirect } from "next/navigation";
import { Search } from "lucide-react";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { one, safeSearch } from "@/lib/storage";
import { Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { loadBranches } from "../branches";
import { StocktakeForm } from "./form";

export const metadata = { title: "Stocktake" };
const LIMIT = 300;
export default async function StocktakePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active } = await getAppContext();
  if (!can(active.permissions, "inventory.adjust")) redirect("/inventory");
  const db = await createClient(); const { usable, selected } = await loadBranches(db, active, one(sp.branch)); const q = safeSearch(one(sp.q) ?? "");
  const category = /^[0-9a-f-]{36}$/i.test(one(sp.category) ?? "") ? one(sp.category)! : "";
  if (!selected) return <EmptyState title="No branch available">Add a branch in Settings first.</EmptyState>;
  const { data: cats } = await db.from("product_categories").select("id, name").eq("business_id", active.businessId).is("archived_at", null).order("name");
  let query = db.from("stock_levels").select("variant_id, product_name, variant_name, sku, quantity", { count: "exact" }).eq("business_id", active.businessId).eq("branch_id", selected.id).eq("track_stock", true);
  if (category) query = query.eq("category_id", category);
  if (q) query = query.or(`product_name.ilike.%${q}%,variant_name.ilike.%${q}%,sku.ilike.%${q}%,barcode.ilike.%${q}%`);
  const { data: rows, count } = await query.order("product_name").order("variant_name").limit(LIMIT);
  return (
    <div className="space-y-6">
      <PageHeader title="Stocktake" subtitle="Count what is on the shelves. Only the items you enter are changed, and every difference is recorded." />
      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-[11rem_11rem_1fr_auto]">
        <Select name="branch" defaultValue={selected.id} aria-label="Branch" disabled={usable.length < 2}>{usable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select name="category" defaultValue={category} aria-label="Category"><option value="">All categories</option>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <div className="relative"><Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-ink-3" aria-hidden /><Input name="q" defaultValue={q} placeholder="Search items to count" aria-label="Search items" className="pl-11" /></div>
        <Button type="submit">Show items</Button>{usable.length < 2 && <input type="hidden" name="branch" value={selected.id} />}
      </form>
      {!rows?.length ? <EmptyState title="No items to count">Nothing matches. Products with stock tracking on appear here.</EmptyState> : <>
        {(count ?? 0) > LIMIT && <p className="text-sm text-warn">Showing the first {LIMIT} of {count} items. Filter by category or search to count the rest.</p>}
        <StocktakeForm key={`${selected.id}-${category}-${q}`} branchId={selected.id} rows={rows.map((r) => ({ id: r.variant_id, name: `${r.product_name}${r.variant_name !== "Default" ? ` · ${r.variant_name}` : ""}`, sku: r.sku, expected: Number(r.quantity) }))} /></>}
    </div>
  );
}
