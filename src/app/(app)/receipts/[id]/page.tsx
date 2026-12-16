/* eslint-disable @next/next/no-img-element -- images are user-uploaded public URLs; next/image optimisation is not needed for them */
import { notFound } from "next/navigation";
import Link from "next/link";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { imageUrl, one } from "@/lib/storage";
import { PrintButton } from "./print-button";

export const metadata = { title: "Receipt" };
const METHOD: Record<string, string> = { cash: "Cash", card: "Card", mobile_money: "Mobile money", bank_transfer: "Bank transfer" };
const WIDTHS = [{ w: 58, l: "58 mm" }, { w: 80, l: "80 mm" }, { w: 210, l: "A4" }] as const;

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params; const sp = await searchParams; const { active } = await getAppContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound(); const db = await createClient(); const biz = active.businessId;
  const { data: sale } = await db.from("sales").select("id, receipt_number, status, currency, prices_include_tax, subtotal, discount_total, tax_total, total, amount_paid, balance_due, change_given, is_test, stock_conflict, completed_at, cashier_id, customer_id, branch_id, notes")
    .eq("id", id).eq("business_id", biz).maybeSingle();
  if (!sale) notFound();
  const [items, pays, settings, biz_, branch, cashier, cust] = await Promise.all([
    db.from("sale_items").select("id, name_snapshot, quantity, unit_price, discount, tax_rate, line_total").eq("sale_id", id).order("name_snapshot"),
    db.from("payments").select("id, method, amount, reference, is_test").eq("sale_id", id).order("created_at"),
    db.from("business_settings").select("receipt_footer, receipt_width_mm, tax_rates").eq("business_id", biz).single(),
    db.from("businesses").select("name, legal_name, address, phone, email, tax_number, logo_path, timezone").eq("id", biz).single(),
    db.from("branches").select("name, address, phone").eq("id", sale.branch_id).maybeSingle(),
    db.from("users").select("full_name").eq("id", sale.cashier_id).maybeSingle(),
    sale.customer_id ? db.from("customers").select("name").eq("id", sale.customer_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const b = biz_.data; if (!b) notFound();
  const w = [58, 80, 210].includes(Number(one(sp.w))) ? Number(one(sp.w)) : settings.data?.receipt_width_mm ?? 80; const a4 = w === 210; const m = (n: number) => formatMoney(n, sale.currency);
  const logo = imageUrl(db, "business-logos", b.logo_path); const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: b.timezone }).format(new Date(sale.completed_at));
  return (
    <div className="space-y-4">
      <style>{`@page{size:${a4 ? "A4" : `${w}mm auto`};margin:${a4 ? "15mm" : "2mm"}}@media print{body{background:#fff!important}.no-print{display:none!important}.receipt-wrap{padding:0!important}.receipt{box-shadow:none!important;border:0!important;margin:0!important;color:#000!important;width:${a4 ? "100%" : "100%"}!important;max-width:none!important}}`}</style>
      <div className="no-print flex flex-wrap items-center gap-2">
        <Link href="/pos" className="inline-flex h-11 items-center rounded-control bg-brand px-4 font-semibold text-brand-ink">New sale</Link><PrintButton />
        <div className="flex gap-1" role="group" aria-label="Paper size">{WIDTHS.map((x) => <Link key={x.w} href={`/receipts/${id}?w=${x.w}`} aria-current={w === x.w ? "true" : undefined} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${w === x.w ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-2"}`}>{x.l}</Link>)}</div>
        <p className="w-full text-xs text-ink-3">To save a PDF, choose “Save as PDF” in the print dialog. Direct thermal-printer and Bluetooth setup arrives in a later phase; browser printing works with any printer your device can use.</p>
      </div>
      <div className="receipt-wrap flex justify-center py-2">
        <article className="receipt rounded-card border border-line bg-white p-4 font-mono text-[13px] leading-snug text-black shadow-sm" style={{ width: a4 ? "min(100%, 720px)" : `${w}mm`, maxWidth: "100%" }}>
          <header className="space-y-0.5 text-center">
            {logo && <img src={logo} alt="" className="mx-auto mb-1 max-h-16 object-contain" />}
            <p className="text-base font-bold">{b.legal_name || b.name}</p>{branch.data?.name && b.name !== branch.data.name && <p>{branch.data.name}</p>}
            {(branch.data?.address || b.address) && <p>{branch.data?.address || b.address}</p>}{(branch.data?.phone || b.phone) && <p>Tel {branch.data?.phone || b.phone}</p>}{b.tax_number && <p>Tax no. {b.tax_number}</p>}
          </header>
          {sale.is_test && <p className="my-2 border border-black p-1 text-center font-bold">TEST SALE - NOT A REAL TRANSACTION</p>}
          <hr className="my-2 border-dashed border-black" />
          <p className="flex justify-between"><span>Receipt</span><b>{sale.receipt_number}</b></p><p className="flex justify-between"><span>Date</span><span>{when}</span></p>
          <p className="flex justify-between"><span>Cashier</span><span>{cashier.data?.full_name || "Staff"}</span></p>{cust.data && <p className="flex justify-between"><span>Customer</span><span>{cust.data.name}</span></p>}
          <hr className="my-2 border-dashed border-black" />
          <ul className="space-y-1.5">{(items.data ?? []).map((i) => (<li key={i.id}><p className="font-semibold">{i.name_snapshot}</p>
            <p className="flex justify-between"><span>{Number(i.quantity)} x {m(i.unit_price)}{i.discount > 0 ? ` (-${m(i.discount)})` : ""}</span><span>{m(i.line_total)}</span></p></li>))}</ul>
          <hr className="my-2 border-dashed border-black" />
          <p className="flex justify-between"><span>Subtotal</span><span>{m(sale.subtotal)}</span></p>{sale.discount_total > 0 && <p className="flex justify-between"><span>Discounts</span><span>-{m(sale.discount_total)}</span></p>}
          {sale.tax_total > 0 && <p className="flex justify-between"><span>Tax {sale.prices_include_tax ? "(incl.)" : ""}</span><span>{m(sale.tax_total)}</span></p>}
          <p className="flex justify-between text-base font-bold"><span>TOTAL</span><span>{m(sale.total)}</span></p>
          <hr className="my-2 border-dashed border-black" />
          {(pays.data ?? []).map((p) => <p key={p.id} className="flex justify-between"><span>{METHOD[p.method] ?? p.method}{p.reference ? ` (${p.reference})` : ""}</span><span>{m(p.amount)}</span></p>)}
          {sale.change_given > 0 && <p className="flex justify-between"><span>Change</span><span>{m(sale.change_given)}</span></p>}{sale.balance_due > 0 && <p className="flex justify-between font-bold"><span>Balance on account</span><span>{m(sale.balance_due)}</span></p>}
          <hr className="my-2 border-dashed border-black" /><p className="whitespace-pre-line text-center">{settings.data?.receipt_footer}</p>
        </article>
      </div>
    </div>
  );
}
