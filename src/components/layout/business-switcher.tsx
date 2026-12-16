"use client";
import { useTransition } from "react";
import { switchBusiness } from "@/app/actions/business";
export function BusinessSwitcher({ items, activeId }: { items: { id: string; name: string }[]; activeId: string }) {
  const [pending, start] = useTransition();
  return (
    <select aria-label="Switch business" disabled={pending} value={activeId} onChange={(e) => start(() => switchBusiness(e.target.value))}
      className="h-10 max-w-[12rem] truncate rounded-control border border-line bg-surface px-3 text-sm font-semibold">
      {items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  );
}
