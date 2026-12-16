"use client";
import { useState } from "react";

export type Bar = { label: string; value: number; display: string; detail: string };
/** Accessible bar chart: bars are focusable buttons; hover, tap or keyboard focus shows that bar's detail. */
export function BarChart({ data, ariaLabel }: { data: Bar[]; ariaLabel: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value)); const shown = active !== null ? data[active] : null;
  const step = Math.ceil(data.length / 8);
  return (
    <figure aria-label={ariaLabel} className="space-y-3">
      <p className="min-h-6 text-sm font-semibold text-ink-2" aria-live="polite">{shown ? `${shown.detail}: ${shown.display}` : "Tap or hover a bar for details"}</p>
      <div className="flex h-44 items-end gap-1" onMouseLeave={() => setActive(null)}>
        {data.map((d, i) => (
          <button key={d.label + i} type="button" aria-label={`${d.detail}: ${d.display}`} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}
            className="group flex h-full min-w-0 flex-1 items-end rounded-sm">
            <span className={`w-full rounded-t-md transition-colors ${active === i ? "bg-brand" : "bg-brand/55 group-hover:bg-brand"}`}
              style={{ height: d.value > 0 ? `${Math.max(3, (d.value / max) * 100)}%` : "2px", opacity: d.value > 0 ? 1 : 0.35 }} />
          </button>))}
      </div>
      <div className="flex gap-1 text-[11px] text-ink-3" aria-hidden>
        {data.map((d, i) => <span key={d.label + i} className="min-w-0 flex-1 truncate text-center">{i % step === 0 ? d.label : ""}</span>)}
      </div>
    </figure>
  );
}
