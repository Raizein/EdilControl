import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { DEFAULT_BRAND_NAME, DEFAULT_BRAND_TAGLINE, MAX_NAME, MAX_TAGLINE, filePrefixOf, resolveBrand } from "@/config/brand";
import { readZipStore } from "@/lib/utils/zip";
import { config as proxyConfig } from "@/proxy";

const VARS = { NEXT_PUBLIC_BRAND_NAME: "Gestionale Aziendale", NEXT_PUBLIC_BRAND_TAGLINE: "Magazzino e cantieri", NEXT_PUBLIC_BRAND_LOGO: "generico" };

/** Carica i moduli con le variabili indicate (le NEXT_PUBLIC_* si leggono all'import del modulo). */
async function load(vars: Record<string, string> | null) {
  vi.resetModules();
  for (const k of Object.keys(VARS)) vi.stubEnv(k, vars?.[k] ?? "");
  // «assente» = stringa vuota o non definita: la prima prova toglie davvero la variabile.
  if (!vars) for (const k of Object.keys(VARS)) delete process.env[k];
  const brand = await import("@/config/brand");
  const layout = await import("@/components/layout/brand");
  const manifest = (await import("@/app/manifest")).default;
  const safety = await import("@/features/inventory/safety-export");
  return { ...brand, ...layout, manifest, safety };
}
afterEach(() => vi.unstubAllEnvs());

describe("resolveBrand", () => {
  it("senza variabili: il marchio di sempre", () => {
    const b = resolveBrand({});
    expect(b).toMatchObject({
      name: "EDILCONTROL", tagline: "Gestionale per imprese edili", logo: "attuale", custom: false,
      filePrefix: "edilcontrol", assetsDir: "/brand/attuale",
    });
    expect(b.description).toBe("Gestionale per imprese edili: cantieri, rapportini, magazzino e acquisti.");
    expect(resolveBrand({ name: "  ", tagline: "", logo: " " })).toEqual(b);
    expect(resolveBrand({ name: null, tagline: undefined, logo: null })).toEqual(b);
  });

  it("con le tre variabili", () => {
    const b = resolveBrand({ name: "Gestionale Aziendale", tagline: "Magazzino e cantieri", logo: "generico" });
    expect(b).toMatchObject({ name: "Gestionale Aziendale", tagline: "Magazzino e cantieri", logo: "generico", custom: true, filePrefix: "gestionale-aziendale", assetsDir: "/brand/generico" });
    expect(b.description).toBe("Gestionale Aziendale — Magazzino e cantieri");
  });

  it("nome personalizzato senza sottotitolo: nessun sottotitolo; sottotitolo da solo; logo sconosciuto", () => {
    expect(resolveBrand({ name: "Acme" }).tagline).toBe("");
    expect(resolveBrand({ tagline: "Solo sottotitolo" })).toMatchObject({ name: DEFAULT_BRAND_NAME, tagline: "Solo sottotitolo", custom: true });
    expect(resolveBrand({ name: DEFAULT_BRAND_NAME }).tagline).toBe("");
    expect(resolveBrand({ logo: "GENERICO" }).logo).toBe("generico");
    expect(resolveBrand({ logo: "altro" })).toMatchObject({ logo: "attuale", assetsDir: "/brand/attuale" });
    expect(resolveBrand({ logo: "generico" }).tagline).toBe(DEFAULT_BRAND_TAGLINE);
  });

  it("spazi e lunghezze", () => {
    expect(resolveBrand({ name: "  Gestionale   Aziendale  " }).name).toBe("Gestionale Aziendale");
    expect(resolveBrand({ name: "x".repeat(100) }).name).toHaveLength(MAX_NAME);
    expect(resolveBrand({ name: "Acme", tagline: "y".repeat(200) }).tagline).toHaveLength(MAX_TAGLINE);
  });

  it("prefisso dei file: minuscolo, senza accenti né simboli", () => {
    expect(filePrefixOf("EDILCONTROL")).toBe("edilcontrol");
    expect(filePrefixOf("Gestionale Aziendale")).toBe("gestionale-aziendale");
    expect(filePrefixOf("Società Édile & Figli!")).toBe("societa-edile-figli");
    expect(filePrefixOf("***")).toBe("edilcontrol");
    expect(resolveBrand({ name: "../etc/passwd" }).filePrefix).toBe("etc-passwd");
  });
});

describe("marchio nell'app: variabili assenti", () => {
  it("nome, logo attuale, manifest, nome file e fogli come sempre", async () => {
    const m = await load(null);
    expect(m.brand).toMatchObject({ name: "EDILCONTROL", custom: false, logo: "attuale" });
    const html = renderToStaticMarkup(createElement(m.BrandLogo));
    expect(html).toContain("EDILCONTROL");
    expect(html).toContain("Gestionale per imprese edili");
    expect(html).toContain('data-brand-logo="attuale"');
    expect(renderToStaticMarkup(createElement(m.BrandSheetMark))).toBe("");
    const man = m.manifest();
    expect(man).toMatchObject({ name: "EDILCONTROL", start_url: "/dashboard", display: "standalone" });
    expect(man.icons?.map((i) => i.src)).toEqual(["/brand/attuale/icon-192.png", "/brand/attuale/icon-512.png", "/brand/attuale/icon-512-maskable.png"]);
    const res = await m.safety.buildSafetyExport(createDemoDatabase(new Date("2026-12-12T10:00:00Z")), { now: new Date("2026-12-12T10:00:00Z") });
    expect(res.filename).toBe("edilcontrol-sicurezza-2026-12-12.zip");
  });
});

describe("marchio nell'app: variabili presenti", () => {
  it("nome, sottotitolo, logo generico, manifest, nome file e foglio di stampa", async () => {
    const m = await load(VARS);
    expect(m.brand).toMatchObject({ name: "Gestionale Aziendale", tagline: "Magazzino e cantieri", logo: "generico", custom: true });
    const html = renderToStaticMarkup(createElement(m.BrandLogo));
    expect(html).toContain("Gestionale Aziendale");
    expect(html).toContain("Magazzino e cantieri");
    expect(html).not.toContain("EDILCONTROL");
    expect(html).not.toContain("imprese edili");
    expect(html).toContain('data-brand-logo="generico"');
    const sheet = renderToStaticMarkup(createElement(m.BrandSheetMark));
    expect(sheet).toContain("Gestionale Aziendale");
    expect(sheet).toContain('data-brand-logo="generico"');
    const man = m.manifest();
    expect(man).toMatchObject({ name: "Gestionale Aziendale", description: "Gestionale Aziendale — Magazzino e cantieri" });
    expect(man.icons?.every((i) => i.src.startsWith("/brand/generico/"))).toBe(true);
    const res = await m.safety.buildSafetyExport(createDemoDatabase(new Date("2026-12-12T10:00:00Z")), { now: new Date("2026-12-12T10:00:00Z") });
    expect(res.filename).toBe("gestionale-aziendale-sicurezza-2026-12-12.zip");
    const leggimi = readZipStore(res.zip).find((e) => e.name === "LEGGIMI.txt")!;
    expect(new TextDecoder().decode(leggimi.data)).toContain("Gestionale Aziendale — esportazione di sicurezza");
  });
});

describe("file pubblici del marchio", () => {
  it("il manifest non passa dal controllo di accesso", () => {
    const pattern = new RegExp(`^${proxyConfig.matcher[0]}$`);
    expect(pattern.test("/manifest.webmanifest")).toBe(false);
    expect(pattern.test("/brand/generico/icon-192.png")).toBe(false);
    expect(pattern.test("/dashboard")).toBe(true);
  });
});
