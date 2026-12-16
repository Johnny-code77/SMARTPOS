"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes, Home, Package, Settings, ShoppingCart, Store } from "lucide-react";
import { cn } from "@/lib/utils";

// Only screens that exist are listed. New modules add an entry here when they ship.
const ITEMS = [
  { href: "/", label: "Home", icon: Home }, { href: "/pos", label: "Sell", icon: ShoppingCart }, { href: "/products", label: "Products", icon: Package },
  { href: "/inventory", label: "Stock", icon: Boxes }, { href: "/settings", label: "Settings", icon: Settings },
];
const active = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

export function SideNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="hidden w-20 shrink-0 flex-col gap-1 border-r border-line bg-surface p-3 md:flex lg:w-64 lg:p-4">
      <div className="mb-4 flex h-12 items-center justify-center gap-2 text-lg font-bold lg:justify-start lg:px-2"><Store className="h-6 w-6 text-brand" aria-hidden /><span className="hidden lg:inline">SMART POS</span></div>
      {ITEMS.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-label={label} aria-current={active(path, href) ? "page" : undefined}
          className={cn("flex h-12 items-center justify-center gap-3 rounded-control px-3 font-semibold lg:justify-start", active(path, href) ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-surface-2")}>
          <Icon className="h-5 w-5 shrink-0" aria-hidden /><span className="hidden lg:inline">{label}</span>
        </Link>))}
    </nav>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface md:hidden">
      {ITEMS.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={active(path, href) ? "page" : undefined}
          className={cn("flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-semibold", active(path, href) ? "text-brand" : "text-ink-3")}>
          <Icon className="h-6 w-6" aria-hidden />{label}
        </Link>))}
    </nav>
  );
}
