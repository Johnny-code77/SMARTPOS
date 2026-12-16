import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, PageHeader } from "@/components/ui/misc";
import { ReviewButton } from "./review-button";

export const metadata = { title: "Sync issues" };
export default async function SyncIssuesPage() {
  const { active } = await getAppContext();
  if (!can(active.permissions, "inventory.adjust") && !can(active.permissions, "reports.view")) redirect("/");
  const db = await createClient(); const biz = active.businessId; const canReview = can(active.permissions, "inventory.adjust") || can(active.permissions, "sales.cancel");
  const { data: recs } = await db.from("synchronization_records").select("id, client_id, detail, received_at, reviewed_at").eq("business_id", biz).eq("status", "conflict").order("reviewed_at", { ascending: false, nullsFirst: true }).order("received_at", { ascending: false }).limit(100);
  const ids = (recs ?? []).map((r) => r.client_id);
  const { data: sales } = ids.length ? await db.from("sales").select("id, client_sale_id, receipt_number, total, currency, completed_at, branch_id, stock_conflict, is_test").eq("business_id", biz).in("client_sale_id", ids) : { data: [] };
  const byId = new Map((sales ?? []).map((s) => [s.client_sale_id, s])); const fmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="space-y-6">
      <PageHeader title="Sync issues" subtitle="Offline sales that needed a decision when they reached the server. Each one is already recorded; review the cause and mark it done." />
      {!recs?.length ? <EmptyState title="No sync issues">Offline sales that sold more than the system had, or at a different price, will be listed here.</EmptyState> : (
        <ul className="space-y-3">{recs.map((r) => { const s = byId.get(r.client_id); const d = (r.detail ?? {}) as { price_mismatch?: boolean; expected_total?: number; recorded_total?: number; offline?: boolean };
          return (<li key={r.id}><Card className="space-y-2 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold">{s?.receipt_number ?? "Sale"} {s && <span className="font-normal text-ink-3">· {formatMoney(s.total, s.currency)}</span>}{s?.is_test && <Badge className="ml-2">Test</Badge>}</p>
            {r.reviewed_at ? <Badge tone="ok">Reviewed</Badge> : <Badge tone="warn">Needs review</Badge>}</div>
            <p className="text-sm text-ink-3">Sold {s ? fmt.format(new Date(s.completed_at)) : ""} · synced {fmt.format(new Date(r.received_at))}</p>
            <ul className="list-disc pl-5 text-sm text-ink-2">{s?.stock_conflict && <li>Sold more than the system showed in stock. Stock is now negative: count the item and correct it from Stock → Adjust.</li>}
              {d.price_mismatch && <li>The till showed {formatMoney(d.expected_total ?? 0, s?.currency ?? "LSL")} but the server price was {formatMoney(d.recorded_total ?? 0, s?.currency ?? "LSL")}. The server price was recorded; check the customer paid correctly.</li>}</ul>
            {canReview && !r.reviewed_at && <ReviewButton id={r.id} />}</Card></li>); })}</ul>)}
    </div>
  );
}
