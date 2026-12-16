import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { Alert } from "@/components/ui/card";
import { BranchesPanel, LogoUploader, ProfileForm, TaxForm } from "./forms";

export const metadata = { title: "Settings" };
export default async function SettingsPage() {
  const { active } = await getAppContext(); const db = await createClient(); const id = active.businessId;
  const [settings, branches, terminals] = await Promise.all([
    db.from("business_settings").select("*").eq("business_id", id).single(),
    db.from("branches").select("id, name, address, phone").eq("business_id", id).order("created_at"),
    db.from("terminals").select("id, name, branch_id").eq("business_id", id).order("created_at"),
  ]);
  if (settings.error || !settings.data) throw new Error("Could not load settings");
  const editable = can(active.permissions, "settings.manage"); const b = active.business;
  const logoUrl = b.logo_path ? db.storage.from("business-logos").getPublicUrl(b.logo_path).data.publicUrl : null;
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-extrabold tracking-tight">Settings</h1>
      {!editable && <Alert tone="info">You can view these settings but only the business owner can change them.</Alert>}
      <LogoUploader businessId={id} logoUrl={logoUrl} editable={editable} />
      <ProfileForm editable={editable} initial={{ name: b.name, legalName: b.legal_name ?? "", address: b.address ?? "", phone: b.phone ?? "", email: b.email ?? "", taxNumber: b.tax_number ?? "" }} />
      <TaxForm editable={editable} initial={{ currency: b.currency, pricesIncludeTax: settings.data.prices_include_tax,
        taxRates: settings.data.tax_rates ?? [], defaultTaxKey: settings.data.default_tax_key ?? "", allowNegativeStock: settings.data.allow_negative_stock }} />
      <BranchesPanel editable={editable} branches={branches.data ?? []} terminals={terminals.data ?? []} />
    </div>
  );
}
