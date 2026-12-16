"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";
import { resetSchema } from "@/lib/validators/auth";

type V = { password: string; confirm: string };
export default function ResetPasswordPage() {
  const router = useRouter(); const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<V>({ resolver: zodResolver(resetSchema) });
  async function onSubmit(v: V) {
    setError(null);
    const { error } = await createClient().auth.updateUser({ password: v.password });
    if (error) { setError("This reset link has expired or was already used. Request a new one."); return; }
    router.replace("/"); router.refresh();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div><h1 className="text-3xl font-extrabold tracking-tight">Choose a new password</h1></div>
      {error && <Alert>{error} <Link href="/forgot-password" className="underline">Request a new link</Link></Alert>}
      <Field label="New password" hint="At least 10 characters, with a letter and a number." error={errors.password?.message}>
        {(a) => <Input type="password" autoComplete="new-password" {...a} {...register("password")} />}</Field>
      <Field label="Confirm new password" error={errors.confirm?.message}>{(a) => <Input type="password" autoComplete="new-password" {...a} {...register("confirm")} />}</Field>
      <Button type="submit" className="w-full" loading={isSubmitting}>Save password</Button>
    </form>
  );
}
