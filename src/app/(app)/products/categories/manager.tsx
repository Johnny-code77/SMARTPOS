"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { Badge, EmptyState } from "@/components/ui/misc";
import { createCategory, renameCategory, setCategoryArchived } from "@/app/actions/products";

type Cat = { id: string; name: string; archived: boolean; products: number };
export function CategoryManager({ categories }: { categories: Cat[] }) {
  const router = useRouter(); const [error, setError] = useState<string | null>(null); const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null); const [draft, setDraft] = useState(""); const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true); setError(null); const r = await fn(); setBusy(false);
    if (!r.ok) setError(r.error ?? "Something went wrong."); else router.refresh(); return r.ok;
  }
  return (
    <div className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <Card>
        <form className="flex gap-3" noValidate onSubmit={async (e) => { e.preventDefault(); if (await run(() => createCategory({ name }))) setName(""); }}>
          <Input aria-label="New category name" placeholder="New category, e.g. Groceries" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" loading={busy} className="shrink-0"><Plus className="h-5 w-5" /> Add</Button>
        </form>
      </Card>
      {categories.length === 0 ? <EmptyState title="No categories yet">Add your first category above.</EmptyState> : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {categories.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              {editing === c.id ? (
                <form className="flex flex-1 gap-2" noValidate onSubmit={async (e) => { e.preventDefault(); if (await run(() => renameCategory(c.id, { name: draft }))) setEditing(null); }}>
                  <Input aria-label="Category name" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
                  <Button type="submit" size="sm" loading={busy}>Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                </form>
              ) : (<>
                <div className="min-w-0"><p className="truncate font-semibold">{c.name} {c.archived && <Badge className="ml-1">Archived</Badge>}</p><p className="text-sm text-ink-3">{c.products} active product{c.products === 1 ? "" : "s"}</p></div>
                <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => { setEditing(c.id); setDraft(c.name); }}>Rename</Button>
                  <Button size="sm" variant="ghost" loading={busy} onClick={() => run(() => setCategoryArchived(c.id, !c.archived))}>{c.archived ? "Restore" : "Archive"}</Button></div></>)}
            </div>))}
        </Card>)}
    </div>
  );
}
