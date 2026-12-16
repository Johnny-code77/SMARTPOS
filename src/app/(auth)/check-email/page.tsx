"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { emailSchema } from "@/lib/validators/auth";

function Inner() {
  const email = useSearchParams().get("email") ?? "";
  const valid = emailSchema.safeParse(email).success;
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function resend() {
    setState("sending");
    const { error } = await createClient().auth.resend({ type: "signup", email, options: { emailRedirectTo: `${location.origin}/auth/callback?next=/onboarding` } });
    setState(error ? "error" : "sent");
  }
  return (
    <div className="space-y-5">
      <MailCheck className="h-10 w-10 text-brand" aria-hidden />
      <h1 className="text-3xl font-extrabold tracking-tight">Check your email</h1>
      <p className="text-ink-2">{valid ? <>We sent a confirmation link to <strong className="text-ink">{email}</strong>.</> : "We sent you a confirmation link."} Open it on this device to finish setting up.</p>
      {state === "sent" && <Alert tone="ok">Sent again. It can take a minute to arrive.</Alert>}
      {state === "error" && <Alert>We could not resend the email. Wait a minute and try again.</Alert>}
      {valid && <Button variant="outline" className="w-full" onClick={resend} loading={state === "sending"}>Resend confirmation email</Button>}
      <Link href="/login" className="block text-sm font-semibold text-brand">Back to sign in</Link>
    </div>
  );
}
export default function CheckEmailPage() { return <Suspense><Inner /></Suspense>; }
