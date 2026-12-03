import { cn } from "@/lib/utils";

/** Marchio EDILCONTROL: monogramma geometrico (trave + pilastro) e logotipo. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <rect width="32" height="32" rx="6" fill="#24384D" />
      <path d="M8 8h16v3.2H11.4v3.4h10.2v3.2H11.4v3.4H24V24H8z" fill="#FFFFFF" />
      <rect x="20.6" y="13.6" width="3.4" height="1" fill="#D99A36" />
      <rect x="8" y="25.4" width="16" height="1.6" rx="0.8" fill="#D99A36" />
    </svg>
  );
}

export function BrandLogo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      {!compact && (
        <div className="leading-none">
          <p className="text-[0.95rem] font-semibold tracking-[0.08em] text-white">EDILCONTROL</p>
          <p className="mt-1 text-[0.65rem] tracking-wide text-sidebar-foreground/70">Gestionale imprese edili</p>
        </div>
      )}
    </div>
  );
}
