import { getAppContext } from "@/lib/session";
import { BottomNav, SideNav } from "@/components/layout/nav";
import { BusinessSwitcher } from "@/components/layout/business-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { OfflineProvider } from "@/components/offline/provider";
import { SyncBadge } from "@/components/offline/sync-badge";
import { SignOutButton } from "@/components/layout/sign-out-button";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext();
  return (
    <OfflineProvider userId={ctx.userId}>
    <div className="flex min-h-dvh">
      <SideNav />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="safe-top sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-2 backdrop-blur sm:px-6">
          {ctx.memberships.length > 1
            ? <BusinessSwitcher activeId={ctx.active.businessId} items={ctx.memberships.map((m) => ({ id: m.businessId, name: m.business.name }))} />
            : <p className="truncate font-bold">{ctx.active.business.name}</p>}
          <div className="flex items-center gap-1">
            <span className="hidden text-sm text-ink-3 sm:inline">{ctx.active.roleName}</span>
            <SyncBadge />
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-10">{children}</main>
      </div>
      <BottomNav />
    </div>
    </OfflineProvider>
  );
}
