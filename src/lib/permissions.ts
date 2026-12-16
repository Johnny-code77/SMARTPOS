/** Mirrors the permission keys seeded in supabase/migrations/0002_security.sql. The database is the real gatekeeper;
 *  these checks only decide what the UI shows. */
export const PERMISSIONS = [
  "products.manage", "inventory.adjust", "sales.create", "sales.discount", "sales.custom_item", "sales.cancel",
  "sales.refund", "customers.manage", "suppliers.manage", "purchases.manage", "expenses.create", "expenses.approve",
  "reports.view", "finance.view", "shifts.operate", "shifts.manage", "staff.manage", "settings.manage", "audit.view",
  "vouchers.manage", "data.export",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const can = (granted: readonly string[], p: Permission) => granted.includes(p);
