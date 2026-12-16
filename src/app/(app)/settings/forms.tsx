"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import { Field, Input, Select, Toggle } from "@/components/ui/field";
import { CURRENCIES } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { createBranch, createTerminal, setLogoPath, updateProfile, updateTaxSettings, type ActionResult } from "@/app/actions/business";

function useSave() {
  const router = useRouter(); const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  return { msg, run: async (fn: () => Promise<ActionResult>, okText = "Saved.") => {
    const res = await fn(); setMsg(res.ok ? { tone: "ok", text: okText } : { tone: "bad", text: res.error }); if (res.ok) router.refresh(); return res; } };
}
const Msg = ({ m }: { m: { tone: "ok" | "bad"; text: string } | null }) => (m ? <Alert tone={m.tone}>{m.text}</Alert> : null);

export function ProfileForm({ initial, editable }: { editable: boolean; initial: Record<"name" | "legalName" | "address" | "phone" | "email" | "taxNumber", string> }) {
  const { msg, run } = useSave();
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ defaultValues: initial });
  const onSubmit = handleSubmit(async (v) => { const r = await run(() => updateProfile(v));
    if (!r.ok) Object.entries(r.fieldErrors ?? {}).forEach(([k, message]) => setError(k as keyof typeof initial, { message })); });
  return (
    <Card><form onSubmit={onSubmit} className="space-y-4" noValidate>
      <h2 className="text-lg font-bold">Business profile</h2>
      <Msg m={msg} />
      <fieldset disabled={!editable} className="space-y-4">
        <Field label="Business name" error={errors.name?.message}>{(a) => <Input {...a} {...register("name")} />}</Field>
        <Field label="Legal name" hint="Shown on receipts if different from the business name." error={errors.legalName?.message}>{(a) => <Input {...a} {...register("legalName")} />}</Field>
        <Field label="Address" error={errors.address?.message}>{(a) => <Input {...a} {...register("address")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone?.message}>{(a) => <Input type="tel" {...a} {...register("phone")} />}</Field>
          <Field label="Email" error={errors.email?.message}>{(a) => <Input type="email" {...a} {...register("email")} />}</Field>
        </div>
        <Field label="Tax registration number" error={errors.taxNumber?.message}>{(a) => <Input {...a} {...register("taxNumber")} />}</Field>
      </fieldset>
      {editable && <Button type="submit" loading={isSubmitting}>Save profile</Button>}
    </form></Card>
  );
}

type Rate = { key: string; name: string; rate: number | string };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "tax";
export function TaxForm({ initial, editable }: { editable: boolean; initial: { currency: "LSL" | "ZAR"; pricesIncludeTax: boolean; taxRates: Rate[]; defaultTaxKey: string; allowNegativeStock: boolean } }) {
  const { msg, run } = useSave();
  const { register, control, handleSubmit, formState: { isSubmitting } } = useForm({ defaultValues: initial });
  const { fields, append, remove } = useFieldArray({ control, name: "taxRates" });
  const rates = useWatch({ control, name: "taxRates" });
  const onSubmit = handleSubmit((v) => {
    const used = new Set<string>();
    const taxRates = v.taxRates.map((r) => { let key = r.key || slug(r.name), n = 1; while (used.has(key)) key = `${slug(r.name)}-${++n}`; used.add(key); return { ...r, key, rate: Number(r.rate) }; });
    const def = taxRates.find((r) => r.key === v.defaultTaxKey)?.key ?? null;
    return run(() => updateTaxSettings({ ...v, taxRates, defaultTaxKey: def }));
  });
  return (
    <Card><form onSubmit={onSubmit} className="space-y-4" noValidate>
      <h2 className="text-lg font-bold">Currency, tax and stock</h2>
      <Msg m={msg} />
      <fieldset disabled={!editable} className="space-y-4">
        <Field label="Currency" hint="Locked once products, sales or expenses exist.">{(a) => <Select {...a} {...register("currency")}>{Object.entries(CURRENCIES).map(([c, d]) => <option key={c} value={c}>{d.name} ({d.symbol})</option>)}</Select>}</Field>
        <Toggle label="Prices include tax" hint="Off means tax is added on top at checkout." {...register("pricesIncludeTax")} />
        <div className="space-y-3">
          <p className="text-sm font-semibold">Tax rates</p>
          {fields.length === 0 && <p className="text-sm text-ink-3">No tax rates. Sales will be recorded without tax.</p>}
          {fields.map((f, i) => (
            <div key={f.id} className="flex items-end gap-2">
              <div className="flex-1"><Field label="Name">{(a) => <Input {...a} {...register(`taxRates.${i}.name`)} />}</Field></div>
              <div className="w-28"><Field label="Rate (%)">{(a) => <Input inputMode="decimal" {...a} {...register(`taxRates.${i}.rate`)} />}</Field></div>
              {editable && <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${rates[i]?.name || "tax rate"}`} onClick={() => remove(i)}><Trash2 className="h-5 w-5" /></Button>}
            </div>))}
          {editable && <Button type="button" variant="outline" size="sm" onClick={() => append({ key: "", name: "", rate: "" })}><Plus className="h-4 w-4" /> Add tax rate</Button>}
        </div>
        {rates.length > 0 && <Field label="Default tax rate" hint="Applied to new products unless you choose another.">
          {(a) => <Select {...a} {...register("defaultTaxKey")}><option value="">None</option>{rates.filter((r) => r.name).map((r) => <option key={r.key || slug(r.name)} value={r.key || slug(r.name)}>{r.name} ({r.rate}%)</option>)}</Select>}</Field>}
        <Toggle label="Allow selling below zero stock" hint="Leave off unless you sell items before recording their arrival." {...register("allowNegativeStock")} />
      </fieldset>
      {editable && <Button type="submit" loading={isSubmitting}>Save currency and tax</Button>}
    </form></Card>
  );
}

export function LogoUploader({ businessId, logoUrl, editable }: { businessId: string; logoUrl: string | null; editable: boolean }) {
  const { msg, run } = useSave(); const input = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false);
  async function onPick(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return void run(async () => ({ ok: false, error: "Use a PNG, JPG or WebP image." }));
    if (file.size > 2 * 1024 * 1024) return void run(async () => ({ ok: false, error: "The logo must be 2 MB or smaller." }));
    setBusy(true);
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[file.type];
    const path = `${businessId}/logo-${Date.now()}.${ext}`;
    const { error } = await createClient().storage.from("business-logos").upload(path, file, { contentType: file.type, upsert: false });
    if (error) await run(async () => ({ ok: false, error: "Upload failed. Check your connection and try again." }));
    else await run(() => setLogoPath(path), "Logo updated.");
    setBusy(false); if (input.current) input.current.value = "";
  }
  return (
    <Card className="flex flex-wrap items-center gap-4">
      <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-control border border-line bg-surface-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoUrl ? <img src={logoUrl} alt="Business logo" className="h-full w-full object-contain" /> : <ImagePlus className="h-7 w-7 text-ink-3" aria-hidden />}
      </div>
      <div className="min-w-0 flex-1 space-y-2"><h2 className="text-lg font-bold">Logo</h2><p className="text-sm text-ink-2">Printed on receipts. PNG, JPG or WebP, up to 2 MB.</p><Msg m={msg} /></div>
      {editable && <><input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onPick(e.target.files?.[0])} />
        <Button variant="outline" onClick={() => input.current?.click()} loading={busy}>{logoUrl ? "Replace logo" : "Upload logo"}</Button></>}
    </Card>
  );
}

export function BranchesPanel({ branches, terminals, editable }: { editable: boolean; branches: { id: string; name: string; address: string | null }[]; terminals: { id: string; name: string; branch_id: string }[] }) {
  const { msg, run } = useSave();
  const b = useForm({ defaultValues: { name: "", address: "", phone: "" } });
  const t = useForm({ defaultValues: { branchId: branches[0]?.id ?? "", name: "" } });
  return (
    <Card className="space-y-5">
      <h2 className="text-lg font-bold">Branches and terminals</h2>
      <Msg m={msg} />
      <ul className="space-y-3">{branches.map((br) => (
        <li key={br.id} className="rounded-control border border-line p-3">
          <p className="font-semibold">{br.name}</p>{br.address && <p className="text-sm text-ink-2">{br.address}</p>}
          <p className="mt-1 text-sm text-ink-3">Terminals: {terminals.filter((x) => x.branch_id === br.id).map((x) => x.name).join(", ") || "none"}</p>
        </li>))}</ul>
      {editable && (<>
        <form noValidate className="space-y-3 border-t border-line pt-4" onSubmit={b.handleSubmit(async (v) => { const r = await run(() => createBranch(v), "Branch added."); if (r.ok) b.reset(); else Object.entries(r.fieldErrors ?? {}).forEach(([k, message]) => b.setError(k as "name", { message })); })}>
          <p className="text-sm font-semibold">Add a branch</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Branch name" error={b.formState.errors.name?.message}>{(a) => <Input {...a} {...b.register("name")} />}</Field>
            <Field label="Address">{(a) => <Input {...a} {...b.register("address")} />}</Field>
          </div>
          <Button type="submit" variant="outline" loading={b.formState.isSubmitting}><Plus className="h-4 w-4" /> Add branch</Button>
        </form>
        <form noValidate className="space-y-3 border-t border-line pt-4" onSubmit={t.handleSubmit(async (v) => { const r = await run(() => createTerminal(v), "Terminal added."); if (r.ok) t.setValue("name", ""); else Object.entries(r.fieldErrors ?? {}).forEach(([k, message]) => t.setError(k as "name", { message })); })}>
          <p className="text-sm font-semibold">Add a terminal</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Branch">{(a) => <Select {...a} {...t.register("branchId")}>{branches.map((br) => <option key={br.id} value={br.id}>{br.name}</option>)}</Select>}</Field>
            <Field label="Terminal name" error={t.formState.errors.name?.message}>{(a) => <Input placeholder="e.g. Till 2" {...a} {...t.register("name")} />}</Field>
          </div>
          <Button type="submit" variant="outline" loading={t.formState.isSubmitting}><Plus className="h-4 w-4" /> Add terminal</Button>
        </form>
      </>)}
    </Card>
  );
}
