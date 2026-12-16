import { redirect } from "next/navigation";
import { Store } from "lucide-react";
import { getMemberships } from "@/lib/session";
import { OnboardingForm } from "./form";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = { title: "Set up your business" };
export default async function OnboardingPage() {
  const { memberships, fullName } = await getMemberships();
  if (memberships.length > 0) redirect("/");
  return (
    <main className="safe-top mx-auto min-h-dvh max-w-xl px-5 pb-10 pt-4">
      <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-lg font-bold"><Store className="h-6 w-6 text-brand" aria-hidden /> SMART POS</div><ThemeToggle /></div>
      <h1 className="mt-8 text-3xl font-extrabold tracking-tight">{fullName ? `Welcome, ${fullName.split(" ")[0]}.` : "Welcome."} Set up your business.</h1>
      <p className="mt-2 text-ink-2">This takes a minute. You can change everything later in Settings, and add branches, staff and a logo afterwards.</p>
      <OnboardingForm />
    </main>
  );
}
