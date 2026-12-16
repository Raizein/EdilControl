import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS,
  ARTICLE_PATH_TEMPLATE_HEADERS,
  ARTICLE_PATH_TEMPLATE_ROWS, INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS } from "@/features/inventory/import-csv";
import { toCsv } from "@/lib/utils/csv";

const root = process.cwd();
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

describe("documentazione di avvio", () => {
  it("l'elenco delle migrazioni in docs/avvio-progetto-pulito.md coincide con supabase/migrations, nello stesso ordine", () => {
    const files = readdirSync(join(root, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();
    const doc = read("docs", "avvio-progetto-pulito.md");
    const listed = [...doc.matchAll(/^\|\s*\d+\s*\|\s*`([^`]+\.sql)`\s*\|/gm)].map((m) => m[1]);
    expect(listed).toEqual(files);
  });

  it("i modelli CSV in docs/modelli coincidono con quelli scaricabili dall'app (BOM, `;`, CRLF)", () => {
    expect(read("docs", "modelli", "modello-articoli.csv")).toBe("﻿" + toCsv(ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS));
    expect(read("docs", "modelli", "modello-articoli-percorso.csv")).toBe("\ufeff" + toCsv(ARTICLE_PATH_TEMPLATE_HEADERS, ARTICLE_PATH_TEMPLATE_ROWS));
    expect(read("docs", "modelli", "modello-inventario.csv")).toBe("﻿" + toCsv(INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS));
  });

  it("nessun file di avvio, script di backup o documento contiene chiavi, password o indirizzi di database veri", () => {
    const targets = [
      ...readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md")).map((f) => join("docs", f)),
      ...readdirSync(join(root, "scripts", "backup")).map((f) => join("scripts", "backup", f)),
      ...readdirSync(join(root, "supabase", "avvio")).map((f) => join("supabase", "avvio", f)),
    ];
    for (const t of targets) {
      const s = read(t);
      expect(s, t).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // JWT
      expect(s, t).not.toMatch(/AGE-SECRET-KEY-[A-Z0-9]{10,}/);
      expect(s, t).not.toMatch(/postgres(ql)?:\/\/[^:\s'"]+:(?!PASSWORD|\*\*\*|…)[^@\s'"]{6,}@[a-z0-9.-]+\.supabase\.(co|com)/i);
      expect(s, t).not.toMatch(/sb_secret_[A-Za-z0-9_]{10,}/);
    }
  });

  it("la documentazione dei backup riporta le quattro avvertenze: server spento, copia esterna, frequenza, ripristino su Supabase", () => {
    const b = read("docs", "backup-server-interno.md");
    expect(b).toMatch(/copre solo il cron fermo/i);
    expect(b).toMatch(/server spento/i);
    expect(b).toMatch(/rsync/);
    expect(b).toMatch(/ogni 3 ore/);
    expect(b).toMatch(/ritenzione/i);
    expect(read("docs", "primo-giorno.md")).toMatch(/progetto Supabase di prova/);
    expect(read("scripts", "backup", "crontab.example")).toMatch(/7,10,13,16,19/);
  });
});
