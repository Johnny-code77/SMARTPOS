"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
const TABS = [{ href: "/inventory", label: "Stock levels" }, { href: "/inventory/history", label: "Movement history" }, { href: "/inventory/stocktake", label: "Stocktake" }, { href: "/sync-issues", label: "Sync issues" }];
export function InventoryTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Stock sections" className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}
          className={cn("shrink-0 rounded-full px-4 py-2 text-sm font-semibold", path === t.href ? "bg-brand text-brand-ink" : "bg-surface text-ink-2 hover:bg-surface-2 border border-line")}>{t.label}</Link>))}
    </nav>
  );
}
