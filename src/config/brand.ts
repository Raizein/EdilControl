/**
 * Marchio dell'app (nome, sottotitolo, logo): l'UNICO punto dove si scrive.
 *
 * Si configura con variabili d'ambiente pubbliche, fissate alla BUILD (dopo averle cambiate serve un nuovo build):
 * - NEXT_PUBLIC_BRAND_NAME     nome (es. «Gestionale Aziendale»);
 * - NEXT_PUBLIC_BRAND_TAGLINE  sottotitolo (es. «Magazzino e cantieri»);
 * - NEXT_PUBLIC_BRAND_LOGO     «generico» = logo nuovo; altrimenti il logo attuale.
 * Senza variabili l'app resta quella di sempre. Vedi docs/marchio.md.
 */

export type BrandLogoKind = "attuale" | "generico";

export interface BrandInput {
  name?: string | null;
  tagline?: string | null;
  logo?: string | null;
}

export interface Brand {
  name: string;
  /** Sottotitolo; stringa vuota = nessun sottotitolo. */
  tagline: string;
  logo: BrandLogoKind;
  /** Almeno una variabile impostata: solo allora il marchio compare anche sui fogli di stampa. */
  custom: boolean;
  /** Prefisso dei file scaricati (es. «edilcontrol» → «edilcontrol-backup-2026-12-14.json»). */
  filePrefix: string;
  /** Descrizione per i metadati della pagina. */
  description: string;
  /** Cartella in public/ con favicon e icone del logo scelto. */
  assetsDir: string;
}

export const DEFAULT_BRAND_NAME = "EDILCONTROL";
export const DEFAULT_BRAND_TAGLINE = "Gestionale per imprese edili";
const DEFAULT_DESCRIPTION = "Gestionale per imprese edili: cantieri, rapportini, magazzino e acquisti.";
const DEFAULT_PREFIX = "edilcontrol";
export const MAX_NAME = 40;
export const MAX_TAGLINE = 60;

const clean = (v: string | null | undefined, max: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();

/** Nome → prefisso di file: minuscolo, senza accenti, solo lettere e cifre separate da «-». */
export function filePrefixOf(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || DEFAULT_PREFIX;
}

/** Funzione pura (testata nei due casi: variabili presenti e assenti). */
export function resolveBrand(input: BrandInput = {}): Brand {
  const rawName = clean(input.name, MAX_NAME);
  const rawTagline = clean(input.tagline, MAX_TAGLINE);
  const logo: BrandLogoKind = (input.logo ?? "").trim().toLowerCase() === "generico" ? "generico" : "attuale";
  const customName = rawName !== "";
  const name = rawName || DEFAULT_BRAND_NAME;
  // Nome personalizzato senza sottotitolo: nessun sottotitolo (non si abbina al sottotitolo del marchio attuale).
  const tagline = rawTagline || (customName ? "" : DEFAULT_BRAND_TAGLINE);
  return {
    name,
    tagline,
    logo,
    custom: customName || rawTagline !== "" || (input.logo ?? "").trim() !== "",
    filePrefix: filePrefixOf(name),
    description: customName || rawTagline ? `${name}${tagline ? ` — ${tagline}` : ""}` : DEFAULT_DESCRIPTION,
    assetsDir: `/brand/${logo}`,
  };
}

// Letture con il nome LETTERALE: solo così Next le inserisce anche nel codice del browser.
export const brand: Brand = resolveBrand({
  name: process.env.NEXT_PUBLIC_BRAND_NAME,
  tagline: process.env.NEXT_PUBLIC_BRAND_TAGLINE,
  logo: process.env.NEXT_PUBLIC_BRAND_LOGO,
});
