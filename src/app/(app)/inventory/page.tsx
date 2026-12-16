import Link from "next/link";
import { Search } from "lucide-react";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { PAGE_SIZE, one, pageNum, safeSearch } from "@/lib/storage";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { EmptyState, LinkButton, PageHeader, Pagination, StockBadge } from "@/components/ui/misc";
import { loadBranches } from "./branches";

export const metadata = { title: "Stock" };
export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active } = await getAppContext(); const db = await createClient(); const biz = active.businessId;
  const { all, usable, selected } = await loadBranches(db, active, one(sp.branch));
  const q = safeSearch(one(sp.q) ?? ""); const st = ["low", "out", "ok"].includes(one(sp.status) ?? "") ? one(sp.status)! : ""; const page = pageNum(one(sp.page));
  const canAdjust = can(active.permissions, "inventory.adjust"); const canValue = can(active.permissions, "finance.view");
  if (!selected) return <EmptyState title="No branch available">Ask the business owner to add a branch in Settings.</EmptyState>;

  const base = () => db.from("stock_levels").select("variant_id, product_id, product_name, variant_name, sku, barcode, quantity, reorder_level, effective_reorder_level, status, track_stock", { count: "exact" })
    .eq("business_id", biz).eq("branch_id", selected.id).eq("track_stock", true);
  let query = base(); if (st) query = query.eq("status", st);
  if (q) query = query.or(`product_name.ilike.%${q}%,variant_name.ilike.%${q}%,sku.ilike.%${q}%,barcode.ilike.%${q}%`);
  const [{ data: rows, count, error }, low, out, total, valuation] = await Promise.all([
    query.order("product_name").order("variant_name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    db.from("stock_levels").select("variant_id", { count: "exact", head: true }).eq("business_id", biz).eq("branch_id", selected.id).eq("status", "low"),
    db.from("stock_levels").select("variant_id", { count: "exact", head: true }).eq("business_id", biz).eq("branch_id", selected.id).eq("status", "out"),
    db.from("stock_levels").select("variant_id", { count: "exact", head: true }).eq("business_id", biz).eq("branch_id", selected.id).eq("track_stock", true),
    canValue ? db.rpc("inventory_valuation", { p_business: biz, p_branch: selected.id }) : Promise.resolve({ data: null }),
  ]);
  if (error) throw new Error("Could not load stock");
  const val = valuation.data as { cost_value: number; retail_value: number; units: number } | null; const money = (n: number) => formatMoney(n, active.business.currency);
  const stats = [{ label: "Tracked items", value: String(total.count ?? 0) }, { label: "Running low", value: String(low.count ?? 0), tone: (low.count ?? 0) > 0 ? "text-warn" : "" },
    { label: "Out of stock", value: String(out.count ?? 0), tone: (out.count ?? 0) > 0 ? "text-bad" : "" },
    ...(val ? [{ label: "Stock value (cost)", value: money(val.cost_value) }] : [])];
  const params = { branch: selected.id, q: q || undefined, status: st || undefined };
  return (
    <div className="space-y-6">
      <PageHeader title="Stock" subtitle={`Quantities at ${selected.name}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{stats.map((s) => <Card key={s.label} className="p-4"><p className="text-sm font-semibold text-ink-2">{s.label}</p><p className={`mt-1 text-2xl font-extrabold ${s.tone ?? ""}`}>{s.value}</p></Card>)}</div>
      {val && <p className="-mt-3 text-sm text-ink-3">Retail value {money(val.retail_value)} · {Number(val.units)} units on hand at this branch.</p>}
      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-[1fr_11rem_10rem_auto]">
        <div className="relative"><Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-ink-3" aria-hidden /><Input name="q" defaultValue={q} placeholder="Search name, SKU or barcode" aria-label="Search stock" className="pl-11" /></div>
        <Select name="branch" defaultValue={selected.id} aria-label="Branch" disabled={usable.length < 2}>{usable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select name="status" defaultValue={st} aria-label="Stock status"><option value="">All stock</option><option value="low">Low</option><option value="out">Out of stock</option><option value="ok">In stock</option></Select>
        <Button type="submit">Filter</Button>
        {usable.length < 2 && <input type="hidden" name="branch" value={selected.id} />}
      </form>
      {!rows?.length ? <EmptyState title={q || st ? "No items match" : "No tracked items yet"} action={!q && !st && can(active.permissions, "products.manage") ? <LinkButton href="/products/new">Add a product</LinkButton> : undefined}>
        {q || st ? "Try a different search or filter." : "Products with stock tracking turned on appear here."}</EmptyState> : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {rows.map((r) => (
            <div key={r.variant_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.product_name}{r.variant_name !== "Default" ? ` · ${r.variant_name}` : ""}</p>
                <p className="truncate text-sm text-ink-3">{[r.sku, r.barcode].filter(Boolean).join(" · ") || "No SKU"} · reorder at {Number(r.effective_reorder_level)}{r.reorder_level === null ? " (default)" : ""}</p></div>
              <div className="flex items-center gap-3"><span className="min-w-14 text-right text-xl font-extrabold">{Number(r.quantity)}</span><StockBadge status={r.status} /></div>
              {canAdjust && <div className="flex w-full gap-2 sm:w-auto">
                <LinkButton variant="outline" className="h-10 flex-1 sm:flex-none" href={`/inventory/adjust?branch=${selected.id}&variant=${r.variant_id}`}>Adjust</LinkButton>
                {all.length > 1 && <LinkButton variant="ghost" className="h-10 flex-1 sm:flex-none" href={`/inventory/transfer?from=${selected.id}&variant=${r.variant_id}`}>Transfer</LinkButton>}</div>}
            </div>))}
        </Card>)}
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} params={params} basePath="/inventory" />
      <p className="text-xs text-ink-3">Goods received from suppliers will be added here when purchasing arrives. <Link href="/inventory/history" className="font-semibold text-brand">See every movement</Link></p>
    </div>
  );
}
