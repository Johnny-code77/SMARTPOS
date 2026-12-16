"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Store } from "lucide-react";
import { OfflineProvider, LAST_CONTEXT_KEY } from "@/components/offline/provider";
import { SyncBadge } from "@/components/offline/sync-badge";
import { loadCatalog } from "@/lib/offline/catalog";
import { PosScreen, type CatalogItem } from "@/app/(app)/pos/pos-screen";
import type { CurrencyCode } from "@/lib/money";

type Data = { currency: CurrencyCode; branches: { id: string; name: string }[]; terminalId: string | null; items: CatalogItem[]; categories: { id: string; name: string }[];
  customers: { id: string; name: string; phone: string | null; discount_percent: number; credit_limit: number; balance: number }[]; pricesIncludeTax: boolean; testMode: boolean;
  taxRates: { key: string; name?: string; rate: number }[]; canDiscount: boolean; canCustom: boolean; canAddCustomer: boolean };
type Ready = { businessId: string; branchId: string; userId: string; data: Data; savedAt: string };

/** Static shell: contains no business data. Everything shown comes from this device's own saved copy (IndexedDB). */
export default function OfflinePosPage() {
  const [state, setState] = useState<"loading" | "missing" | Ready>("loading");
  useEffect(() => {
    (async () => {
      try {
        const last = JSON.parse(localStorage.getItem(LAST_CONTEXT_KEY) ?? "null") as { businessId: string; branchId: string; userId: string } | null;
        const snap = last && (await loadCatalog<Data>(last.businessId, last.branchId));
        setState(last && snap ? { ...last, data: snap.data, savedAt: snap.savedAt } : "missing");
      } catch { setState("missing"); }
    })();
  }, []);
  return (
    <div className="min-h-dvh">
      {state !== "loading" && state !== "missing" ? (
        <OfflineProvider userId={state.userId}>
          <header className="safe-top flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
            <p className="flex items-center gap-2 font-bold"><Store className="h-5 w-5 text-brand" aria-hidden /> SMART POS · Checkout</p>
            <div className="flex items-center gap-2"><SyncBadge /><Link href="/pos" className="text-sm font-semibold text-brand">Back online view</Link></div>
          </header>
          <main className="mx-auto w-full max-w-7xl p-3 sm:p-4"><PosScreen {...state.data} businessId={state.businessId} branchId={state.branchId} userId={state.userId} offline snapshotAt={state.savedAt} /></main>
        </OfflineProvider>
      ) : (
        <main className="mx-auto max-w-md space-y-4 p-8 text-center">
          <h1 className="text-2xl font-extrabold">{state === "loading" ? "Loading…" : "This device is not ready for offline selling"}</h1>
          {state === "missing" && <><p className="text-ink-2">Open the checkout once while connected to the internet. The device then saves your products, prices and customers so you can keep selling without a connection.</p>
            <Link href="/pos" className="inline-flex h-12 items-center rounded-control bg-brand px-5 font-semibold text-brand-ink">Open the checkout</Link></>}
        </main>)}
    </div>
  );
}
