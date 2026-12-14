import { cn } from "@/lib/utils";
import { brand } from "@/config/brand";

/**
 * Marchio dell'app: monogramma e logotipo. Nome, sottotitolo e disegno vengono da `src/config/brand.ts`
 * (variabili NEXT_PUBLIC_BRAND_*, vedi docs/marchio.md). Senza variabili: il marchio di sempre.
 *
 * `scuro` = un solo inchiostro navy su sfondo chiaro (fogli di stampa); `chiaro` = tessera navy con segno bianco.
 */
const NAVY = "#172638";
const TILE = "#24384D";
/** Gradini di 6 celle (1-2-3 blocchi) su una griglia 3×3: «casse impilate». */
const STEPS: [number, number][] = [[0, 2], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]];

export function BrandMark({ className, tone = "chiaro" }: { className?: string; tone?: "chiaro" | "scuro" }) {
  if (brand.logo === "generico") {
    const ink = tone === "scuro" ? NAVY : "#FFFFFF";
    return (
      <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden data-brand-logo="generico">
        {tone === "chiaro" && <rect width="32" height="32" rx="6" fill={TILE} />}
        {STEPS.map(([c, r]) => (
          <rect key={`${c}${r}`} x={6 + c * 7} y={6 + r * 7} width="6" height="6" rx="1.2" fill={ink} />
        ))}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden data-brand-logo="attuale">
      <rect width="32" height="32" rx="6" fill={TILE} />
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
        <div className="min-w-0 leading-none">
          <p className="truncate text-[0.95rem] font-semibold tracking-[0.08em] text-white">{brand.name}</p>
          {brand.tagline && <p className="mt-1 truncate text-xs tracking-wide text-sidebar-foreground/70">{brand.tagline}</p>}
        </div>
      )}
    </div>
  );
}

/** Intestazione di marchio dei fogli di stampa: solo con le variabili impostate (senza, i fogli restano come prima). */
export function BrandSheetMark() {
  if (!brand.custom) return null;
  return (
    <div className="flex items-center gap-2" data-testid="brand-sheet-mark">
      <BrandMark tone="scuro" className="size-6" />
      <p className="text-xs font-semibold leading-tight">
        {brand.name}
        {brand.tagline && <span className="block font-normal">{brand.tagline}</span>}
      </p>
    </div>
  );
}
