"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { useOffline } from "@/components/offline/provider";
import { OUTBOX_EVENT, type OutboxItem } from "@/lib/offline/db";
import { discardItem, listOutbox, purgeSyncedOlderThan, retryRejected } from "@/lib/offline/outbox";
import { formatMoney } from "@/lib/money";

export function QueueList() {
  const { online, syncing, syncNow, lastReport } = useOffline(); const [items, setItems] = useState<OutboxItem[] | null>(null); const [unavailable, setUnavailable] = useState(false);
  const load = useCallback(async () => { try { setItems((await listOutbox()).reverse()); } catch { setUnavailable(true); } }, []);
  useEffect(() => { purgeSyncedOlderThan(14).catch(() => {}); const t = window.setTimeout(load, 0); window.addEventListener(OUTBOX_EVENT, load); return () => { window.clearTimeout(t); window.removeEventListener(OUTBOX_EVENT, load); }; }, [load]);
  if (unavailable) return <Alert>This browser is blocking local storage (private browsing?). Offline selling cannot work here.</Alert>;
  if (!items) return <p className="text-ink-3">Loading…</p>;
  const waiting = items.filter((i) => i.status === "pending" || i.status === "syncing").length; const bad = items.filter((i) => i.status === "rejected").length;
  const exportItem = (i: OutboxItem) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(i, null, 2)], { type: "application/json" })); a.download = `sale-${i.clientSaleId.slice(0, 8)}.json`; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold">{online ? "Online" : "Offline"}: {waiting} waiting to sync{bad ? `, ${bad} need attention` : ""}</p>
        {lastReport && <p className="text-sm text-ink-3">Last run: {lastReport.synced} confirmed{lastReport.rejected ? `, ${lastReport.rejected} refused` : ""}{lastReport.stoppedOffline ? ", stopped (no connection)" : ""}.</p>}</div>
        <Button onClick={syncNow} disabled={!online || waiting === 0} loading={syncing}><RefreshCw className="h-4 w-4" /> Sync now</Button></Card>
      {bad > 0 && <Alert>Some sales were refused by the server (details below). They are kept here, nothing is lost. Ask a manager before discarding any.</Alert>}
      {items.length === 0 ? <EmptyState title="Nothing queued">Sales made without a connection appear here until the server confirms them.</EmptyState> : (
        <ul className="space-y-3">{items.map((i) => (
          <li key={i.clientSaleId}><Card className="space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold">{formatMoney(i.summary.total, i.currency)} <span className="font-normal text-ink-3">· {i.summary.lines.length} item{i.summary.lines.length === 1 ? "" : "s"}</span></p>
              <Badge tone={i.status === "synced" ? "ok" : i.status === "rejected" ? "bad" : "warn"}>{i.status === "synced" ? `Confirmed ${i.result?.receiptNumber ?? ""}` : i.status === "rejected" ? "Needs attention" : i.status === "syncing" ? "Sending…" : "Waiting to sync"}</Badge></div>
            <p className="text-sm text-ink-3">Made {new Date(i.createdAt).toLocaleString("en-GB")} · ref {i.clientSaleId.slice(0, 8).toUpperCase()}{i.attempts ? ` · ${i.attempts} attempt${i.attempts === 1 ? "" : "s"}` : ""}</p>
            {i.status === "synced" && i.result?.saleId && <Link href={`/receipts/${i.result.saleId}`} className="text-sm font-semibold text-brand">View official receipt</Link>}
            {i.lastError && i.status !== "synced" && <p className={`text-sm ${i.status === "rejected" ? "text-bad" : "text-ink-2"}`}>{i.lastError}</p>}
            {i.result?.stockConflict && <p className="text-sm text-warn">Stock was lower than expected. A manager will review it.</p>}
            {i.result?.priceMismatch && <p className="text-sm text-warn">A price changed while offline. The server price was recorded and flagged for review.</p>}
            {i.status === "rejected" && <div className="flex flex-wrap gap-2 pt-1"><Button size="sm" onClick={() => retryRejected(i.clientSaleId).then(syncNow)}>Retry</Button>
              <Button size="sm" variant="outline" onClick={() => exportItem(i)}><Download className="h-4 w-4" /> Save details</Button>
              <Button size="sm" variant="ghost" onClick={() => { if (window.confirm("Discard this sale permanently? Only do this if a manager has confirmed it should not be recorded.")) discardItem(i.clientSaleId); }}>Discard</Button></div>}
          </Card></li>))}</ul>)}
    </div>
  );
}
