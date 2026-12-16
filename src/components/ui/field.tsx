import { forwardRef, useId } from "react";
import { cn } from "@/lib/utils";

const control = "w-full h-12 rounded-control border border-line bg-surface px-4 text-base text-ink placeholder:text-ink-3 aria-[invalid=true]:border-bad disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} className={cn(control, className)} {...p} />);
Input.displayName = "Input";
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...p }, ref) => <select ref={ref} className={cn(control, "appearance-auto", className)} {...p} />);
Select.displayName = "Select";

/** Label + control + error/hint wired together for screen readers. Pass a render-prop to receive the control's id/aria props. */
export function Field({ label, error, hint, children }: {
  label: string; error?: string; hint?: string;
  children: (a: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId(); const msg = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-ink">{label}</label>
      {children({ id, "aria-invalid": !!error, "aria-describedby": msg })}
      {error ? <p id={`${id}-err`} role="alert" className="text-sm text-bad">{error}</p>
        : hint ? <p id={`${id}-hint`} className="text-sm text-ink-3">{hint}</p> : null}
    </div>
  );
}

export function Toggle({ label, hint, ...p }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-control border border-line bg-surface px-4 py-2.5">
      <span><span className="block text-base font-semibold">{label}</span>{hint && <span className="block text-sm text-ink-3">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors checked:bg-brand relative before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-5" {...p} />
    </label>
  );
}
