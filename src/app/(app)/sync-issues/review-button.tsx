"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { reviewSyncRecord } from "@/app/actions/sales";
export function ReviewButton({ id }: { id: string }) {
  const router = useRouter(); const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null);
  return (<div className="space-y-1"><Button size="sm" variant="outline" loading={pending} onClick={() => start(async () => { const r = await reviewSyncRecord(id); if (r.ok) router.refresh(); else setErr(r.error); })}>Mark as reviewed</Button>{err && <p role="alert" className="text-sm text-bad">{err}</p>}</div>);
}
