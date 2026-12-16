import { notFound, redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { one } from "@/lib/storage";
import { PageHeader } from "@/components/ui/misc";
import { loadBranches } from "../branches";
import { isUuid, loadLevel } from "../lookup";
import { AdjustForm } from "./form";

export const metadata = { title: "Adjust stock" };
export default async function AdjustPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active } = await getAppContext();
  if (!can(active.permissions, "inventory.adjust")) redirect("/inventory");
  const db = await createClient(); const { selected } = await loadBranches(db, active, one(sp.branch)); const variant = one(sp.variant);
  if (!selected || !isUuid(variant)) notFound();
  const level = await loadLevel(db, active.businessId, selected.id, variant); if (!level) notFound();
  return (
    <div className="space-y-6">
      <PageHeader title="Adjust stock" subtitle={`${level.product_name}${level.variant_name !== "Default" ? ` · ${level.variant_name}` : ""} at ${selected.name}`} />
      <AdjustForm branchId={selected.id} variantId={variant} current={Number(level.quantity)} reorder={level.reorder_level === null ? null : Number(level.reorder_level)} defaultReorder={Number(level.effective_reorder_level)} />
    </div>
  );
}
