"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { parseQty } from "@/lib/validators/inventory";
import { runStocktake } from "@/app/actions/inventory";

type Row = { id: string; name: string; sku: string | null; expected: number };
export function StocktakeForm({ branchId, rows }: { branchId: string; rows: Row[] }) {
  const router = useRouter(); const [vals, setVals] = useState<Record<string, string>>({}); const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const entered = rows.filter((r) => (vals[r.id] ?? "").trim() !== "");
  const invalid = entered.filter((r) => parseQty(vals[r.id]) === null);
  const diffs = entered.filter((r) => parseQty(vals[r.id]) !== null && parseQty(vals[r.id])! !== r.expected).length;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    if (entered.length === 0) return setMsg({ tone: "bad", text: "Enter at least one counted quantity." });
    if (invalid.length) return setMsg({ tone: "bad", text: `Fix ${invalid.length} invalid quantit${invalid.length === 1 ? "y" : "ies"} (numbers only, up to 3 decimals).` });
    setBusy(true); const r = await runStocktake({ branchId, note, counts: entered.map((x) => ({ variantId: x.id, counted: parseQty(vals[x.id])! })) }); setBusy(false);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setMsg({ tone: "ok", text: `Stocktake saved: ${r.counted} counted, ${r.changed} adjusted.` }); setVals({}); setNote(""); router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card className="divide-y divide-line p-0 sm:p-0">
        {rows.map((r) => { const t = vals[r.id] ?? ""; const n = parseQty(t); const bad = t.trim() !== "" && n === null; const d = n === null ? null : n - r.expected; return (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.name}</p><p className="text-sm text-ink-3">{r.sku ? `${r.sku} · ` : ""}Expected {r.expected}</p></div>
            <div className="flex items-center gap-3">
              {d !== null && d !== 0 && <span className={`text-sm font-bold ${d < 0 ? "text-bad" : "text-ok"}`}>{d > 0 ? "+" : ""}{Number(d.toFixed(3))}</span>}
              <Input aria-label={`Counted quantity for ${r.name}`} aria-invalid={bad} inputMode="decimal" placeholder="Count" className="w-28 text-right" value={t} onChange={(e) => setVals((v) => ({ ...v, [r.id]: e.target.value }))} /></div>
          </div>); })}
      </Card>
      <Card><label className="space-y-1.5 text-sm font-semibold">Note (optional)<Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Month-end count" className="font-normal" /></label></Card>
      <div className="sticky bottom-20 z-10 flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 shadow-lg md:bottom-4">
        <p className="text-sm text-ink-2">{entered.length} counted · {diffs} differ from expected</p>
        <Button type="submit" loading={busy}>Save stocktake</Button></div>
    </form>
  );
}
