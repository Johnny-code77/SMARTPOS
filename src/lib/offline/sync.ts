import { emitOutboxChange, getDb, type OutboxItem } from "./db";
import { recoverInterrupted } from "./outbox";

export type SendResult =
  | { ok: true; sale: { saleId: string; receiptNumber: string; total: number; stockConflict: boolean; priceMismatch: boolean } }
  | { ok: false; error: string; retryable: boolean };
export type SyncReport = { synced: number; rejected: number; remaining: number; stoppedOffline: boolean; skipped?: boolean };

let running: Promise<SyncReport> | null = null;

/**
 * Sends queued sales for this user, oldest first. Guarantees:
 *  - a sale is never deleted by syncing: it ends 'synced' (server confirmed) or stays visible as 'pending'/'rejected';
 *  - network trouble (retryable) leaves it 'pending' and stops the run; a server refusal marks it 'rejected' with the reason and moves on;
 *  - the same sale can be sent any number of times: the server returns the original on a repeated clientSaleId;
 *  - only one run at a time (across tabs when the Web Locks API exists).
 */
export function syncOutbox(userId: string, send: (item: OutboxItem) => Promise<SendResult>): Promise<SyncReport> {
  if (running) return running;
  const run = async (): Promise<SyncReport> => {
    await recoverInterrupted();
    const db = getDb(); const report: SyncReport = { synced: 0, rejected: 0, remaining: 0, stoppedOffline: false };
    const queue = (await db.outbox.where("userId").equals(userId).and((i) => i.status === "pending").sortBy("createdAt"));
    for (const item of queue) {
      await db.outbox.update(item.clientSaleId, { status: "syncing", attempts: item.attempts + 1, lastAttemptAt: new Date().toISOString() }); emitOutboxChange();
      let res: SendResult;
      try { res = await send(item); }
      catch { await db.outbox.update(item.clientSaleId, { status: "pending", lastError: "No connection to the server yet." }); report.stoppedOffline = true; break; }
      if (res.ok) { await db.outbox.update(item.clientSaleId, { status: "synced", syncedAt: new Date().toISOString(), lastError: undefined, result: res.sale }); report.synced++; }
      else if (res.retryable) { await db.outbox.update(item.clientSaleId, { status: "pending", lastError: res.error }); report.stoppedOffline = true; break; }
      else { await db.outbox.update(item.clientSaleId, { status: "rejected", lastError: res.error }); report.rejected++; }
      emitOutboxChange();
    }
    report.remaining = await db.outbox.where("userId").equals(userId).and((i) => i.status === "pending" || i.status === "syncing").count();
    emitOutboxChange(); return report;
  };
  const guarded = async (): Promise<SyncReport> => {
    const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (!locks) return run();
    const out = await locks.request("smartpos-sync", { ifAvailable: true }, async (lock) => (lock ? run() : null));
    return out ?? { synced: 0, rejected: 0, remaining: 0, stoppedOffline: false, skipped: true };
  };
  running = guarded().finally(() => { running = null; });
  return running;
}
