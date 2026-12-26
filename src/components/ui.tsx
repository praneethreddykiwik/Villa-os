import clsx from "clsx";
import type { ReactNode } from "react";

/** Shared primitives. Every page composes these so spacing/typography stay identical. */

export function Card({
  className,
  variant = "liquid",
  interactive = false,
  children,
}: {
  className?: string;
  variant?: "liquid" | "glass" | "default" | "panel";
  interactive?: boolean;
  children: ReactNode;
}) {
  const baseClass =
    variant === "liquid"
      ? "liquid-glass-card"
      : variant === "glass"
      ? "glass-card"
      : variant === "panel"
      ? "glass-panel rounded-2xl"
      : "card";
  return (
    <div
      className={clsx(
        baseClass,
        interactive && (variant === "liquid" ? "liquid-glass-interactive" : "card-interactive"),
        "min-w-0 p-4 sm:p-5.5",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[17px] font-semibold tracking-tight text-mist-100">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-mist-400">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  delta,
  sub,
  invertDelta = false,
  sparkProgress,
}: {
  label: string;
  value: string;
  delta?: number;
  sub?: string;
  invertDelta?: boolean;
  sparkProgress?: number;
}) {
  // No change is neither good nor bad, so it gets no colour and no arrow.
  const flat = delta === undefined || Math.abs(delta) < 0.05;
  const good = invertDelta ? (delta ?? 0) < 0 : (delta ?? 0) > 0;
  return (
    <div className="card p-4.5">
      <div className="text-[13px] font-medium text-mist-400">{label}</div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="tnum text-[26px] font-semibold leading-tight tracking-tight text-mist-100">{value}</span>
        {!flat && (
          <span className={clsx("tnum text-[13px] font-medium", good ? "text-good-400" : "text-bad-400")}>
            {delta! > 0 ? "↑" : "↓"} {Math.abs(delta!).toFixed(Math.abs(delta!) < 10 ? 1 : 0)}%
          </span>
        )}
      </div>
      {sub && <div className="mt-1 text-[13px] text-mist-400">{sub}</div>}
      {sparkProgress !== undefined && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-ink-800/80">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400 transition-all duration-500"
            style={{ width: `${Math.min(100, Math.max(0, sparkProgress))}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
  pulse = false,
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "good" | "warn" | "bad" | "brand" | "holographic";
  pulse?: boolean;
  className?: string;
}) {
  const tones = {
    neutral: "border-ink-700/80 bg-ink-800/60 text-mist-300",
    good: "border-good-500/30 bg-good-500/15 text-good-400",
    warn: "border-warn-500/30 bg-warn-500/15 text-warn-400",
    bad: "border-bad-500/30 bg-bad-500/15 text-bad-400",
    brand: "border-brand-500/35 bg-brand-500/15 text-brand-300",
    holographic: "holographic-sheen font-semibold",
  };
  const dotTones = {
    neutral: "bg-mist-400",
    good: "bg-good-400",
    warn: "bg-warn-400",
    bad: "bg-bad-400",
    brand: "bg-brand-400",
    holographic: "bg-[var(--a-on)]",
  };
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium",
        tones[tone],
        className,
      )}
    >
      {pulse && <span className={clsx("beacon-dot shrink-0", dotTones[tone])} />}
      {children}
    </span>
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "glass" | "liquid" | "holographic" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}) {
  const variants = {
    primary:
      "bg-brand-500 text-[var(--a-on)] font-semibold hover:bg-brand-600 rounded-[9px]",
    secondary:
      "bg-ink-800 border border-ink-700 text-mist-200 hover:bg-ink-700 hover:text-mist-100 hover:border-ink-600 rounded-[9px]",
    glass:
      "glass-card border-ink-700/80 text-mist-200 hover:text-mist-100 hover:border-ink-600 rounded-[9px]",
    liquid:
      /* hover:text-white here was white-on-white in light mode: the liquid pill
         is a translucent white surface, so the hover state erased the label. */
      "liquid-glass-button text-mist-200 hover:text-mist-100 rounded-[9px]",
    holographic:
      "holographic-sheen font-semibold rounded-[9px]",
    ghost:
      "text-mist-400 hover:text-mist-100 hover:bg-ink-800/60 rounded-[9px]",
    danger:
      "bg-bad-500/12 border border-bad-500/30 text-bad-400 hover:bg-bad-500/20 rounded-[9px]",
  };
  const sizes = {
    sm: "px-3 py-1.5 text-[13px] gap-1.5",
    md: "px-4 py-2 text-[14px] gap-2",
    lg: "px-5 py-2.5 text-[15px] gap-2.5",
  };
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center font-medium transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Segmented pill control track — matches the 'All | Casual | Jackets | Shoes' bar from reference screenshot */
export function LiquidSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "inline-flex items-center gap-1 rounded-[10px] border border-ink-700 bg-ink-850 p-1",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={clsx(
              "relative flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-[13px] font-medium transition-colors",
              active
                ? "bg-ink-700 text-mist-100 border border-brand-500/75"
                : "border border-transparent text-mist-400 hover:text-mist-200 hover:bg-ink-800/60",
            )}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={clsx(
                  "tnum rounded-lg px-1.5 py-0.2 text-[12px]",
                  active ? "bg-ink-700 text-mist-100" : "bg-ink-800 text-mist-400",
                )}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Dot({ color }: { color: string }) {
  return <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-1 p-10 text-center">
      <p className="text-sm font-medium text-mist-200">{title}</p>
      {hint && <p className="max-w-sm text-xs text-mist-400">{hint}</p>}
    </div>
  );
}

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-700">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color ?? "var(--color-brand-500)" }} />
    </div>
  );
}

export const fmt = {
  n: (v?: number | null) => (typeof v === "number" && !Number.isNaN(v) ? (Math.abs(v) >= 1000 ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v) : String(Math.round(v))) : "0"),
  full: (v?: number | null) => (typeof v === "number" && !Number.isNaN(v) ? Intl.NumberFormat("en").format(Math.round(v)) : "0"),
  // Rupees, grouped and shortened the Indian way (lakh, crore). The connected ad
  // account reports in INR; these were labelled as dollars.
  money: (v?: number | null) => (typeof v === "number" && !Number.isNaN(v) ? `₹${Intl.NumberFormat("en-IN", { maximumFractionDigits: v < 100 ? 2 : 0 }).format(v)}` : "₹0"),
  moneyCompact: (v?: number | null) => {
    if (typeof v !== "number" || Number.isNaN(v)) return "₹0";
    if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
    if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`;
    return `₹${Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(v)}`;
  },
  pct: (v?: number | null, d = 1) => (typeof v === "number" && !Number.isNaN(v) ? `${v.toFixed(d)}%` : "0%"),
  x: (v?: number | null) => (typeof v === "number" && !Number.isNaN(v) ? `${v.toFixed(2)}x` : "0x"),
};
