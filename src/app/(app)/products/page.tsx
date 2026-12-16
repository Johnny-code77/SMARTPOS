import Link from "next/link";
import { ImageOff, Plus, Search } from "lucide-react";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { PAGE_SIZE, imageUrl, one, pageNum, safeSearch } from "@/lib/storage";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, LinkButton, PageHeader, Pagination, StockBadge } from "@/components/ui/misc";

export const metadata = { title: "Products" };
type SP = Record<string, string | string[] | undefined>;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams; const { active } = await getAppContext(); const db = await createClient(); const biz = active.businessId;
  const q = safeSearch(one(sp.q) ?? ""); const category = one(sp.category) ?? ""; const status = one(sp.status) === "archived" ? "archived" : "active";
  const page = pageNum(one(sp.page)); const canManage = can(active.permissions, "products.manage");
  // No embedded selects: composite tenant FKs create two relationships between tables, which makes PostgREST embeds ambiguous.
  const { data: allCategories } = await db.from("product_categories").select("id, name, archived_at").eq("business_id", biz).order("name");
  const categories = (allCategories ?? []).filter((c) => !c.archived_at); const categoryName = new Map((allCategories ?? []).map((c) => [c.id, c.name]));

  let ids: string[] | null = null;
  if (q) {
    const { data } = await db.from("product_variants").select("product_id").eq("business_id", biz).or(`sku.ilike.%${q}%,barcode.ilike.%${q}%`).limit(200);
    ids = (data ?? []).map((r) => r.product_id);
  }
  let query = db.from("products").select("id, name, image_path, archived_at, track_stock, category_id", { count: "exact" })
    .eq("business_id", biz);
  query = status === "archived" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (category === "none") query = query.is("category_id", null); else if (/^[0-9a-f-]{36}$/i.test(category)) query = query.eq("category_id", category);
  if (q) query = query.or(ids?.length ? `name.ilike.%${q}%,id.in.(${ids.join(",")})` : `name.ilike.%${q}%`);
  const { data: products, count, error } = await query.order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw new Error("Could not load products");

  const pids = (products ?? []).map((p) => p.id);
  const { data: variantRows } = pids.length ? await db.from("product_variants").select("id, product_id, name, sku, price, archived_at").eq("business_id", biz).in("product_id", pids) : { data: [] };
  const variantsBy = new Map<string, NonNullable<typeof variantRows>>(); (variantRows ?? []).forEach((v) => variantsBy.set(v.product_id, [...(variantsBy.get(v.product_id) ?? []), v]));
  const { data: levels } = pids.length ? await db.from("stock_levels").select("product_id, quantity, status").eq("business_id", biz).in("product_id", pids) : { data: [] };
  const stock = new Map<string, { qty: number; worst: string }>();
  for (const l of levels ?? []) {
    const cur = stock.get(l.product_id) ?? { qty: 0, worst: "ok" }; cur.qty += Number(l.quantity);
    if (l.status === "out" || (l.status === "low" && cur.worst !== "out")) cur.worst = l.status; stock.set(l.product_id, cur);
  }
  const money = (n: number) => formatMoney(n, active.business.currency);
  const filters = { q: q || undefined, category: category || undefined, status: status === "archived" ? "archived" : undefined };
  return (
    <div className="space-y-6">
      <PageHeader title="Products" subtitle={`${count ?? 0} ${status} product${count === 1 ? "" : "s"}`}
        actions={canManage ? <><LinkButton variant="outline" href="/products/categories">Categories</LinkButton><LinkButton href="/products/new"><Plus className="h-5 w-5" /> Add product</LinkButton></> : undefined} />
      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-[1fr_12rem_9rem_auto]">
        <div className="relative"><Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-ink-3" aria-hidden />
          <Input name="q" defaultValue={q} placeholder="Search name, SKU or barcode" aria-label="Search products" className="pl-11" /></div>
        <Select name="category" defaultValue={category} aria-label="Category"><option value="">All categories</option><option value="none">No category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select name="status" defaultValue={status} aria-label="Status"><option value="active">Active</option><option value="archived">Archived</option></Select>
        <Button type="submit">Filter</Button>
      </form>

      {!products?.length ? (
        <EmptyState title={q || category || status === "archived" ? "No products match" : "No products yet"}
          action={canManage && !q ? <LinkButton href="/products/new">Add your first product</LinkButton> : undefined}>
          {q || category ? "Try a different search or clear the filters." : status === "archived" ? "Archived products appear here." : "Products you add will show up here with their prices and stock."}</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => {
            const vs = (variantsBy.get(p.id) ?? []).filter((v) => !v.archived_at); const prices = vs.map((v) => v.price);
            const lo = Math.min(...prices), hi = Math.max(...prices); const st = stock.get(p.id); const img = imageUrl(db, "product-images", p.image_path);
            const cat = p.category_id ? { name: categoryName.get(p.category_id) ?? "" } : null;
            return (
              <li key={p.id}><Link href={`/products/${p.id}`} className="block h-full rounded-card focus-visible:outline-offset-4">
                <Card className="flex h-full gap-4 p-4 transition-colors hover:bg-surface-2">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {img ? <img src={img} alt="" className="h-full w-full object-cover" loading="lazy" /> : <ImageOff className="h-6 w-6 text-ink-3" aria-hidden />}</div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate font-bold">{p.name}</p>
                    <p className="truncate text-sm text-ink-2">{cat?.name ?? "No category"}{vs.length > 1 ? ` · ${vs.length} variants` : vs[0]?.sku ? ` · ${vs[0].sku}` : ""}</p>
                    <p className="font-extrabold">{prices.length ? (lo === hi ? money(lo) : `${money(lo)} – ${money(hi)}`) : "No active variants"}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {p.archived_at ? <Badge>Archived</Badge> : p.track_stock ? <><StockBadge status={st?.worst ?? "out"} /><span className="text-sm text-ink-2">{st ? Number(st.qty.toFixed(3)) : 0} on hand</span></> : <StockBadge status="untracked" />}
                    </div></div>
                </Card></Link></li>);
          })}
        </ul>)}
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} params={filters} basePath="/products" />
    </div>
  );
}
