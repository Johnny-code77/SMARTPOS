import { emitOutboxChange, getDb, type OutboxItem } from "./db";

export type NewOutboxItem = Omit<OutboxItem, "status" | "attempts" | "createdAt"> & { createdAt?: string };

/** Stores a sale on the device. Idempotent: queueing the same clientSaleId twice keeps the first copy. */
export async function enqueueSale(input: NewOutboxItem): Promise<OutboxItem> {
  const db = getDb(); const existing = await db.outbox.get(input.clientSaleId); if (existing) return existing;
  const item: OutboxItem = { ...input, createdAt: input.createdAt ?? new Date().toISOString(), status: "pending", attempts: 0 };
  await db.outbox.add(item); emitOutboxChange(); return item;
}
export const listOutbox = async (): Promise<OutboxItem[]> => (await getDb().outbox.orderBy("createdAt").toArray());
export const getOutboxItem = (id: string) => getDb().outbox.get(id);

/** A crash or tab close mid-request leaves items 'syncing'. Safe to retry: the server de-duplicates on clientSaleId. */
export async function recoverInterrupted() {
  const n = await getDb().outbox.where("status").equals("syncing").modify({ status: "pending" }); if (n) emitOutboxChange(); return n;
}
/** Units already sold on THIS device but not yet confirmed by the server, per variant. Subtracted from displayed stock while offline. */
export async function pendingQuantities(businessId: string, branchId: string): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const it of await getDb().outbox.where("businessId").equals(businessId).toArray()) {
    if (it.status === "synced" || it.branchId !== branchId) continue;
    for (const l of it.payload.lines) m.set(l.variantId, Math.round(((m.get(l.variantId) ?? 0) + l.quantity) * 1000) / 1000);
  }
  return m;
}
export async function retryRejected(id: string) {
  await getDb().outbox.where("clientSaleId").equals(id).and((i) => i.status === "rejected").modify({ status: "pending", lastError: undefined }); emitOutboxChange();
}
/** Only ever called after the person explicitly confirms. Rejected sales are otherwise kept. */
export async function discardItem(id: string) { await getDb().outbox.delete(id); emitOutboxChange(); }
export async function purgeSyncedOlderThan(days: number) {
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  await getDb().outbox.where("status").equals("synced").and((i) => (i.syncedAt ?? "") < cutoff).delete(); emitOutboxChange();
}
