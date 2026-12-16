"use client";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";
import { forgotSchema } from "@/lib/validators/auth";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<{ email: string }>({ resolver: zodResolver(forgotSchema) });
  async function onSubmit({ email }: { email: string }) {
    await createClient().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/callback?next=/reset-password` });
    setSent(true); // same message whether or not the account exists, so emails cannot be probed
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div><h1 className="text-3xl font-extrabold tracking-tight">Reset your password</h1><p className="mt-1 text-ink-2">Enter your email and we will send a reset link.</p></div>
      {sent && <Alert tone="ok">If an account exists for that email, a reset link is on its way.</Alert>}
      <Field label="Email" error={errors.email?.message}>{(a) => <Input type="email" autoComplete="email" inputMode="email" {...a} {...register("email")} />}</Field>
      <Button type="submit" className="w-full" loading={isSubmitting}>Send reset link</Button>
      <Link href="/login" className="block text-sm font-semibold text-brand">Back to sign in</Link>
    </form>
  );
}
