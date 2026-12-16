import Link from "next/link";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { PRESETS, resolveRange } from "@/lib/dates";
import { Alert, Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, LinkButton, PageHeader } from "@/components/ui/misc";
import { BarChart } from "@/components/charts/bar-chart";

export const metadata = { title: "Home" };
type Summary = {
  currency: "LSL" | "ZAR"; group: "day" | "week" | "month";
  totals: { sales: number; transactions: number; average: number; tax: number; discounts: number; cogs: number | null; gross_profit: number | null; expenses: number | null; net_profit: number | null };
  series: { day: string; revenue: number; transactions: number }[]; payments: { method: string; amount: number }[];
  top_products: { name: string; quantity: number; revenue: number }[];
  low_stock: { product_name: string; variant_name: string; branch_name: string; quantity: number; status: string }[];
  stock_counts: { low: number; out: number }; recent: { receipt_number: string; total: number; completed_at: string; is_test: boolean }[];
};
const METHODS: Record<string, string> = { cash: "Cash", card: "Card", mobile_money: "Mobile money", bank_transfer: "Bank transfer", customer_credit: "Customer credit", voucher: "Voucher" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active, fullName } = await getAppContext(); const db = await createClient(); const id = active.businessId;
  const greeting = fullName ? `Hello, ${fullName.split(" ")[0]}` : "Hello";
  if (!can(active.permissions, "reports.view")) {
    return <div className="space-y-6"><PageHeader title={greeting} subtitle={active.business.name} />
      <Alert tone="info">The sales dashboard is available to roles with report access. The checkout screen for {active.roleName.toLowerCase()}s arrives in a later phase.</Alert></div>;
  }
  const { data: branches } = await db.from("branches").select("id, name").eq("business_id", id).order("created_at");
  const { data: biz } = await db.from("businesses").select("timezone").eq("id", id).single();
  const tz = biz?.timezone ?? "Africa/Maseru";
  const range = resolveRange(one(sp.range), tz, one(sp.from), one(sp.to));
  const branchParam = one(sp.branch); const branchId = branches?.some((b) => b.id === branchParam) ? branchParam! : null;
  const includeTest = one(sp.test) === "1";
  const { data, error } = await db.rpc("dashboard_summary", { p_business: id, p_branch: branchId, p_from: range.from, p_to: range.to, p_group: range.group, p_include_test: includeTest });
  if (error || !data) throw new Error("Could not load the dashboard");
  const { count: syncIssues } = await db.from("synchronization_records").select("id", { count: "exact", head: true }).eq("business_id", id).eq("status", "conflict").is("reviewed_at", null);
  const s = data as Summary; const m = (n: number) => formatMoney(n, s.currency);
  const fmtDay = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...(s.group === "month" ? { month: "short", year: "2-digit", day: undefined } : {}) }).format(new Date(`${d}T00:00:00Z`));
  const kpis = [
    { label: "Sales", value: m(s.totals.sales), note: `${s.totals.transactions} transaction${s.totals.transactions === 1 ? "" : "s"}` },
    { label: "Average sale", value: m(s.totals.average), note: s.totals.discounts ? `${m(s.totals.discounts)} in discounts` : "No discounts given" },
    { label: "Tax collected", value: m(s.totals.tax), note: "Included in sales" },
    ...(s.totals.gross_profit !== null ? [
      { label: "Gross profit", value: m(s.totals.gross_profit), note: `Cost of goods ${m(s.totals.cogs ?? 0)}` },
      { label: "Expenses", value: m(s.totals.expenses ?? 0), note: "Approved only" },
      { label: "Net profit (estimate)", value: m(s.totals.net_profit ?? 0), note: "Gross profit minus expenses", negative: (s.totals.net_profit ?? 0) < 0 }] : []),
  ];
  const payTotal = s.payments.reduce((a, p) => a + p.amount, 0) || 1;
  const noSales = s.totals.transactions === 0;
  return (
    <div className="space-y-6">
      <PageHeader title={greeting} subtitle={`${active.business.name} · ${range.from === range.to ? range.from : `${range.from} to ${range.to}`}`} />
      {(syncIssues ?? 0) > 0 && <Alert tone="warn">{syncIssues} offline sale{syncIssues === 1 ? "" : "s"} need{syncIssues === 1 ? "s" : ""} a manager&apos;s review (stock or price differences). <Link href="/sync-issues" className="font-bold underline">Review now</Link></Alert>}
      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
        <label className="space-y-1 text-sm font-semibold">Period
          <Select name="range" defaultValue={range.preset}>{PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></label>
        <label className="space-y-1 text-sm font-semibold">From <input type="date" name="from" defaultValue={range.from} max={range.to} className="h-12 w-full rounded-control border border-line bg-surface px-3 font-normal" /></label>
        <label className="space-y-1 text-sm font-semibold">To <input type="date" name="to" defaultValue={range.to} className="h-12 w-full rounded-control border border-line bg-surface px-3 font-normal" /></label>
        <label className="space-y-1 text-sm font-semibold">Branch
          <Select name="branch" defaultValue={branchId ?? ""}><option value="">All branches</option>{branches?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></label>
        <Button type="submit" className="sm:col-span-2 lg:col-span-1">Apply</Button>
        <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2 lg:col-span-5"><input type="checkbox" name="test" value="1" defaultChecked={includeTest} className="h-4 w-4" /> Include test-mode sales (not real money)</label>
        <p className="text-xs text-ink-3 sm:col-span-2 lg:col-span-5">The From and To dates apply when the period is set to Custom range.</p>
      </form>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {kpis.map((k) => (
          <Card key={k.label} className="p-4 sm:p-5">
            <p className="text-sm font-semibold text-ink-2">{k.label}</p>
            <p className={`mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl ${"negative" in k && k.negative ? "text-bad" : ""}`}>{k.value}</p>
            <p className="mt-1 text-xs text-ink-3">{k.note}</p>
          </Card>))}
      </div>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Sales by {s.group}</h2>
        <BarChart ariaLabel={`Sales by ${s.group}`} data={s.series.map((p) => ({ label: fmtDay(p.day), value: p.revenue, display: m(p.revenue),
          detail: `${s.group === "week" ? "Week of " : ""}${fmtDay(p.day)} (${p.transactions} sale${p.transactions === 1 ? "" : "s"})` }))} />
        {noSales && <p className="text-sm text-ink-3">No completed sales in this period yet. Sales appear here as soon as the checkout records them.</p>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3"><h2 className="text-lg font-bold">Payment methods</h2>
          {s.payments.length === 0 ? <p className="text-sm text-ink-3">No payments recorded in this period.</p> :
            <ul className="space-y-3">{s.payments.map((p) => (
              <li key={p.method}><div className="flex justify-between text-sm"><span className="font-semibold">{METHODS[p.method] ?? p.method}</span><span>{m(p.amount)} · {Math.round((p.amount / payTotal) * 100)}%</span></div>
                <div className="mt-1 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-brand" style={{ width: `${(p.amount / payTotal) * 100}%` }} /></div></li>))}</ul>}
        </Card>
        <Card className="space-y-3"><h2 className="text-lg font-bold">Best sellers</h2>
          {s.top_products.length === 0 ? <p className="text-sm text-ink-3">Best-selling products show here once you have sales.</p> :
            <ol className="divide-y divide-line">{s.top_products.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0 truncate font-semibold">{p.name}</span><span className="shrink-0 text-sm text-ink-2">{Number(p.quantity)} sold · {m(p.revenue)}</span></li>))}</ol>}
        </Card>
        <Card className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Stock needing attention</h2>
            <Link href="/inventory?status=low" className="text-sm font-semibold text-brand">Open stock</Link></div>
          {s.low_stock.length === 0 ? <p className="text-sm text-ink-3">Nothing is low or out of stock.</p> : <>
            <p className="text-sm text-ink-2">{s.stock_counts.out} out of stock · {s.stock_counts.low} running low</p>
            <ul className="divide-y divide-line">{s.low_stock.map((l, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0"><span className="block truncate font-semibold">{l.product_name}{l.variant_name !== "Default" ? ` · ${l.variant_name}` : ""}</span><span className="text-xs text-ink-3">{l.branch_name}</span></span>
                <span className="flex shrink-0 items-center gap-2"><span className="text-sm">{Number(l.quantity)}</span><Badge tone={l.status === "out" ? "bad" : "warn"}>{l.status === "out" ? "Out" : "Low"}</Badge></span></li>))}</ul></>}
        </Card>
        <Card className="space-y-3"><h2 className="text-lg font-bold">Recent transactions</h2>
          {s.recent.length === 0 ? <p className="text-sm text-ink-3">No transactions in this period.</p> :
            <ul className="divide-y divide-line">{s.recent.map((r) => (
              <li key={r.receipt_number} className="flex items-center justify-between gap-3 py-2.5"><span><span className="font-semibold">{r.receipt_number}</span>{r.is_test && <Badge className="ml-2">Test</Badge>}
                <span className="block text-xs text-ink-3">{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(new Date(r.completed_at))}</span></span><span className="font-semibold">{m(r.total)}</span></li>))}</ul>}
        </Card>
      </div>

      {s.totals.gross_profit === null && <p className="text-xs text-ink-3">Profit and expense figures are visible to roles with finance access.</p>}
      {noSales && can(active.permissions, "products.manage") && (
        <EmptyState title="Get your catalogue ready" action={<LinkButton href="/products/new">Add your first product</LinkButton>}>Add products and opening stock now, so you are ready to sell as soon as the checkout screen is available.</EmptyState>)}
    </div>
  );
}
