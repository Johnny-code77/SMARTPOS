import type { SupabaseClient } from "@supabase/supabase-js";
const UUID = /^[0-9a-f-]{36}$/i; export const isUuid = (s: string | undefined): s is string => !!s && UUID.test(s);
/** One variant's stock row at one branch (null if not found or not stock-tracked). */
export async function loadLevel(db: SupabaseClient, business: string, branch: string, variant: string) {
  const { data } = await db.from("stock_levels").select("variant_id, product_name, variant_name, sku, quantity, reorder_level, effective_reorder_level, track_stock")
    .eq("business_id", business).eq("branch_id", branch).eq("variant_id", variant).maybeSingle();
  return data && data.track_stock ? data as { variant_id: string; product_name: string; variant_name: string; sku: string | null; quantity: number; reorder_level: number | null; effective_reorder_level: number; track_stock: boolean } : null;
}
