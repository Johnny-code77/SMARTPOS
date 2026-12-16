"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { parseQty } from "@/lib/validators/inventory";
import { transferStock } from "@/app/actions/inventory";

export function TransferForm({ variantId, fromId, available, branches }: { variantId: string; fromId: string; available: number; branches: { id: string; name: string }[] }) {
  const router = useRouter(); const others = branches.filter((b) => b.id !== fromId);
  const [to, setTo] = useState(others[0]?.id ?? ""); const [qtyText, setQtyText] = useState(""); const [note, setNote] = useState("");
  const [err, setErr] = useState<Record<string, string>>({}); const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const q = parseQty(qtyText);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr({}); setMsg(null);
    if (q === null || q <= 0) return setErr({ quantity: "Enter a quantity above zero" });
    setBusy(true); const r = await transferStock({ fromBranchId: fromId, toBranchId: to, variantId, quantity: q, note }); setBusy(false);
    if (!r.ok) { setErr(r.fieldErrors ?? {}); return setMsg({ tone: "bad", text: r.error }); }
    router.replace(`/inventory?branch=${fromId}`); router.refresh();
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card className="space-y-4">
        <p className="text-sm text-ink-2">{available} available at <strong className="text-ink">{branches.find((b) => b.id === fromId)?.name}</strong></p>
        <Field label="Move to" error={err.toBranchId}>{(a) => <Select value={to} onChange={(e) => setTo(e.target.value)} {...a}>{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
        <Field label="Quantity" error={err.quantity}>{(a) => <Input inputMode="decimal" value={qtyText} onChange={(e) => setQtyText(e.target.value)} {...a} />}</Field>
        <Field label="Note (optional)">{(a) => <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} {...a} />}</Field>
      </Card>
      <div className="flex gap-3"><Button type="submit" loading={busy}>Transfer stock</Button><Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button></div>
    </form>
  );
}
