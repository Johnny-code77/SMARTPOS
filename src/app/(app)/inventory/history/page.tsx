import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { one, pageNum } from "@/lib/storage";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Pagination } from "@/components/ui/misc";
import { loadBranches } from "../branches";
import { isUuid } from "../lookup";

export const metadata = { title: "Stock history" };
const TYPES: Record<string, string> = { sale: "Sale", refund: "Refund", purchase_receipt: "Goods received", adjustment: "Adjustment", transfer_out: "Transfer out", transfer_in: "Transfer in", stocktake: "Stocktake", opening: "Opening stock", return_to_supplier: "Returned to supplier" };
const SIZE = 30;
export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active } = await getAppContext(); const db = await createClient(); const biz = active.businessId;
  const { all, usable } = await loadBranches(db, active); const branch = one(sp.branch); const type = one(sp.type); const page = pageNum(one(sp.page)); const variant = one(sp.variant);
  let query = db.from("stock_movements").select("id, branch_id, variant_id, movement_type, quantity_delta, quantity_after, note, created_by, created_at", { count: "exact" }).eq("business_id", biz);
  if (active.branchId) query = query.eq("branch_id", active.branchId); else if (isUuid(branch)) query = query.eq("branch_id", branch);
  if (type && TYPES[type]) query = query.eq("movement_type", type);
  if (isUuid(variant)) query = query.eq("variant_id", variant);
  const { data: moves, count, error } = await query.order("created_at", { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1);
  if (error) throw new Error("Could not load stock history");
  const vids = [...new Set((moves ?? []).map((m) => m.variant_id))]; const uids = [...new Set((moves ?? []).map((m) => m.created_by).filter(Boolean))] as string[];
  const [{ data: variants }, { data: users }] = await Promise.all([
    vids.length ? db.from("product_variants").select("id, name, product_id").in("id", vids) : Promise.resolve({ data: [] }),
    uids.length ? db.from("users").select("id, full_name").in("id", uids) : Promise.resolve({ data: [] }),
  ]);
  const pids = [...new Set((variants ?? []).map((v) => v.product_id))];
  const { data: products } = pids.length ? await db.from("products").select("id, name").in("id", pids) : { data: [] };
  const pname = new Map((products ?? []).map((p) => [p.id, p.name])); const vname = new Map((variants ?? []).map((v) => [v.id, `${pname.get(v.product_id) ?? "Item"}${v.name !== "Default" ? ` · ${v.name}` : ""}`]));
  const uname = new Map((users ?? []).map((u) => [u.id, u.full_name || "Staff member"])); const bname = new Map(all.map((b) => [b.id, b.name]));
  const { data: tzRow } = await db.from("businesses").select("timezone").eq("id", biz).single();
  const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tzRow?.timezone ?? "Africa/Maseru" });
  return (
    <div className="space-y-6">
      <PageHeader title="Movement history" subtitle="Every change to stock, newest first. Entries cannot be edited or deleted." />
      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_auto]">
        <Select name="branch" defaultValue={branch ?? ""} aria-label="Branch" disabled={usable.length < 2}><option value="">All branches</option>{usable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select name="type" defaultValue={type ?? ""} aria-label="Movement type"><option value="">All types</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Button type="submit">Filter</Button>{isUuid(variant) && <input type="hidden" name="variant" value={variant} />}
      </form>
      {!moves?.length ? <EmptyState title="No movements yet">Stock changes appear here as soon as you add opening stock, adjust, transfer or count.</EmptyState> : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {moves.map((m) => { const d = Number(m.quantity_delta); return (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{vname.get(m.variant_id) ?? "Item"}</p>
                <p className="text-sm text-ink-3">{fmt.format(new Date(m.created_at))} · {bname.get(m.branch_id) ?? "Branch"} · {m.created_by ? uname.get(m.created_by) ?? "Staff member" : "System"}</p>
                {m.note && <p className="text-sm text-ink-2">{m.note}</p>}</div>
              <div className="flex items-center gap-3"><Badge>{TYPES[m.movement_type] ?? m.movement_type}</Badge>
                <span className={`min-w-16 text-right text-lg font-extrabold ${d < 0 ? "text-bad" : "text-ok"}`}>{d > 0 ? "+" : ""}{d}</span>
                <span className="w-20 text-right text-sm text-ink-3">now {Number(m.quantity_after)}</span></div>
            </div>); })}
        </Card>)}
      <Pagination page={page} pageSize={SIZE} total={count ?? 0} params={{ branch: branch || undefined, type: type || undefined, variant: isUuid(variant) ? variant : undefined }} basePath="/inventory/history" />
    </div>
  );
}
