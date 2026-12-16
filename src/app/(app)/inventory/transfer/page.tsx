import { notFound, redirect } from "next/navigation";
import { getAppContext } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { one } from "@/lib/storage";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { loadBranches } from "../branches";
import { isUuid, loadLevel } from "../lookup";
import { TransferForm } from "./form";

export const metadata = { title: "Transfer stock" };
export default async function TransferPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams; const { active } = await getAppContext();
  if (!can(active.permissions, "inventory.adjust")) redirect("/inventory");
  const db = await createClient(); const { all, selected } = await loadBranches(db, active, one(sp.from)); const variant = one(sp.variant);
  if (!selected || !isUuid(variant)) notFound();
  if (all.length < 2) return <EmptyState title="Add a second branch first">Stock transfers move items between branches. Add another branch in Settings.</EmptyState>;
  const level = await loadLevel(db, active.businessId, selected.id, variant); if (!level) notFound();
  return (
    <div className="space-y-6">
      <PageHeader title="Transfer stock" subtitle={`${level.product_name}${level.variant_name !== "Default" ? ` · ${level.variant_name}` : ""}`} />
      <TransferForm variantId={variant} fromId={selected.id} available={Number(level.quantity)} branches={all} />
    </div>
  );
}
