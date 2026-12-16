/* eslint-disable @next/next/no-img-element -- images are user-uploaded public URLs; next/image optimisation is not needed for them */
"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageOff, Minus, Plus, Receipt, ScanLine, Search, ShoppingCart, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Badge } from "@/components/ui/misc";
import { Printer, CloudOff } from "lucide-react";
import { LAST_CONTEXT_KEY, SYNC_NOW_EVENT, useOnline } from "@/components/offline/provider";
import { OUTBOX_EVENT, type OutboxItem, type SalePayload } from "@/lib/offline/db";
import { enqueueSale, pendingQuantities } from "@/lib/offline/outbox";
import { saveCatalog } from "@/lib/offline/catalog";
import { formatMoney, parseMoney, type CurrencyCode } from "@/lib/money";
import { priceCart, priceLine, settle } from "@/lib/pricing";
import { parseQty } from "@/lib/validators/inventory";
import { cn } from "@/lib/utils";
import { completeSale, createCustomerQuick, type SaleResult } from "@/app/actions/sales";

export type CatalogItem = { id: string; name: string; variant: string; sku: string | null; barcode: string | null; price: number; stock: number | null; status: string; categoryId: string | null; image: string | null; taxRate: number };
type Customer = { id: string; name: string; phone: string | null; discount_percent: number; credit_limit: number; balance: number };
type Line = { key: string; variantId?: string; name: string; unitPrice: number; quantity: number; discount: number; taxRate: number; taxKey?: string | null; stock: number | null; custom?: boolean };
type Tender = { id: string; method: "cash" | "card" | "mobile_money" | "bank_transfer"; amount: string; reference: string };
const METHODS = [{ v: "cash", l: "Cash" }, { v: "card", l: "Card" }, { v: "mobile_money", l: "Mobile money" }, { v: "bank_transfer", l: "Bank transfer" }] as const;

export function PosScreen(p: { businessId: string; currency: CurrencyCode; branchId: string; branches: { id: string; name: string }[]; terminalId: string | null; items: CatalogItem[]; categories: { id: string; name: string }[];
  customers: Customer[]; pricesIncludeTax: boolean; testMode: boolean; taxRates: { key: string; name?: string; rate: number }[]; canDiscount: boolean; canCustom: boolean; canAddCustomer: boolean; userId: string; offline?: boolean; snapshotAt?: string }) {
  const router = useRouter(); const m = (n: number) => formatMoney(n, p.currency);
  const [q, setQ] = useState(""); const [cat, setCat] = useState(""); const [lines, setLines] = useState<Line[]>([]); const [cartOpen, setCartOpen] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null); const [customers, setCustomers] = useState(p.customers); const [custPicker, setCustPicker] = useState(false); const [custQ, setCustQ] = useState("");
  const [paying, setPaying] = useState(false); const [tenders, setTenders] = useState<Tender[]>([]); const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [done, setDone] = useState<SaleResult | null>(null);
  const [custom, setCustom] = useState<{ name: string; price: string; tax: string } | null>(null); const [newCust, setNewCust] = useState<{ name: string; phone: string } | null>(null);
  const scan = useRef<HTMLInputElement>(null); const online = useOnline(); const [pendingQ, setPendingQ] = useState<Map<string, number>>(new Map());
  const [queued, setQueued] = useState<OutboxItem | null>(null); const isOffline = !!p.offline || !online;

  const { businessId, branchId, userId, currency, branches, terminalId, items: srcItems, categories, customers: srcCustomers, pricesIncludeTax, testMode, taxRates, canDiscount, canCustom, canAddCustomer, offline } = p;
  useEffect(() => { // remember this device's context, and (when the data came from the server) keep a copy for offline use
    if (offline) return;
    localStorage.setItem(LAST_CONTEXT_KEY, JSON.stringify({ businessId, branchId, userId }));
    saveCatalog(businessId, branchId, { currency, branches, terminalId, items: srcItems, categories, customers: srcCustomers, pricesIncludeTax, testMode, taxRates, canDiscount, canCustom, canAddCustomer }).catch(() => {});
  }, [offline, businessId, branchId, userId, currency, branches, terminalId, srcItems, categories, srcCustomers, pricesIncludeTax, testMode, taxRates, canDiscount, canCustom, canAddCustomer]);
  useEffect(() => { // units sold on this device that the server has not confirmed yet are taken off the displayed stock
    const load = () => pendingQuantities(p.businessId, p.branchId).then(setPendingQ).catch(() => {}); load();
    window.addEventListener(OUTBOX_EVENT, load); return () => window.removeEventListener(OUTBOX_EVENT, load);
  }, [p.businessId, p.branchId]);
  const items = useMemo(() => p.items.map((i) => (i.stock === null || !pendingQ.get(i.id) ? i : { ...i, stock: Math.round((i.stock - pendingQ.get(i.id)!) * 1000) / 1000 })), [p.items, pendingQ]);

  const totals = useMemo(() => priceCart(lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, discount: l.discount, taxRate: l.taxRate })), p.pricesIncludeTax, customer?.discount_percent ?? 0), [lines, p.pricesIncludeTax, customer]);
  const count = lines.reduce((a, l) => a + l.quantity, 0);
  const tenderAmts = tenders.map((t) => ({ method: t.method, amount: parseMoney(t.amount) ?? 0 })); const s = settle(totals.total, tenderAmts);
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return items.filter((i) => (!cat || i.categoryId === cat) && (!t || `${i.name} ${i.variant} ${i.sku ?? ""} ${i.barcode ?? ""}`.toLowerCase().includes(t))); }, [items, q, cat]);

  function add(i: CatalogItem) {
    setNotice(null); if (i.stock !== null && i.stock <= 0) setNotice(`${i.name} shows no stock here. The sale will be refused if stock is really zero.`);
    setLines((ls) => { const f = ls.find((l) => l.variantId === i.id); if (f) return ls.map((l) => (l === f ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { key: i.id, variantId: i.id, name: i.name + (i.variant ? ` · ${i.variant}` : ""), unitPrice: i.price, quantity: 1, discount: 0, taxRate: i.taxRate, stock: i.stock }]; });
  }
  function onScan(e: React.FormEvent) { // external barcode scanners type the code then press Enter
    e.preventDefault(); const code = q.trim(); if (!code) return;
    const hit = items.find((i) => i.barcode === code || i.sku?.toLowerCase() === code.toLowerCase());
    if (hit) { add(hit); setQ(""); } else if (shown.length === 1) { add(shown[0]); setQ(""); } else setNotice(`No item with barcode or SKU "${code}".`);
  }
  const setQty = (k: string, d: number) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, quantity: Math.max(0, Math.round((l.quantity + d) * 1000) / 1000) } : l)).filter((l) => l.quantity > 0));
  const pickCustomer = (c: Customer | null) => { setCustomer(c); setCustPicker(false); setCustQ(""); };

  function startPay() {
    setError(null); if (!lines.length) return; setTenders([{ id: crypto.randomUUID(), method: "cash", amount: (totals.total / 100).toFixed(2), reference: "" }]); setPaying(true);
  }
  async function queueOffline(payload: SalePayload, pays: { method: Tender["method"]; amount: number; reference?: string }[]) {
    const settled = settle(totals.total, pays);
    const item = await enqueueSale({ clientSaleId: payload.clientSaleId, businessId: p.businessId, userId: p.userId, branchId: p.branchId, currency: p.currency,
      payload: { ...payload, offlineCreatedAt: new Date().toISOString(), expectedTotal: totals.total },
      summary: { lines: lines.map((l) => ({ name: l.name, quantity: l.quantity, total: priceLine({ unitPrice: l.unitPrice, quantity: l.quantity, discount: l.discount, taxRate: l.taxRate }, p.pricesIncludeTax, customer?.discount_percent ?? 0).total })),
        subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total, paid: settled.paid, change: settled.change, due: settled.due, customerName: customer?.name ?? null, tenders: pays } });
    setQueued(item); setLines([]); setCustomer(null); setPaying(false); setCartOpen(false); setSaleId(crypto.randomUUID()); window.dispatchEvent(new Event(SYNC_NOW_EVENT));
  }
  async function confirm() {
    setError(null); const pays: { method: Tender["method"]; amount: number; reference?: string }[] = [];
    for (const t of tenders) { if (!t.amount.trim()) continue; const a = parseMoney(t.amount); if (a === null || a <= 0) return setError("Enter valid payment amounts, like 25.00."); pays.push({ method: t.method, amount: a, reference: t.reference.trim() || undefined }); }
    if (s.overNonCash) return setError("Card, mobile money and bank payments cannot be more than the total.");
    for (const t of pays) if (t.method !== "cash" && (t.reference?.length ?? 0) < 3) return setError(`Enter the ${t.method.replace("_", " ")} reference from the payment confirmation.`);
    if (s.due > 0 && !customer) return setError("The payment is less than the total. Choose a customer to put the balance on their account.");
    setBusy(true);
    const payload: SalePayload = { clientSaleId: saleId, branchId: p.branchId, terminalId: p.terminalId, customerId: customer?.id ?? null,
      lines: lines.filter((l) => !l.custom).map((l) => ({ variantId: l.variantId!, quantity: l.quantity, discount: l.discount })),
      custom: lines.filter((l) => l.custom).map((l) => ({ name: l.name, unitPrice: l.unitPrice, quantity: l.quantity, taxKey: l.taxKey ?? null })), payments: pays };
    try {
      if (p.offline || !navigator.onLine) await queueOffline(payload, pays);
      else {
        const r = await completeSale({ businessId: p.businessId, ...payload });
        if (r.ok) { setDone(r.sale); setLines([]); setCustomer(null); setPaying(false); setCartOpen(false); setSaleId(crypto.randomUUID()); router.refresh(); }
        else if (r.retryable) await queueOffline(payload, pays); // e.g. signed out: keep the sale safe and send it later
        else setError(r.error);
      }
    } catch { try { await queueOffline(payload, pays); } catch { setError("This device could not save the sale. Do not hand over the goods until it is recorded. Check storage space and try again."); } } // lost connection mid-request: the same sale id makes the later send safe
    setBusy(false);
  }

  if (queued) return <QueuedSale item={queued} money={m} onNew={() => { setQueued(null); scan.current?.focus(); }} />;
  if (done) return (
    <div className="mx-auto max-w-md space-y-5 py-8 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok-soft text-ok"><Receipt className="h-8 w-8" aria-hidden /></div>
      <h1 className="text-3xl font-extrabold">Sale complete</h1>
      {done.isTest && <Alert tone="warn">Test mode: no real money was processed, and this sale is marked as a test.</Alert>}
      {done.stockConflict && <Alert tone="warn">Stock was lower than the system expected. The sale is recorded and flagged for a manager to review.</Alert>}
      <dl className="space-y-2 rounded-card border border-line bg-surface p-5 text-left">
        <div className="flex justify-between"><dt className="text-ink-2">Receipt</dt><dd className="font-bold">{done.receiptNumber}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-2">Total</dt><dd className="font-extrabold">{m(done.total)}</dd></div>
        {done.change > 0 && <div className="flex justify-between text-lg"><dt className="font-semibold">Change due</dt><dd className="font-extrabold text-brand">{m(done.change)}</dd></div>}
        {done.balanceDue > 0 && <div className="flex justify-between"><dt className="text-ink-2">Put on account</dt><dd className="font-bold">{m(done.balanceDue)}</dd></div>}
      </dl>
      <div className="grid gap-3"><Link href={`/receipts/${done.saleId}`} className="inline-flex h-12 items-center justify-center rounded-control bg-brand font-semibold text-brand-ink">View and print receipt</Link>
        <Button variant="outline" onClick={() => { setDone(null); scan.current?.focus(); }}>New sale</Button></div>
    </div>);

  const cartPanel = (
    <aside aria-label="Cart" className="flex h-full min-h-0 flex-col rounded-card border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line p-4"><h2 className="text-lg font-bold">Current sale</h2>
        <div className="flex gap-1">{lines.length > 0 && <Button size="sm" variant="ghost" onClick={() => { if (confirm_("Clear this sale?")) setLines([]); }}>Clear</Button>}<Button size="icon" variant="ghost" className="md:hidden" aria-label="Close cart" onClick={() => setCartOpen(false)}><X className="h-5 w-5" /></Button></div></div>
      <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {lines.length === 0 ? <p className="p-8 text-center text-ink-3">Tap a product or scan a barcode to start.</p> : lines.map((l) => { const pr = priceLine({ unitPrice: l.unitPrice, quantity: l.quantity, discount: l.discount, taxRate: l.taxRate }, p.pricesIncludeTax, customer?.discount_percent ?? 0); return (
          <div key={l.key} className="space-y-2 p-4"><div className="flex items-start justify-between gap-3"><p className="font-semibold">{l.name}{l.custom && <Badge className="ml-2">Custom</Badge>}</p><p className="font-bold">{m(pr.total)}</p></div>
            <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1">
              <Button size="icon" variant="outline" className="h-10 w-10" aria-label={`Remove one ${l.name}`} onClick={() => setQty(l.key, -1)}><Minus className="h-4 w-4" /></Button>
              <input aria-label={`Quantity of ${l.name}`} inputMode="decimal" className="h-10 w-16 rounded-control border border-line bg-surface text-center font-bold" value={String(l.quantity)} onChange={(e) => { const n = parseQty(e.target.value); if (n !== null) setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: n } : x)).filter((x) => x.quantity > 0)); }} />
              <Button size="icon" variant="outline" className="h-10 w-10" aria-label={`Add one ${l.name}`} onClick={() => setQty(l.key, 1)}><Plus className="h-4 w-4" /></Button></div>
              <span className="text-sm text-ink-3">{m(l.unitPrice)} each</span>
              <Button size="icon" variant="ghost" className="h-10 w-10" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4" /></Button></div>
            {p.canDiscount && <label className="flex items-center gap-2 text-sm text-ink-2">Discount <input aria-label={`Discount on ${l.name}`} inputMode="decimal" placeholder="0.00" className="h-9 w-24 rounded-control border border-line bg-surface px-2" value={l.discount ? (l.discount / 100).toFixed(2) : ""} onChange={(e) => { const v = e.target.value.trim() === "" ? 0 : parseMoney(e.target.value); if (v !== null) setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, discount: v } : x))); }} /></label>}
          </div>); })}
      </div>
      <div className="space-y-3 border-t border-line p-4">
        <button type="button" onClick={() => setCustPicker(true)} className="flex min-h-12 w-full items-center justify-between rounded-control border border-line px-3 text-left"><span className="truncate"><span className="text-xs text-ink-3">Customer</span><span className="block font-semibold">{customer ? customer.name : "Walk-in customer"}</span></span>{customer && customer.discount_percent > 0 && <Badge tone="ok">{customer.discount_percent}% off</Badge>}</button>
        <dl className="space-y-1 text-sm"><div className="flex justify-between text-ink-2"><dt>Subtotal</dt><dd>{m(totals.subtotal)}</dd></div>
          {totals.discount > 0 && <div className="flex justify-between text-ink-2"><dt>Discounts</dt><dd>-{m(totals.discount)}</dd></div>}
          <div className="flex justify-between text-ink-2"><dt>Tax {p.pricesIncludeTax ? "(included)" : ""}</dt><dd>{m(totals.tax)}</dd></div>
          <div className="flex justify-between pt-1 text-2xl font-extrabold"><dt>Total</dt><dd>{m(totals.total)}</dd></div></dl>
        <Button className="h-14 w-full text-lg" disabled={!lines.length} onClick={startPay}>Charge {m(totals.total)}</Button>
        <p className="text-center text-xs text-ink-3">{isOffline ? "Offline: the server will confirm final prices when this sale syncs." : "Final prices and tax are confirmed by the server when you complete the sale."}</p>
      </div>
    </aside>);

  return (
    <div className="grid gap-4 md:h-[calc(100dvh-7rem)] md:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="flex min-h-0 flex-col gap-3" aria-label="Products">
        {isOffline && <Alert tone="warn"><span className="flex items-center gap-2"><CloudOff className="h-4 w-4 shrink-0" aria-hidden />Offline. Prices and stock are as of {p.snapshotAt ? new Date(p.snapshotAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "your last connection"}. Sales are saved on this device and sent automatically when you are back online.</span></Alert>}
        {p.testMode && <Alert tone="warn">Test mode: sales are marked as test and no real payments are processed.</Alert>}
        <form onSubmit={onScan} className="flex gap-2"><div className="relative flex-1"><Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-ink-3" aria-hidden />
          <Input ref={scan} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, or scan a barcode and press Enter" aria-label="Search products or scan barcode" className="pl-11" autoFocus /></div>
          <Button type="submit" variant="outline" size="icon" aria-label="Add by barcode or SKU"><ScanLine className="h-5 w-5" /></Button>
          {p.branches.length > 1 && !isOffline && <Select aria-label="Branch" className="w-40" value={p.branchId} onChange={(e) => router.push(`/pos?branch=${e.target.value}`)}>{p.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</form>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"><button type="button" onClick={() => setCat("")} className={chip(!cat)}>All</button>{p.categories.map((c) => <button key={c.id} type="button" onClick={() => setCat(c.id)} className={chip(cat === c.id)}>{c.name}</button>)}</div>
        {notice && <Alert tone="warn">{notice}</Alert>}
        <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto pb-24 sm:grid-cols-3 lg:grid-cols-4 md:pb-2">
          {p.canCustom && <button type="button" onClick={() => setCustom({ name: "", price: "", tax: p.taxRates[0]?.key ?? "" })} className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line text-ink-2 hover:bg-surface-2"><Plus className="h-6 w-6" /><span className="font-semibold">Custom item</span></button>}
          {shown.map((i) => { const out = i.stock !== null && i.stock <= 0; return (
            <button key={i.id} type="button" onClick={() => add(i)} className={cn("flex min-h-32 flex-col overflow-hidden rounded-card border border-line bg-surface text-left transition-colors hover:bg-surface-2 active:scale-[.98]", out && "opacity-60")}>
              <span className="flex h-20 w-full items-center justify-center bg-surface-2">{i.image ? <img src={i.image} alt="" className="h-full w-full object-cover" loading="lazy" /> : <ImageOff className="h-5 w-5 text-ink-3" aria-hidden />}</span>
              <span className="flex flex-1 flex-col gap-0.5 p-3"><span className="line-clamp-2 text-sm font-semibold leading-tight">{i.name}{i.variant ? ` · ${i.variant}` : ""}</span><span className="font-extrabold">{m(i.price)}</span>
                <span className={cn("text-xs", out ? "text-bad" : i.status === "low" ? "text-warn" : "text-ink-3")}>{i.stock === null ? "No stock tracking" : out ? "Out of stock" : `${Number(i.stock.toFixed(3))} in stock`}</span></span></button>); })}
          {shown.length === 0 && <p className="col-span-full py-10 text-center text-ink-3">{p.items.length ? "No products match." : "No products yet. Add products first."}</p>}
        </div>
      </section>
      <div className="hidden min-h-0 md:block">{cartPanel}</div>
      <div className={cn("fixed inset-0 z-30 bg-bg p-3 md:hidden", cartOpen ? "block" : "hidden")}>{cartPanel}</div>
      {!cartOpen && lines.length > 0 && <button type="button" onClick={() => setCartOpen(true)} className="safe-bottom fixed inset-x-3 bottom-20 z-20 flex h-14 items-center justify-between rounded-card bg-brand px-5 font-bold text-brand-ink shadow-lg md:hidden"><span className="flex items-center gap-2"><ShoppingCart className="h-5 w-5" />{Number(count.toFixed(3))} item{count === 1 ? "" : "s"}</span><span>{m(totals.total)}</span></button>}

      {custPicker && <Modal title="Choose customer" onClose={() => setCustPicker(false)}>
        <Input placeholder="Search by name or phone" value={custQ} onChange={(e) => setCustQ(e.target.value)} aria-label="Search customers" autoFocus />
        <ul className="max-h-64 divide-y divide-line overflow-y-auto"><li><button type="button" className="w-full py-3 text-left font-semibold" onClick={() => pickCustomer(null)}>Walk-in customer</button></li>
          {customers.filter((c) => `${c.name} ${c.phone ?? ""}`.toLowerCase().includes(custQ.toLowerCase())).slice(0, 50).map((c) => <li key={c.id}><button type="button" className="w-full py-3 text-left" onClick={() => pickCustomer(c)}><span className="font-semibold">{c.name}</span><span className="block text-sm text-ink-3">{c.phone ?? "No phone"}{c.balance > 0 ? ` · owes ${m(c.balance)}` : ""}</span></button></li>)}</ul>
        {p.canAddCustomer && !isOffline && (newCust ? <form noValidate className="space-y-2 border-t border-line pt-3" onSubmit={async (e) => { e.preventDefault(); const r = await createCustomerQuick(newCust); if (!r.ok) return setError(r.error); setCustomers((cs) => [...cs, r.customer]); pickCustomer(r.customer); setNewCust(null); }}>
          <Input placeholder="Customer name" aria-label="New customer name" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} /><Input placeholder="Phone (optional)" aria-label="New customer phone" inputMode="tel" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} />
          <Button type="submit" className="w-full">Save and select</Button></form> : <Button variant="outline" className="w-full" onClick={() => setNewCust({ name: "", phone: "" })}><UserPlus className="h-4 w-4" /> New customer</Button>)}
      </Modal>}

      {custom && <Modal title="Custom item" onClose={() => setCustom(null)}>
        <Input placeholder="Description" aria-label="Item description" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} autoFocus />
        <Input placeholder="Price, e.g. 30.00" aria-label="Item price" inputMode="decimal" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} />
        <Select aria-label="Tax" value={custom.tax} onChange={(e) => setCustom({ ...custom, tax: e.target.value })}><option value="">No tax</option>{p.taxRates.map((r) => <option key={r.key} value={r.key}>{r.name ?? r.key} ({r.rate}%)</option>)}</Select>
        <Button className="w-full" onClick={() => { const pr = parseMoney(custom.price); if (!custom.name.trim() || pr === null) return setNotice("Enter a description and a valid price."); const rate = p.taxRates.find((r) => r.key === custom.tax)?.rate ?? 0;
          setLines((ls) => [...ls, { key: crypto.randomUUID(), name: custom.name.trim(), unitPrice: pr, quantity: 1, discount: 0, taxRate: rate, taxKey: custom.tax || null, stock: null, custom: true }]); setCustom(null); }}>Add to sale</Button></Modal>}

      {paying && <Modal title={`Take payment · ${m(totals.total)}`} onClose={() => !busy && setPaying(false)}>
        {error && <Alert>{error}</Alert>}
        {tenders.map((t) => <div key={t.id} className="space-y-2 rounded-control border border-line p-3">
          <div className="flex gap-2"><Select aria-label="Payment method" value={t.method} onChange={(e) => setTenders((ts) => ts.map((x) => (x.id === t.id ? { ...x, method: e.target.value as Tender["method"] } : x)))}>{METHODS.map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}</Select>
            <Input aria-label="Amount" inputMode="decimal" value={t.amount} onChange={(e) => setTenders((ts) => ts.map((x) => (x.id === t.id ? { ...x, amount: e.target.value } : x)))} className="w-32 text-right" />
            {tenders.length > 1 && <Button size="icon" variant="ghost" aria-label="Remove payment" onClick={() => setTenders((ts) => ts.filter((x) => x.id !== t.id))}><Trash2 className="h-4 w-4" /></Button>}</div>
          {t.method !== "cash" && <Input aria-label="Payment reference" placeholder="Reference / approval code (required)" value={t.reference} onChange={(e) => setTenders((ts) => ts.map((x) => (x.id === t.id ? { ...x, reference: e.target.value } : x)))} />}
        </div>)}
        <Button variant="outline" className="w-full" onClick={() => setTenders((ts) => [...ts, { id: crypto.randomUUID(), method: "cash", amount: "", reference: "" }])}><Plus className="h-4 w-4" /> Split payment</Button>
        <p className="text-xs text-ink-3">Card, mobile money and bank payments are confirmed by you on the external terminal or phone, then recorded here with their reference. Nothing is charged automatically.</p>
        <dl className="space-y-1 rounded-control bg-surface-2 p-3"><div className="flex justify-between"><dt>Paid</dt><dd className="font-bold">{m(s.paid)}</dd></div>
          {s.change > 0 && <div className="flex justify-between text-lg"><dt className="font-semibold">Change</dt><dd className="font-extrabold text-brand">{m(s.change)}</dd></div>}
          {s.due > 0 && <div className="flex justify-between text-warn"><dt>Balance on account</dt><dd className="font-bold">{m(s.due)}</dd></div>}</dl>
        <Button className="h-14 w-full text-lg" loading={busy} onClick={confirm}>{isOffline ? "Save sale on this device" : "Complete sale"}</Button>
      </Modal>}
    </div>
  );
}
const chip = (on: boolean) => cn("shrink-0 rounded-full border px-4 py-2 text-sm font-semibold", on ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface text-ink-2");
const confirm_ = (msg: string) => (typeof window === "undefined" ? false : window.confirm(msg));
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (<div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onKeyDown={(e) => e.key === "Escape" && onClose()}>
    <div className="max-h-[92dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-card bg-surface p-5 sm:rounded-card"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}><X className="h-5 w-5" /></Button></div>{children}</div></div>);
}

/** Shown after a sale was saved on the device. Provisional: the official receipt number is assigned when the server confirms it. */
function QueuedSale({ item, money, onNew }: { item: OutboxItem; money: (n: number) => string; onNew: () => void }) {
  const sm = item.summary; const ref = item.clientSaleId.slice(0, 8).toUpperCase();
  return (
    <div className="mx-auto max-w-md space-y-5 py-8 text-center">
      <style>{`@media print{body *{visibility:hidden}.offline-receipt,.offline-receipt *{visibility:visible}.offline-receipt{position:absolute;left:0;top:0;width:100%;border:0!important}.no-print{display:none!important}}`}</style>
      <div className="no-print space-y-3"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-warn-soft text-warn"><CloudOff className="h-8 w-8" aria-hidden /></div>
        <h1 className="text-3xl font-extrabold">Saved on this device</h1>
        <Alert tone="warn">Not yet sent to the server. It will sync automatically when you are online. Keep this device switched on and the app open until the badge shows Synced.</Alert></div>
      <article className="offline-receipt space-y-2 rounded-card border border-line bg-white p-4 text-left font-mono text-[13px] text-black">
        <p className="text-center font-bold">PROVISIONAL RECEIPT</p><p className="text-center text-xs">Not confirmed yet. Ref {ref}</p><hr className="border-dashed border-black" />
        {sm.lines.map((l, i) => <p key={i} className="flex justify-between gap-2"><span>{Number(l.quantity)} x {l.name}</span><span>{money(l.total)}</span></p>)}<hr className="border-dashed border-black" />
        {sm.discount > 0 && <p className="flex justify-between"><span>Discounts</span><span>-{money(sm.discount)}</span></p>}{sm.tax > 0 && <p className="flex justify-between"><span>Tax</span><span>{money(sm.tax)}</span></p>}
        <p className="flex justify-between text-base font-bold"><span>TOTAL</span><span>{money(sm.total)}</span></p>
        {sm.tenders.map((t, i) => <p key={i} className="flex justify-between"><span>{t.method.replace("_", " ")}{t.reference ? ` (${t.reference})` : ""}</span><span>{money(t.amount)}</span></p>)}
        {sm.change > 0 && <p className="flex justify-between"><span>Change</span><span>{money(sm.change)}</span></p>}{sm.due > 0 && <p className="flex justify-between font-bold"><span>On account</span><span>{money(sm.due)}</span></p>}
        <p className="pt-1 text-center text-xs">{new Date(item.createdAt).toLocaleString("en-GB")}</p></article>
      <div className="no-print grid gap-3"><Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print provisional receipt</Button><Button onClick={onNew}>New sale</Button>
        <Link href="/offline-queue" className="text-sm font-semibold text-brand">See the sync queue</Link></div>
    </div>);
}
