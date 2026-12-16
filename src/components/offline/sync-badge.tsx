"use client";
import Link from "next/link";
import { CloudOff, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOffline } from "./provider";

/** Always-visible connection and sync status. Links to the queue where every unsynced sale can be seen. */
export function SyncBadge() {
  const { online, pending, rejected, syncing } = useOffline();
  const tone = rejected > 0 ? "bg-bad-soft text-bad" : !online ? "bg-warn-soft text-warn" : pending > 0 ? "bg-brand-soft text-brand" : "bg-surface-2 text-ink-2";
  const label = rejected > 0 ? `${rejected} need${rejected === 1 ? "s" : ""} attention` : !online ? (pending ? `Offline · ${pending} to sync` : "Offline") : syncing ? "Syncing…" : pending > 0 ? `${pending} to sync` : "Synced";
  return (
    <Link href="/offline-queue" aria-label={`Connection status: ${label}. Open sync queue`} className={cn("inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold", tone)}>
      {!online ? <CloudOff className="h-4 w-4" aria-hidden /> : <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} aria-hidden />}<span className="hidden sm:inline">{label}</span>
      {(pending > 0 || rejected > 0) && <span className="sm:hidden">{rejected || pending}</span>}
    </Link>
  );
}
