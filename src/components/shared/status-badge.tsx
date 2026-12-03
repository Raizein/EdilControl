import { cn } from "@/lib/utils";
import type { LabelDef, Tone } from "@/config/labels";

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  info: "bg-info-soft text-info ring-info/15",
  success: "bg-success-soft text-success ring-success/15",
  warning: "bg-warning-soft text-warning ring-warning/15",
  danger: "bg-danger-soft text-danger ring-danger/15",
  amber: "bg-amber-soft text-[#94600f] ring-amber/25",
  navy: "bg-[#e6eaf0] text-navy ring-navy/10",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-slate-400",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  amber: "bg-amber",
  navy: "bg-navy",
};

export function StatusBadge({
  def,
  label,
  tone,
  className,
  dot = true,
}: {
  def?: LabelDef;
  label?: string;
  tone?: Tone;
  className?: string;
  dot?: boolean;
}) {
  const t = tone ?? def?.tone ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded px-1.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONE_CLASSES[t],
        className,
      )}
    >
      {dot && <span className={cn("size-1.5 rounded-full", TONE_DOT[t])} aria-hidden />}
      {label ?? def?.label}
    </span>
  );
}
