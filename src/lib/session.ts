import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { CurrencyCode } from "@/lib/money";

export type BusinessRow = {
  id: string; name: string; currency: CurrencyCode; logo_path: string | null; legal_name: string | null;
  address: string | null; phone: string | null; email: string | null; tax_number: string | null;
};
export type Membership = { businessId: string; branchId: string | null; roleKey: string; roleName: string; permissions: string[]; business: BusinessRow };
export type AppContext = { userId: string; email: string; fullName: string; memberships: Membership[]; active: Membership };

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/** Loads the signed-in user and their memberships. Everything is read through RLS, so a user can only ever see their own. */
export const getMemberships = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.from("business_memberships")
    .select("business_id, branch_id, roles(key, name, role_permissions(permission_key)), businesses(id, name, currency, logo_path, legal_name, address, phone, email, tax_number)")
    .eq("status", "active").order("created_at");
  if (error) throw new Error("Could not load your businesses");
  const memberships: Membership[] = (data ?? []).flatMap((m) => {
    const role = one(m.roles as never) as { key: string; name: string; role_permissions: { permission_key: string }[] } | null;
    const business = one(m.businesses as never) as BusinessRow | null;
    if (!role || !business) return [];
    return [{ businessId: m.business_id, branchId: m.branch_id, roleKey: role.key, roleName: role.name,
      permissions: role.role_permissions.map((p) => p.permission_key), business }];
  });
  const { data: profile } = await supabase.from("users").select("full_name").eq("id", user.id).maybeSingle();
  return { user, memberships, fullName: profile?.full_name ?? "" };
});

/** For pages inside the app shell. Sends users without a business to onboarding. */
export const getAppContext = cache(async (): Promise<AppContext> => {
  const { user, memberships, fullName } = await getMemberships();
  if (memberships.length === 0) redirect("/onboarding");
  const chosen = (await cookies()).get("active_business")?.value;
  const active = memberships.find((m) => m.businessId === chosen) ?? memberships[0];
  return { userId: user.id, email: user.email ?? "", fullName, memberships, active };
});
