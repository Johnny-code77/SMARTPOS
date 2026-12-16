import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none select-none",
  { variants: {
    variant: {
      primary: "bg-brand text-brand-ink hover:opacity-90",
      secondary: "bg-surface-2 text-ink hover:bg-line",
      outline: "border border-line bg-surface text-ink hover:bg-surface-2",
      ghost: "text-ink-2 hover:bg-surface-2",
      danger: "bg-bad text-brand-ink hover:opacity-90",
    },
    size: { md: "h-12 px-5 text-base", sm: "h-10 px-3.5 text-sm", icon: "h-12 w-12" },
  }, defaultVariants: { variant: "primary", size: "md" } });

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { loading?: boolean };
export function Button({ className, variant, size, loading, children, disabled, ...p }: ButtonProps) {
  return (
    <button className={cn(button({ variant, size }), className)} disabled={disabled || loading} {...p}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{children}
    </button>
  );
}
