import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = { ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", muted: "bg-surface-2 text-ink-2", brand: "bg-brand-soft text-brand" };
export const Badge = ({ tone = "muted", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof TONES }) =>
  <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold", TONES[tone], className)} {...p} />;

export const StockBadge = ({ status }: { status: string }) =>
  status === "out" ? <Badge tone="bad">Out of stock</Badge> : status === "low" ? <Badge tone="warn">Low stock</Badge>
  : status === "untracked" ? <Badge>Not tracked</Badge> : <Badge tone="ok">In stock</Badge>;

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line px-6 py-10 text-center">
      <p className="text-lg font-bold">{title}</p>{children && <p className="mx-auto mt-1 max-w-md text-ink-2">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-ink-2">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Link styled as a button (server-safe, no JS). */
export function LinkButton({ href, variant = "primary", className, ...p }: React.ComponentProps<typeof Link> & { variant?: "primary" | "outline" | "ghost" }) {
  const v = { primary: "bg-brand text-brand-ink hover:opacity-90", outline: "border border-line bg-surface hover:bg-surface-2", ghost: "text-ink-2 hover:bg-surface-2" }[variant];
  return <Link href={href} className={cn("inline-flex h-12 items-center justify-center gap-2 rounded-control px-5 font-semibold transition-colors", v, className)} {...p} />;
}

export function Pagination({ page, pageSize, total, params, basePath }: { page: number; pageSize: number; total: number; params: Record<string, string | undefined>; basePath: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize)); if (pages <= 1) return null;
  const href = (n: number) => { const q = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => v && k !== "page" && q.set(k, v)); if (n > 1) q.set("page", String(n)); const s = q.toString(); return s ? `${basePath}?${s}` : basePath; };
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 pt-2">
      <LinkButton variant="outline" href={href(Math.max(1, page - 1))} aria-disabled={page <= 1} className={cn("h-10", page <= 1 && "pointer-events-none opacity-40")}><ChevronLeft className="h-4 w-4" /> Previous</LinkButton>
      <span className="text-sm text-ink-2">Page {page} of {pages}</span>
      <LinkButton variant="outline" href={href(Math.min(pages, page + 1))} aria-disabled={page >= pages} className={cn("h-10", page >= pages && "pointer-events-none opacity-40")}>Next <ChevronRight className="h-4 w-4" /></LinkButton>
    </nav>
  );
}
