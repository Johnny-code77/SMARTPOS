"use client";
import { useRef } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDb } from "@/lib/offline/db";
import { clearCatalogs } from "@/lib/offline/catalog";
import { LAST_CONTEXT_KEY } from "@/components/offline/provider";

/** Signing out removes cached product/customer data from the device. Unsynced sales are KEPT and sync after the next sign-in. */
export function SignOutButton() {
  const form = useRef<HTMLFormElement>(null);
  async function onClick() {
    let unsynced = 0; try { unsynced = await getDb().outbox.where("status").anyOf("pending", "syncing", "rejected").count(); } catch { /* ignore */ }
    if (unsynced > 0 && !window.confirm(`${unsynced} sale${unsynced === 1 ? " has" : "s have"} not reached the server yet. They stay safely on this device and will be sent after you sign in again. Sign out now?`)) return;
    try { await clearCatalogs(); localStorage.removeItem(LAST_CONTEXT_KEY); } catch { /* ignore */ }
    form.current?.requestSubmit();
  }
  return (<form ref={form} action="/auth/signout" method="post"><Button variant="ghost" size="icon" type="button" aria-label="Sign out" onClick={onClick}><LogOut className="h-5 w-5" /></Button></form>);
}
