import { cn } from "@/lib/utils";

/** Colore della linea sopra la card (decorativo: il significato sta nel testo). */
const LINE = {
  amber: "before:bg-[#d99a36]",
  red: "before:bg-[#b91c1c]",
  orange: "before:bg-[#c2570c]",
  navy: "before:bg-[#172638]",
  green: "before:bg-[#0f766e]",
  blue: "before:bg-[#1d4ed8]",
  purple: "before:bg-[#7c3aed]",
} as const;

export type KpiLine = keyof typeof LINE;

/** Riga di indicatori come card separate, con una linea colorata in alto (Home e Report). 2 colonne su telefono. */
export function KpiCards({ children, label, className }: { children: React.ReactNode; label?: string; className?: string }) {
  return (
    <dl aria-label={label} className={cn("mb-5 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4 md:mb-6 md:gap-4", className)}>
      {children}
    </dl>
  );
}

export function KpiCard({ label, value, hint, line }: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; line: KpiLine }) {
  return (
    <div className={cn("relative min-w-0 overflow-hidden rounded-xl border bg-card px-5 py-4 shadow-xs before:absolute before:inset-x-0 before:top-0 before:h-[3px]", LINE[line])}>
      <dt className="text-[0.8125rem] text-muted-foreground-strong">{label}</dt>
      <dd className="mt-1.5 text-[1.875rem] leading-9 font-bold tracking-[-0.02em] text-navy tabular">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
