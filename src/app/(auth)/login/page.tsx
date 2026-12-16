"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";
import { loginSchema, type LoginInput } from "@/lib/validators/auth";

function LoginForm() {
  const router = useRouter(); const linkFailed = useSearchParams().get("error") === "link";
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });
  async function onSubmit(v: LoginInput) {
    setError(null);
    const { error } = await createClient().auth.signInWithPassword(v);
    if (error) {
      setError(/confirm/i.test(error.message) ? "Verify your email first. Check your inbox for the confirmation link."
        : "That email and password do not match. Check them and try again.");
      return;
    }
    router.replace("/"); router.refresh();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div><h1 className="text-3xl font-extrabold tracking-tight">Sign in</h1><p className="mt-1 text-ink-2">Welcome back. Pick up where you left off.</p></div>
      {linkFailed && !error && <Alert tone="warn">That email link has expired or was already used. Sign in, or request a new link.</Alert>}
      {error && <Alert>{error}</Alert>}
      <Field label="Email" error={errors.email?.message}>{(a) => <Input type="email" autoComplete="email" inputMode="email" {...a} {...register("email")} />}</Field>
      <Field label="Password" error={errors.password?.message}>{(a) => <Input type="password" autoComplete="current-password" {...a} {...register("password")} />}</Field>
      <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/forgot-password" className="font-semibold text-brand">Forgot password?</Link>
        <Link href="/register" className="font-semibold text-brand">Create a business account</Link>
      </div>
    </form>
  );
}

export default function LoginPage() { return <Suspense><LoginForm /></Suspense>; }
