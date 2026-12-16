import Link from "next/link";
import { WifiOff } from "lucide-react";
export const metadata = { title: "Offline" };
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-8 text-center">
      <WifiOff className="h-10 w-10 text-warn" aria-hidden />
      <h1 className="text-2xl font-extrabold">You are offline</h1>
      <p className="text-ink-2">This screen needs a connection. You can still sell: the checkout works offline and sends sales when you are back online.</p>
      <Link href="/pos-offline" className="inline-flex h-12 items-center rounded-control bg-brand px-5 font-semibold text-brand-ink">Open offline checkout</Link>
    </main>
  );
}
