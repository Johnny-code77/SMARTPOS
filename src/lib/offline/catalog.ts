import { getDb } from "./db";
export const catalogKey = (businessId: string, branchId: string) => `${businessId}:${branchId}`;
export async function saveCatalog(businessId: string, branchId: string, data: unknown) {
  await getDb().catalog.put({ key: catalogKey(businessId, branchId), businessId, savedAt: new Date().toISOString(), data });
}
export async function loadCatalog<T>(businessId: string, branchId: string) {
  const row = await getDb().catalog.get(catalogKey(businessId, branchId)); return row ? { data: row.data as T, savedAt: row.savedAt } : null;
}
export const listCatalogs = () => getDb().catalog.toArray();
/** Product, price and customer data is business information: removed from the device on sign-out. Unsynced SALES are kept. */
export const clearCatalogs = () => getDb().catalog.clear();
