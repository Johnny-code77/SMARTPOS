"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { REASONS, parseQty } from "@/lib/validators/inventory";
import { adjustStock, setReorderLevel } from "@/app/actions/inventory";

const MODES = [{ v: "add", label: "Add stock" }, { v: "remove", label: "Remove stock" }, { v: "set", label: "Set exact count" }] as const;
export function AdjustForm({ branchId, variantId, current, reorder, defaultReorder }: { branchId: string; variantId: string; current: number; reorder: number | null; defaultReorder: number }) {
  const router = useRouter(); const [mode, setMode] = useState<"add" | "remove" | "set">("add"); const [qtyText, setQtyText] = useState("");
  const [reason, setReason] = useState<(typeof REASONS)[number]>("Received stock"); const [note, setNote] = useState("");
  const [err, setErr] = useState<Record<string, string>>({}); const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const [qty0, setQty0] = useState(current); const [rl, setRl] = useState(reorder === null ? "" : String(reorder)); const [rlBusy, setRlBusy] = useState(false);
  const q = parseQty(qtyText); const after = q === null ? null : mode === "add" ? qty0 + q : mode === "remove" ? qty0 - q : q;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr({}); setMsg(null);
    if (q === null) return setErr({ quantity: "Enter a quantity (up to 3 decimals)" });
    setBusy(true); const r = await adjustStock({ branchId, variantId, mode, quantity: q, reason, note }); setBusy(false);
    if (!r.ok) { setErr(r.fieldErrors ?? {}); return setMsg({ tone: "bad", text: r.error }); }
    setQty0(r.newQuantity); setQtyText(""); setNote(""); setMsg({ tone: "ok", text: `Saved. New quantity: ${r.newQuantity}.` }); router.refresh();
  }
  async function saveReorder() {
    setRlBusy(true); setMsg(null); const level = rl.trim() === "" ? null : parseQty(rl);
    if (rl.trim() !== "" && level === null) { setRlBusy(false); return setMsg({ tone: "bad", text: "Enter a reorder level like 10." }); }
    const r = await setReorderLevel({ branchId, variantId, level }); setRlBusy(false);
    setMsg(r.ok ? { tone: "ok", text: level === null ? `Reorder level reset to the business default (${defaultReorder}).` : "Reorder level saved." } : { tone: "bad", text: r.error }); if (r.ok) router.refresh();
  }
  return (
    <div className="space-y-5">
      <Card className="flex items-center justify-between"><span className="font-semibold text-ink-2">On hand now</span><span className="text-3xl font-extrabold">{qty0}</span></Card>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <form onSubmit={submit} noValidate className="space-y-4">
        <Card className="space-y-4">
          <div role="radiogroup" aria-label="Adjustment type" className="grid grid-cols-3 gap-2">
            {MODES.map((m) => <button key={m.v} type="button" role="radio" aria-checked={mode === m.v} onClick={() => setMode(m.v)}
              className={cn("min-h-12 rounded-control border px-2 text-sm font-bold", mode === m.v ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface text-ink-2")}>{m.label}</button>)}
          </div>
          <Field label={mode === "set" ? "Counted quantity" : "Quantity"} error={err.quantity} hint={after !== null ? `New quantity will be ${after}.` : undefined}>
            {(a) => <Input inputMode="decimal" value={qtyText} onChange={(e) => setQtyText(e.target.value)} {...a} />}</Field>
          <Field label="Reason">{(a) => <Select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} {...a}>{REASONS.map((r) => <option key={r}>{r}</option>)}</Select>}</Field>
          <Field label={reason === "Other" ? "Describe the reason" : "Note (optional)"} error={err.note}>{(a) => <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} {...a} />}</Field>
        </Card>
        <div className="flex gap-3"><Button type="submit" loading={busy}>Save adjustment</Button><Button type="button" variant="ghost" onClick={() => router.push("/inventory")}>Back to stock</Button></div>
      </form>
      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Reorder level</h2><p className="text-sm text-ink-2">You are warned when stock falls to this level. Leave blank to use the business default ({defaultReorder}).</p>
        <div className="flex gap-3"><Input aria-label="Reorder level" inputMode="decimal" value={rl} onChange={(e) => setRl(e.target.value)} placeholder={`Default (${defaultReorder})`} /><Button type="button" variant="outline" loading={rlBusy} onClick={saveReorder} className="shrink-0">Save</Button></div>
      </Card>
    </div>
  );
}
