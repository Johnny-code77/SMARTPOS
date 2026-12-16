import { Store } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,34rem)]">
      <aside className="hidden flex-col justify-between bg-brand p-12 text-brand-ink lg:flex">
        <div className="flex items-center gap-3 text-xl font-bold"><Store className="h-7 w-7" aria-hidden /> SMART POS</div>
        <div className="max-w-md space-y-4">
          <p className="text-5xl font-extrabold leading-[1.05] tracking-tight">Close every day knowing the till is right.</p>
          <p className="text-lg opacity-85">Sales, stock, customers and cash in one place, built for shops that keep trading when the network drops.</p>
        </div>
        <p className="text-sm opacity-70">Prices in Maloti (LSL) or Rand (ZAR). Each business&apos;s data stays private to that business.</p>
      </aside>
      <main className="safe-top flex min-h-dvh flex-col px-5 pb-8 pt-4 sm:px-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 text-lg font-bold lg:hidden"><Store className="h-6 w-6 text-brand" aria-hidden /> SMART POS</div>
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">{children}</div>
      </main>
    </div>
  );
}
