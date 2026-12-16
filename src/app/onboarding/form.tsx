"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import { Field, Input, Select, Toggle } from "@/components/ui/field";
import { createBusiness } from "@/app/actions/business";
import { CURRENCIES } from "@/lib/money";

type V = { name: string; address: string; phone: string; email: string; currency: "LSL" | "ZAR"; chargesTax: boolean; taxName: string; taxRate: string; pricesIncludeTax: boolean };

export function OnboardingForm() {
  const router = useRouter(); const [error, setError] = useState<string | null>(null);
  const { register, control, handleSubmit, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<V>({
    defaultValues: { currency: "LSL", chargesTax: false, pricesIncludeTax: true, taxName: "", taxRate: "" } });
  const chargesTax = useWatch({ control, name: "chargesTax" });
  async function onSubmit(v: V) {
    setError(null);
    const res = await createBusiness({ ...v, taxRate: v.taxRate === "" ? undefined : v.taxRate });
    if (res.ok) { router.replace("/"); router.refresh(); return; }
    setError(res.error);
    Object.entries(res.fieldErrors ?? {}).forEach(([k, message]) => setFieldError(k as keyof V, { message }));
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-5" noValidate>
      {error && <Alert>{error}</Alert>}
      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Business details</h2>
        <Field label="Business name" error={errors.name?.message}>{(a) => <Input autoComplete="organization" {...a} {...register("name")} />}</Field>
        <Field label="Address" error={errors.address?.message}>{(a) => <Input autoComplete="street-address" {...a} {...register("address")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone?.message}>{(a) => <Input type="tel" autoComplete="tel" {...a} {...register("phone")} />}</Field>
          <Field label="Business email" error={errors.email?.message}>{(a) => <Input type="email" inputMode="email" {...a} {...register("email")} />}</Field>
        </div>
      </Card>
      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Currency and tax</h2>
        <Field label="Currency" hint="Cannot be changed once you add products or record sales.">
          {(a) => <Select {...a} {...register("currency")}>{Object.entries(CURRENCIES).map(([c, d]) => <option key={c} value={c}>{d.name} ({d.symbol})</option>)}</Select>}</Field>
        <Toggle label="I charge sales tax" hint="Turn on only if your business is registered to charge it." {...register("chargesTax")} />
        {chargesTax && (<>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tax name" error={errors.taxName?.message}>{(a) => <Input placeholder="e.g. VAT" {...a} {...register("taxName")} />}</Field>
            <Field label="Rate (%)" error={errors.taxRate?.message}>{(a) => <Input inputMode="decimal" {...a} {...register("taxRate")} />}</Field>
          </div>
          <Toggle label="Prices already include tax" hint="Off means tax is added on top at checkout." {...register("pricesIncludeTax")} />
        </>)}
      </Card>
      <Button type="submit" className="w-full" loading={isSubmitting}>Create business</Button>
    </form>
  );
}
