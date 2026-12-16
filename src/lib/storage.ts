import type { SupabaseClient } from "@supabase/supabase-js";
export const imageUrl = (db: SupabaseClient, bucket: "product-images" | "business-logos", path: string | null) =>
  path ? db.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
/** Strips characters that have meaning inside a PostgREST filter string. */
export const safeSearch = (q: string) => q.replace(/[,()%*\\"']/g, " ").trim().slice(0, 60);
export const PAGE_SIZE = 24;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
export const pageNum = (v: string | undefined) => Math.max(1, Math.min(10_000, Number.parseInt(v ?? "1", 10) || 1));
