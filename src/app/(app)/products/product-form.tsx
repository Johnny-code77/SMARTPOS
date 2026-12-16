"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import { Field, Input, Select, Toggle } from "@/components/ui/field";
import { formatMoney, parseMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import { parseQty } from "@/lib/validators/inventory";
import { saveProduct, setProductArchived } from "@/app/actions/products";
import type { ProductFormOptions } from "./options";

type VariantForm = { id?: string; name: string; sku: string; barcode: string; price: string; wholesale: string; cost: string; openingQty: string; archived: boolean };
type FormValues = { name: string; categoryId: string; description: string; taxKey: string; trackStock: boolean; imagePath: string | null; branchId: string; variants: VariantForm[] };
export type ProductInitial = {
  id: string; name: string; description: string; categoryId: string; taxKey: string; trackStock: boolean; imagePath: string | null; imageUrl: string | null; archived: boolean;
  variants: { id: string; name: string; sku: string; barcode: string; price: number; wholesale: number | null; cost: number; archived: boolean }[];
};
const toInput = (minor: number | null) => (minor === null ? "" : (minor / 100).toFixed(2));
const blankVariant = (): VariantForm => ({ name: "", sku: "", barcode: "", price: "", wholesale: "", cost: "", openingQty: "", archived: false });

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter(); const [pending, start] = useTransition(); const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" loading={pending} onClick={() => start(async () => { const r = await setProductArchived(id, !archived); if (r.ok) router.refresh(); else setError(r.error); })}>
        {archived ? "Restore product" : "Archive product"}</Button>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    </div>
  );
}

export function ProductForm({ initial, businessId, currency, categories, taxRates, defaultTaxKey, branches, canSetOpeningStock }: ProductFormOptions & { initial?: ProductInitial }) {
  const router = useRouter(); const editing = !!initial; const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null); const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(initial?.imageUrl ?? null); const [saved, setSaved] = useState(false);
  const { register, control, handleSubmit, setValue, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<FormValues>({
    defaultValues: {
      name: initial?.name ?? "", categoryId: initial?.categoryId ?? "", description: initial?.description ?? "", taxKey: initial ? initial.taxKey : (defaultTaxKey ?? ""),
      trackStock: initial?.trackStock ?? true, imagePath: initial?.imagePath ?? null, branchId: branches[0]?.id ?? "",
      variants: initial ? initial.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, barcode: v.barcode, price: toInput(v.price), wholesale: toInput(v.wholesale), cost: toInput(v.cost), openingQty: "", archived: v.archived }))
        : [{ ...blankVariant(), name: "Default" }] } });
  const { fields, append, remove } = useFieldArray({ control, name: "variants" });
  const trackStock = useWatchValue(control, "trackStock"); const variantsWatch = useWatch({ control, name: "variants" });
  const showOpening = !editing && trackStock && canSetOpeningStock;
  const activeCount = variantsWatch.filter((v) => !v.archived).length;

  async function pickImage(file: File | undefined) {
    if (!file) return; setError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return setError("Use a PNG, JPG or WebP image.");
    if (file.size > 3 * 1024 * 1024) return setError("The image must be 3 MB or smaller.");
    setUploading(true);
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[file.type];
    const path = `${businessId}/${crypto.randomUUID()}.${ext}`; const supabase = createClient();
    const { error: upErr } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type });
    setUploading(false); if (upErr) return setError("Image upload failed. Check your connection and try again.");
    setValue("imagePath", path); setPreview(supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
  }

  const onSubmit = handleSubmit(async (v) => {
    setError(null); setSaved(false); let bad = false;
    const variants = v.variants.map((x, i) => {
      const price = parseMoney(x.price); const wholesale = x.wholesale.trim() ? parseMoney(x.wholesale) : null; const cost = x.cost.trim() ? parseMoney(x.cost) : 0;
      const opening = showOpening && x.openingQty.trim() ? parseQty(x.openingQty) : 0;
      if (price === null) { setFieldError(`variants.${i}.price`, { message: "Enter a price like 12.50" }); bad = true; }
      if (x.wholesale.trim() && wholesale === null) { setFieldError(`variants.${i}.wholesale`, { message: "Enter an amount like 10.00" }); bad = true; }
      if (cost === null) { setFieldError(`variants.${i}.cost`, { message: "Enter an amount like 8.00" }); bad = true; }
      if (opening === null) { setFieldError(`variants.${i}.openingQty`, { message: "Enter a quantity (up to 3 decimals)" }); bad = true; }
      return { id: x.id, name: x.name.trim() || "Default", sku: x.sku, barcode: x.barcode, price: price ?? 0, costPrice: cost ?? 0, wholesalePrice: wholesale, openingQty: opening ?? 0, archived: x.archived };
    });
    if (!v.name.trim()) { setFieldError("name", { message: "Enter a product name" }); bad = true; }
    if (bad) return;
    const res = await saveProduct({ id: initial?.id, name: v.name, categoryId: v.categoryId || null, description: v.description, taxKey: v.taxKey || null,
      trackStock: v.trackStock, imagePath: v.imagePath, branchId: showOpening && variants.some((x) => x.openingQty) ? v.branchId || null : null, variants });
    if (!res.ok) { setError(res.error); return; }
    if (editing) { setSaved(true); router.refresh(); } else router.replace(`/products/${res.id}`);
  });

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {error && <Alert>{error}</Alert>}{saved && <Alert tone="ok">Product saved.</Alert>}
      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Details</h2>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-control border border-line bg-surface-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview ? <img src={preview} alt="Product" className="h-full w-full object-cover" /> : <ImagePlus className="h-7 w-7 text-ink-3" aria-hidden />}</div>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickImage(e.target.files?.[0])} />
          <div className="space-y-1"><Button type="button" variant="outline" loading={uploading} onClick={() => fileInput.current?.click()}>{preview ? "Replace image" : "Add image"}</Button>
            {preview && <Button type="button" variant="ghost" size="sm" onClick={() => { setValue("imagePath", null); setPreview(null); }}>Remove</Button>}
            <p className="text-xs text-ink-3">PNG, JPG or WebP, up to 3 MB.</p></div>
        </div>
        <Field label="Product name" error={errors.name?.message}>{(a) => <Input {...a} {...register("name")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">{(a) => <Select {...a} {...register("categoryId")}><option value="">No category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
          <Field label="Tax" hint={taxRates.length ? undefined : "No tax rates configured in Settings."}>{(a) => <Select {...a} {...register("taxKey")}><option value="">No tax</option>{taxRates.map((r) => <option key={r.key} value={r.key}>{r.name} ({r.rate}%)</option>)}</Select>}</Field>
        </div>
        <Field label="Description">{(a) => <textarea rows={3} className="w-full rounded-control border border-line bg-surface px-4 py-3 text-base" {...a} {...register("description")} />}</Field>
        <Toggle label="Track stock" hint="Turn off for services or items you do not count." {...register("trackStock")} />
      </Card>

      <Card className="space-y-4">
        <div><h2 className="text-lg font-bold">Variants and prices</h2>
          <p className="text-sm text-ink-2">Use one variant for simple products. Add more for sizes, colours or weights. Prices in {currency}.</p></div>
        {fields.map((f, i) => (
          <fieldset key={f.id} className={`space-y-3 rounded-control border border-line p-4 ${variantsWatch[i]?.archived ? "opacity-60" : ""}`}>
            <legend className="px-1 text-sm font-bold">{variantsWatch[i]?.name || `Variant ${i + 1}`}{variantsWatch[i]?.archived ? " (archived)" : ""}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Variant name" error={errors.variants?.[i]?.name?.message}>{(a) => <Input placeholder="e.g. Large, Red" {...a} {...register(`variants.${i}.name`)} />}</Field>
              <Field label="SKU">{(a) => <Input autoCapitalize="characters" {...a} {...register(`variants.${i}.sku`)} />}</Field>
              <Field label="Barcode" hint="Type it or scan with a USB scanner.">{(a) => <Input inputMode="numeric" {...a} {...register(`variants.${i}.barcode`)} />}</Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Selling price" error={errors.variants?.[i]?.price?.message}>{(a) => <Input inputMode="decimal" placeholder="0.00" {...a} {...register(`variants.${i}.price`)} />}</Field>
              <Field label="Wholesale price" error={errors.variants?.[i]?.wholesale?.message}>{(a) => <Input inputMode="decimal" placeholder="Optional" {...a} {...register(`variants.${i}.wholesale`)} />}</Field>
              <Field label="Cost price" error={errors.variants?.[i]?.cost?.message}>{(a) => <Input inputMode="decimal" placeholder="0.00" {...a} {...register(`variants.${i}.cost`)} />}</Field>
            </div>
            {showOpening && <Field label="Opening stock" error={errors.variants?.[i]?.openingQty?.message}>{(a) => <Input inputMode="decimal" placeholder="0" {...a} {...register(`variants.${i}.openingQty`)} />}</Field>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ink-3">{(() => { const p = parseMoney(variantsWatch[i]?.price ?? ""), c = parseMoney(variantsWatch[i]?.cost ?? ""); return p !== null && c ? `Margin ${formatMoney(p - c, currency)} (${p > 0 ? Math.round(((p - c) / p) * 100) : 0}%)` : ""; })()}</p>
              {f.id ? <Button type="button" variant="ghost" size="sm" disabled={!variantsWatch[i]?.archived && activeCount <= 1} onClick={() => setValue(`variants.${i}.archived`, !variantsWatch[i]?.archived)}>{variantsWatch[i]?.archived ? "Restore variant" : "Archive variant"}</Button>
                : fields.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => remove(i)}><Trash2 className="h-4 w-4" /> Remove</Button>}
            </div>
          </fieldset>))}
        <Button type="button" variant="outline" onClick={() => append(blankVariant())}><Plus className="h-4 w-4" /> Add variant</Button>
        {editing && <p className="text-xs text-ink-3">Stock quantities are changed from the Stock screen so every change is recorded with a reason.</p>}
      </Card>

      {showOpening && branches.length > 1 && (
        <Card><Field label="Opening stock goes to branch">{(a) => <Select {...a} {...register("branchId")}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field></Card>)}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={isSubmitting || uploading}>{editing ? "Save changes" : "Create product"}</Button>
        <Button type="button" variant="ghost" onClick={() => router.push("/products")}>Cancel</Button>
      </div>
    </form>
  );
}

function useWatchValue<K extends keyof FormValues>(control: import("react-hook-form").Control<FormValues>, name: K): FormValues[K] {
  return useWatch({ control, name }) as FormValues[K];
}
