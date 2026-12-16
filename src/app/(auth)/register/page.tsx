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
import { registerSchema, type RegisterInput } from "@/lib/validators/auth";

export default function RegisterPage() {
  const router = useRouter(); const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });
  async function onSubmit(v: RegisterInput) {
    setError(null);
    const { data, error } = await createClient().auth.signUp({
      email: v.email, password: v.password,
      options: { data: { full_name: v.fullName }, emailRedirectTo: `${location.origin}/auth/callback?next=/onboarding` },
    });
    if (error) { setError(error.message || "We could not create your account. Try again."); return; }
    if (data.session) { router.replace("/onboarding"); router.refresh(); return; }  // email confirmation disabled
    router.replace(`/check-email?email=${encodeURIComponent(v.email)}`);
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div><h1 className="text-3xl font-extrabold tracking-tight">Create your account</h1>
        <p className="mt-1 text-ink-2">You will set up your business in the next step.</p></div>
      {error && <Alert>{error}</Alert>}
      <Field label="Your full name" error={errors.fullName?.message}>{(a) => <Input autoComplete="name" {...a} {...register("fullName")} />}</Field>
      <Field label="Email" error={errors.email?.message}>{(a) => <Input type="email" autoComplete="email" inputMode="email" {...a} {...register("email")} />}</Field>
      <Field label="Password" hint="At least 10 characters, with a letter and a number." error={errors.password?.message}>
        {(a) => <Input type="password" autoComplete="new-password" {...a} {...register("password")} />}</Field>
      <Field label="Confirm password" error={errors.confirm?.message}>{(a) => <Input type="password" autoComplete="new-password" {...a} {...register("confirm")} />}</Field>
      <Button type="submit" className="w-full" loading={isSubmitting}>Create account</Button>
      <p className="text-sm text-ink-2">Already registered? <Link href="/login" className="font-semibold text-brand">Sign in</Link></p>
    </form>
  );
}
