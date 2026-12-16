import type { SupabaseClient } from "@supabase/supabase-js";
import type { Membership } from "@/lib/session";
/** Branches the user can work in. Users tied to one branch only see that branch. */
export async function loadBranches(db: SupabaseClient, active: Membership, requested?: string) {
  const { data } = await db.from("branches").select("id, name").eq("business_id", active.businessId).eq("is_active", true).order("created_at");
  const all = (data ?? []) as { id: string; name: string }[];
  const usable = active.branchId ? all.filter((b) => b.id === active.branchId) : all;
  const selected = usable.find((b) => b.id === requested) ?? usable[0] ?? null;
  return { all, usable, selected };
}
