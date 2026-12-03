import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/config/labels";

const ICON_TONE: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-600",
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  amber: "bg-amber-soft text-[#94600f]",
  navy: "bg-[#e6eaf0] text-navy",
};

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "navy",
  href,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  href?: string;
  emphasis?: boolean;
}) {
  const body = (
    <div
      className={cn(
        "group relative flex h-full flex-col justify-between gap-3 rounded-lg border bg-card p-4 transition-colors",
        href && "hover:border-navy/30",
        emphasis && "border-l-[3px] border-l-amber",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[0.8rem] leading-tight font-medium text-muted-foreground">{label}</p>
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", ICON_TONE[tone])}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <div>
        <p className="tabular text-2xl font-semibold tracking-tight text-navy">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {href && (
        <ArrowUpRight className="absolute right-3 bottom-3 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      )}
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full focus-visible:outline-2 focus-visible:outline-amber">
      {body}
    </Link>
  ) : (
    body
  );
}
