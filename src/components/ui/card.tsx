import { cn } from "@/lib/utils";
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) =>
  <div className={cn("rounded-card border border-line bg-surface p-5 sm:p-6", className)} {...p} />;
export function Alert({ tone = "bad", className, ...p }: React.HTMLAttributes<HTMLDivElement> & { tone?: "bad" | "ok" | "warn" | "info" }) {
  const t = { bad: "bg-bad-soft text-bad", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", info: "bg-brand-soft text-brand" }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} className={cn("rounded-control px-4 py-3 text-sm font-medium", t, className)} {...p} />;
}
