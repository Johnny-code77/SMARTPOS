import Dexie, { type Table } from "dexie";

export type OutboxStatus = "pending" | "syncing" | "synced" | "rejected";
export type SalePayload = {
  clientSaleId: string; branchId: string; terminalId: string | null; customerId: string | null; notes?: string;
  lines: { variantId: string; quantity: number; discount: number }[];
  custom: { name: string; unitPrice: number; quantity: number; taxKey: string | null }[];
  payments: { method: "cash" | "card" | "mobile_money" | "bank_transfer"; amount: number; reference?: string }[];
  offlineCreatedAt?: string; expectedTotal?: number;
};
/** Everything needed to show a provisional receipt without the server. */
export type SaleSummary = {
  lines: { name: string; quantity: number; total: number }[]; subtotal: number; discount: number; tax: number; total: number;
  paid: number; change: number; due: number; customerName: string | null; tenders: { method: string; amount: number; reference?: string }[];
};
export type OutboxItem = {
  clientSaleId: string; businessId: string; userId: string; branchId: string; currency: "LSL" | "ZAR"; createdAt: string;
  payload: SalePayload; summary: SaleSummary; status: OutboxStatus; attempts: number;
  lastError?: string; lastAttemptAt?: string; syncedAt?: string;
  result?: { saleId: string; receiptNumber: string; total: number; stockConflict: boolean; priceMismatch: boolean };
};
export type CatalogSnapshot = { key: string; businessId: string; savedAt: string; data: unknown };

class PosDb extends Dexie {
  outbox!: Table<OutboxItem, string>; catalog!: Table<CatalogSnapshot, string>;
  constructor() {
    super("smartpos");
    this.version(1).stores({ outbox: "clientSaleId, businessId, userId, status, createdAt", catalog: "key, businessId" });
  }
}
let instance: PosDb | null = null;
/** Created lazily so importing this module during server rendering never touches IndexedDB. */
export const getDb = () => (instance ??= new PosDb());
export const OUTBOX_EVENT = "smartpos:outbox";
export const emitOutboxChange = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTBOX_EVENT)); };
