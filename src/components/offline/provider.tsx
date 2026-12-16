"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { completeSale } from "@/app/actions/sales";
import { OUTBOX_EVENT, getDb, type OutboxItem } from "@/lib/offline/db";
import { recoverInterrupted } from "@/lib/offline/outbox";
import { syncOutbox, type SendResult, type SyncReport } from "@/lib/offline/sync";

export const SYNC_NOW_EVENT = "smartpos:sync-now";
export const LAST_CONTEXT_KEY = "smartpos:last"; // which business/branch/user this device last used online (so the offline page knows what to load)
type Ctx = { online: boolean; pending: number; rejected: number; syncing: boolean; lastReport: SyncReport | null; syncNow: () => Promise<void> };
const OfflineCtx = createContext<Ctx>({ online: true, pending: 0, rejected: 0, syncing: false, lastReport: null, syncNow: async () => {} });
export const useOffline = () => useContext(OfflineCtx);
export const useOnline = () => useOffline().online;

async function send(item: OutboxItem): Promise<SendResult> {
  const r = await completeSale({ businessId: item.businessId, ...item.payload, offlineCreatedAt: item.payload.offlineCreatedAt ?? item.createdAt, expectedTotal: item.payload.expectedTotal ?? item.summary.total });
  if (r.ok) return { ok: true, sale: { saleId: r.sale.saleId, receiptNumber: r.sale.receiptNumber, total: r.sale.total, stockConflict: r.sale.stockConflict, priceMismatch: r.sale.priceMismatch } };
  return { ok: false, error: r.error, retryable: !!r.retryable };
}

function subscribeOnline(cb: () => void) { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; }

export function OfflineProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const router = useRouter(); const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true); const [counts, setCounts] = useState({ pending: 0, rejected: 0 });
  const [syncing, setSyncing] = useState(false); const [lastReport, setLastReport] = useState<SyncReport | null>(null); const busy = useRef(false);

  const refreshCounts = useCallback(async () => {
    try { const all = await getDb().outbox.where("userId").equals(userId).toArray();
      setCounts({ pending: all.filter((i) => i.status === "pending" || i.status === "syncing").length, rejected: all.filter((i) => i.status === "rejected").length }); } catch { /* IndexedDB unavailable (private mode) */ }
  }, [userId]);

  const syncNow = useCallback(async () => {
    if (busy.current || !navigator.onLine) return; busy.current = true; setSyncing(true);
    try { const r = await syncOutbox(userId, send); setLastReport(r); if (r.synced > 0) router.refresh(); } finally { busy.current = false; setSyncing(false); refreshCounts(); }
  }, [userId, router, refreshCounts]);

  useEffect(() => {
    recoverInterrupted().then(refreshCounts).then(() => { if (navigator.onLine) syncNow(); });
    const on = () => syncNow(); const changed = () => refreshCounts(); const now = () => syncNow();
    window.addEventListener("online", on); window.addEventListener(OUTBOX_EVENT, changed); window.addEventListener(SYNC_NOW_EVENT, now);
    const timer = window.setInterval(() => { if (navigator.onLine) syncNow(); }, 30_000);
    return () => { window.removeEventListener("online", on); window.removeEventListener(OUTBOX_EVENT, changed); window.removeEventListener(SYNC_NOW_EVENT, now); window.clearInterval(timer); };
  }, [syncNow, refreshCounts]);

  useEffect(() => { // service worker (production only) and one-time warm-up so the offline checkout and its scripts are cached
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production" || window.self !== window.top) return;
    navigator.serviceWorker.register("/sw.js").then(async (reg) => {
      await navigator.serviceWorker.ready; reg.active?.postMessage({ type: "PRECACHE" });
      if (!navigator.onLine || sessionStorage.getItem("smartpos:warmed")) return; sessionStorage.setItem("smartpos:warmed", "1");
      const f = document.createElement("iframe"); f.src = "/pos-offline"; f.hidden = true; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
      f.onload = () => setTimeout(() => f.remove(), 4000); document.body.appendChild(f); setTimeout(() => f.remove(), 20_000);
    }).catch(() => { /* offline mode simply unavailable */ });
  }, []);

  const value = useMemo(() => ({ online, ...counts, syncing, lastReport, syncNow }), [online, counts, syncing, lastReport, syncNow]);
  return <OfflineCtx.Provider value={value}>{children}</OfflineCtx.Provider>;
}
