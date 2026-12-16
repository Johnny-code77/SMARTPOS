import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, type OutboxItem } from "../src/lib/offline/db";
import { discardItem, enqueueSale, listOutbox, pendingQuantities, recoverInterrupted, retryRejected } from "../src/lib/offline/outbox";
import { syncOutbox, type SendResult } from "../src/lib/offline/sync";
import { clearCatalogs, loadCatalog, saveCatalog } from "../src/lib/offline/catalog";

const summary = { lines: [], subtotal: 0, discount: 0, tax: 0, total: 0, paid: 0, change: 0, due: 0, customerName: null, tenders: [] };
let n = 0;
const sale = (over: Partial<OutboxItem> = {}, variant = "v1", qty = 1) => {
  const id = over.clientSaleId ?? `sale-${++n}`;
  return { clientSaleId: id, businessId: "b1", userId: "u1", branchId: "br1", currency: "LSL" as const, summary,
    payload: { clientSaleId: id, branchId: "br1", terminalId: null, customerId: null, lines: [{ variantId: variant, quantity: qty, discount: 0 }], custom: [], payments: [] }, ...over };
};
const ok = (item: OutboxItem): SendResult => ({ ok: true, sale: { saleId: `s-${item.clientSaleId}`, receiptNumber: "R-1-000001", total: 100, stockConflict: false, priceMismatch: false } });
const status = async (id: string) => (await getDb().outbox.get(id))!.status;

beforeEach(async () => { await getDb().outbox.clear(); await getDb().catalog.clear(); });

describe("outbox", () => {
  it("queues a sale as pending and never duplicates the same clientSaleId", async () => {
    await enqueueSale(sale({ clientSaleId: "dup" })); await enqueueSale(sale({ clientSaleId: "dup" }));
    expect(await listOutbox()).toHaveLength(1); expect(await status("dup")).toBe("pending");
  });
  it("counts units already sold on this device (all unsynced states) per variant", async () => {
    await enqueueSale(sale({}, "v1", 2)); await enqueueSale(sale({}, "v1", 1.5)); await enqueueSale(sale({}, "v2", 1));
    const other = sale({ branchId: "other" }); await enqueueSale(other);
    await enqueueSale(sale({ clientSaleId: "done" })); await getDb().outbox.update("done", { status: "synced" });
    const m = await pendingQuantities("b1", "br1");
    expect(m.get("v1")).toBe(3.5); expect(m.get("v2")).toBe(1); expect(m.size).toBe(2);
  });
  it("puts interrupted items back to pending", async () => {
    await enqueueSale(sale({ clientSaleId: "x" })); await getDb().outbox.update("x", { status: "syncing" });
    expect(await recoverInterrupted()).toBe(1); expect(await status("x")).toBe("pending");
  });
});

describe("sync engine", () => {
  it("sends oldest first and marks confirmed sales synced with the server's receipt", async () => {
    await enqueueSale(sale({ clientSaleId: "a", createdAt: "2026-01-01T10:00:00Z" })); await enqueueSale(sale({ clientSaleId: "b", createdAt: "2026-01-01T09:00:00Z" }));
    const order: string[] = []; const r = await syncOutbox("u1", async (i) => { order.push(i.clientSaleId); return ok(i); });
    expect(order).toEqual(["b", "a"]); expect(r).toMatchObject({ synced: 2, rejected: 0, remaining: 0, stoppedOffline: false });
    expect((await getDb().outbox.get("a"))!.result?.receiptNumber).toBe("R-1-000001");
  });
  it("keeps the sale pending and stops when the network fails (nothing lost)", async () => {
    await enqueueSale(sale({ clientSaleId: "a", createdAt: "2026-01-01T09:00:00Z" })); await enqueueSale(sale({ clientSaleId: "b", createdAt: "2026-01-01T10:00:00Z" }));
    let calls = 0; const r = await syncOutbox("u1", async () => { calls++; throw new Error("offline"); });
    expect(calls).toBe(1); expect(r).toMatchObject({ synced: 0, remaining: 2, stoppedOffline: true });
    expect(await status("a")).toBe("pending"); expect(await status("b")).toBe("pending"); expect((await getDb().outbox.get("a"))!.attempts).toBe(1);
  });
  it("treats retryable server errors (e.g. signed out) like a network failure", async () => {
    await enqueueSale(sale({ clientSaleId: "a" })); const r = await syncOutbox("u1", async () => ({ ok: false, error: "Sign in again", retryable: true }));
    expect(r.stoppedOffline).toBe(true); expect(await status("a")).toBe("pending"); expect((await getDb().outbox.get("a"))!.lastError).toBe("Sign in again");
  });
  it("marks server refusals as rejected WITH the reason, keeps them, and carries on with the rest", async () => {
    await enqueueSale(sale({ clientSaleId: "bad", createdAt: "2026-01-01T09:00:00Z" })); await enqueueSale(sale({ clientSaleId: "good", createdAt: "2026-01-01T10:00:00Z" }));
    const r = await syncOutbox("u1", async (i) => (i.clientSaleId === "bad" ? { ok: false, error: "An item in this sale is no longer available", retryable: false } : ok(i)));
    expect(r).toMatchObject({ synced: 1, rejected: 1 }); expect(await status("bad")).toBe("rejected"); expect(await status("good")).toBe("synced");
    expect((await getDb().outbox.get("bad"))!.lastError).toMatch(/no longer available/);
    expect(await listOutbox()).toHaveLength(2);
  });
  it("a rejected sale can be retried, and is only removed by an explicit discard", async () => {
    await enqueueSale(sale({ clientSaleId: "bad" })); await syncOutbox("u1", async () => ({ ok: false, error: "nope", retryable: false }));
    await retryRejected("bad"); expect(await status("bad")).toBe("pending");
    await syncOutbox("u1", async (i) => ok(i)); expect(await status("bad")).toBe("synced");
    await discardItem("bad"); expect(await listOutbox()).toHaveLength(0);
  });
  it("re-sending after a lost response is safe: the item is just confirmed again", async () => {
    await enqueueSale(sale({ clientSaleId: "a" })); await syncOutbox("u1", async () => { throw new Error("response lost"); });
    const seen: string[] = []; await syncOutbox("u1", async (i) => { seen.push(i.clientSaleId); return ok(i); });
    expect(seen).toEqual(["a"]); expect(await status("a")).toBe("synced");
  });
  it("never sends another user's sales", async () => {
    await enqueueSale(sale({ clientSaleId: "mine" })); await enqueueSale(sale({ clientSaleId: "theirs", userId: "u2" }));
    const seen: string[] = []; await syncOutbox("u1", async (i) => { seen.push(i.clientSaleId); return ok(i); });
    expect(seen).toEqual(["mine"]); expect(await status("theirs")).toBe("pending");
  });
  it("runs one sync at a time", async () => {
    await enqueueSale(sale({ clientSaleId: "a" })); let calls = 0; let release!: () => void; const gate = new Promise<void>((r) => (release = r));
    const send = async (i: OutboxItem) => { calls++; await gate; return ok(i); };
    const p1 = syncOutbox("u1", send); const p2 = syncOutbox("u1", send); release(); await Promise.all([p1, p2]);
    expect(calls).toBe(1);
  });
  it("flags stock conflicts and price mismatches from the server without losing them", async () => {
    await enqueueSale(sale({ clientSaleId: "a" }));
    await syncOutbox("u1", async () => ({ ok: true, sale: { saleId: "s", receiptNumber: "R-1-000002", total: 1600, stockConflict: true, priceMismatch: true } }));
    expect((await getDb().outbox.get("a"))!.result).toMatchObject({ stockConflict: true, priceMismatch: true });
  });
});

describe("catalog cache", () => {
  it("saves and loads a snapshot per branch, and clearing it keeps unsynced sales", async () => {
    await saveCatalog("b1", "br1", { items: [1, 2] }); expect((await loadCatalog<{ items: number[] }>("b1", "br1"))!.data.items).toEqual([1, 2]); expect(await loadCatalog("b1", "br2")).toBeNull();
    await enqueueSale(sale({ clientSaleId: "keep" })); await clearCatalogs();
    expect(await loadCatalog("b1", "br1")).toBeNull(); expect(await listOutbox()).toHaveLength(1);
  });
});
