"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { InlineNote } from "@/components/shared/inline-note";
import { AccessDenied } from "@/components/shared/misc";
import { Field } from "@/components/shared/form-field";
import {
  ARTICLE_TEMPLATE_HEADERS,
  ERROR_FILE_HEADERS,
  errorRows as errorFileRows,
  newLocations,
  ARTICLE_TEMPLATE_ROWS,
  ARTICLE_PATH_TEMPLATE_HEADERS,
  ARTICLE_PATH_TEMPLATE_ROWS,
  INVENTORY_TEMPLATE_HEADERS,
  INVENTORY_TEMPLATE_ROWS,
  buildImportInput,
  decodeCsvBytes,
  importInitialInventory,
  parseCsv,
  validateArticles,
  validateInventory,
  type ArticleRow,
  type CsvEncoding,
  type ImportRowStatus,
  type InventoryRow,
} from "@/features/inventory/import-csv";
import { isPermanentWarehouse } from "@/lib/domain/inventory";
import { useActions, useDb, usePermission } from "@/store/hooks";
import { UNIT } from "@/config/labels";
import { downloadCsv } from "@/lib/utils/csv";
import { formatQty } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

interface LoadedFile {
  name: string;
  encoding: CsvEncoding;
  table: string[][];
}

const STATUS_LABEL: Record<ImportRowStatus, string> = {
  nuovo: "Nuovo",
  esistente: "Già presente (non modificato)",
  zero: "Quantità zero: saltata",
  ok: "Da caricare",
  errore: "Errore",
};

async function readFile(file: File): Promise<LoadedFile> {
  const { text, encoding } = decodeCsvBytes(await file.arrayBuffer());
  return { name: file.name, encoding, table: parseCsv(text, ";") };
}

/**
 * Inventario iniziale da file (solo titolare): anagrafica articoli (facoltativa) e quantità per UN magazzino fisso.
 * Anteprima con gli errori riga per riga; con anche un solo errore non si scrive nulla. In modalità Supabase la
 * scrittura è una sola RPC (`import_initial_inventory`), tutto o niente.
 */
export function InitialInventoryImport() {
  const db = useDb();
  const can = usePermission();
  const { runAsync, pending } = useActions();
  const permanent = useMemo(() => db.warehouses.filter((w) => w.active && isPermanentWarehouse(w)), [db.warehouses]);
  const [warehouseId, setWarehouseId] = useState<string | null>(() => permanent.find((w) => w.isMain)?.id ?? permanent[0]?.id ?? null);
  const [articlesFile, setArticlesFile] = useState<LoadedFile | null>(null);
  const [inventoryFile, setInventoryFile] = useState<LoadedFile | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const warehouse = permanent.find((w) => w.id === warehouseId) ?? null;
  const articles = useMemo(() => (warehouse && articlesFile ? validateArticles(db, articlesFile.table, warehouse) : null), [db, warehouse, articlesFile]);
  const inventory = useMemo(
    () => (warehouse && inventoryFile ? validateInventory(db, inventoryFile.table, warehouse, articles?.rows ?? []) : null),
    [db, warehouse, inventoryFile, articles],
  );

  if (!can("warehouses.manage")) return <AccessDenied message="L'inventario iniziale da file è riservato al titolare." />;

  const errorRows = [...(articles?.rows ?? []), ...(inventory?.rows ?? [])].filter((r) => r.status === "errore").length;
  const fileErrors = [articles?.fileError, inventory?.fileError].filter(Boolean) as string[];
  const locations = articles ? newLocations(articles.rows, db, warehouse?.id) : [];
  const downloadErrors = () =>
    downloadCsv(
      "errori-import.csv",
      ERROR_FILE_HEADERS,
      errorFileRows([
        ...(articles ? [{ file: articlesFile?.name ?? "articoli", rows: articles.rows }] : []),
        ...(inventory ? [{ file: inventoryFile?.name ?? "inventario", rows: inventory.rows }] : []),
      ]).concat(fileErrors.map((e) => ["", "", "", e])),
    );
  const newArticles = articles?.rows.filter((r) => r.status === "nuovo").length ?? 0;
  const lines = inventory?.rows.filter((r) => r.status === "ok").length ?? 0;
  const ready = Boolean(warehouse) && (articles || inventory) && errorRows === 0 && fileErrors.length === 0 && newArticles + lines > 0;

  const onFile = async (kind: "articles" | "inventory", file: File | undefined) => {
    setResult(null);
    setServerError(null);
    const loaded = file ? await readFile(file) : null;
    if (kind === "articles") setArticlesFile(loaded);
    else setInventoryFile(loaded);
  };

  const onImport = async () => {
    if (!warehouse || !ready || pending) return;
    setServerError(null);
    const input = buildImportInput(warehouse, articles?.rows ?? [], inventory?.rows ?? []);
    const res = await runAsync(importInitialInventory, input, {
      success: (v) =>
        v.duplicate
          ? `Inventario iniziale già registrato (${v.number}): nulla di nuovo.`
          : `Import completato${v.number ? `: ${v.number}` : ""}, ${v.createdProducts} ${v.createdProducts === 1 ? "articolo nuovo" : "articoli nuovi"}.`,
    });
    if (res.ok) {
      const created = res.value.createdProducts === 1 ? "1 articolo nuovo" : `${res.value.createdProducts} articoli nuovi`;
      setResult(res.value.number ? `${res.value.number}: ${input.lines.length} ${input.lines.length === 1 ? "riga caricata" : "righe caricate"} in ${warehouse.name}, ${created}.` : `${created} in anagrafica.`);
      setArticlesFile(null);
      setInventoryFile(null);
    } else {
      setServerError(res.error);
    }
  };

  return (
    <>
      <PageHeader
        title="Inventario iniziale da file"
        back={{ href: "/magazzino", label: "Magazzino" }}
        description="Carica l'anagrafica degli articoli e le quantità presenti in un magazzino fisso. Un solo inventario iniziale per magazzino: dopo, le correzioni si fanno con le rettifiche."
      />
      <div className="grid min-w-0 gap-4">
        <SectionCard title="1. Magazzino e modelli">
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field label="Magazzino fisso" htmlFor="imp-wh" required>
              <Select value={warehouseId ?? ""} onValueChange={setWarehouseId}>
                <SelectTrigger id="imp-wh" className="w-full"><SelectValue placeholder="Scegli il magazzino" /></SelectTrigger>
                <SelectContent>
                  {permanent.map((w) => <SelectItem key={w.id} value={w.id}>{w.name} ({w.code})</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="flex min-w-0 flex-col gap-2">
              <span className="text-sm font-medium">Modelli CSV (separatore «;»)</span>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => downloadCsv("modello-articoli.csv", ARTICLE_TEMPLATE_HEADERS, ARTICLE_TEMPLATE_ROWS)}>
                  <Download /> Modello articoli
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadCsv("modello-articoli-percorso.csv", ARTICLE_PATH_TEMPLATE_HEADERS, ARTICLE_PATH_TEMPLATE_ROWS)}>
                  <Download /> Modello articoli (percorso)
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadCsv("modello-inventario.csv", INVENTORY_TEMPLATE_HEADERS, INVENTORY_TEMPLATE_ROWS)}>
                  <Download /> Modello inventario
                </Button>
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Il file articoli accetta anche il layout dell&apos;anagrafica ERP: «Codice», «Nome prodotto», «UM», «Categoria», «Sottocategoria», in qualsiasi ordine.
            L&apos;ubicazione si indica con le colonne «livello 1» … «livello 6» oppure con una colonna «percorso ubicazione» (es. «Scaffale 1 &gt; Piano 2 &gt; Posizione C»); «ubicazione» e «sotto-ubicazione» valgono come livello 1 e 2.
            Codifica UTF-8 o Windows-1252 (Excel), numeri con la virgola decimale. Il codice è la chiave: un articolo già in anagrafica non viene modificato.
          </p>
        </SectionCard>

        <SectionCard title="2. File">
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <FilePicker id="imp-articles" label="Articoli (facoltativo)" file={articlesFile} onChange={(f) => void onFile("articles", f)} />
            <FilePicker id="imp-inventory" label="Inventario: codice; magazzino; quantità" file={inventoryFile} onChange={(f) => void onFile("inventory", f)} />
          </div>
        </SectionCard>

        {(articles || inventory) && (
          <SectionCard title="3. Anteprima">
            <div className="space-y-4">
              {fileErrors.map((e) => <InlineNote key={e} tone="danger" alert title="File non valido">{e}</InlineNote>)}
              <p className="text-sm tabular">
                {newArticles} articoli nuovi · {lines} righe da caricare
                {errorRows > 0 && <span className="font-semibold text-danger"> · {errorRows} {errorRows === 1 ? "riga con errori" : "righe con errori"}</span>}
              </p>
              {errorRows > 0 && (
                <InlineNote
                  tone="danger"
                  alert
                  title="Nulla verrà scritto finché ci sono errori"
                  action={<Button variant="outline" size="sm" onClick={downloadErrors}><Download /> Scarica errori</Button>}
                >
                  Correggi le righe segnalate nel file e caricalo di nuovo.
                </InlineNote>
              )}
              {locations.length > 0 && (
                <InlineNote tone="info" title={`${locations.length} ${locations.length === 1 ? "ubicazione nuova verrà creata" : "ubicazioni nuove verranno create"} in ${warehouse?.name ?? "magazzino"}`}>
                  <ul className="list-disc pl-4">
                    {locations.map((l) => (
                      <li key={l.path} className="break-words">
                        {l.path} <span className="text-muted-foreground">(livello {l.depth})</span>: {l.articles} {l.articles === 1 ? "articolo" : "articoli"}
                      </li>
                    ))}
                  </ul>
                </InlineNote>
              )}
              {articles && articles.rows.length > 0 && <ArticlesPreview rows={articles.rows} />}
              {inventory && inventory.rows.length > 0 && <InventoryPreview rows={inventory.rows} unitOf={(sku) => db.products.find((p) => p.sku === sku)?.unit ?? articles?.rows.find((a) => a.sku === sku)?.unit ?? null} />}
            </div>
          </SectionCard>
        )}

        {serverError && <InlineNote tone="danger" alert title="Import non eseguito: nulla è stato scritto">{serverError}</InlineNote>}
        {result && (
          <InlineNote tone="success" icon={CheckCircle2} title="Import completato" action={<Button asChild variant="outline" size="sm"><Link href="/magazzino?tab=movimenti">Vai ai movimenti</Link></Button>}>
            {result}
          </InlineNote>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline"><Link href="/magazzino">Annulla</Link></Button>
          <Button onClick={() => void onImport()} disabled={!ready || pending}>
            <FileUp /> {pending ? "Import in corso…" : "Importa"}
          </Button>
        </div>
      </div>
    </>
  );
}

function FilePicker({ id, label, file, onChange }: { id: string; label: string; file: LoadedFile | null; onChange: (file: File | undefined) => void }) {
  return (
    <Field label={label} htmlFor={id} hint={file ? `${file.name} · ${file.encoding === "utf-8" ? "UTF-8" : "Windows-1252"} · ${Math.max(0, file.table.length - 1)} righe` : "File .csv"}>
      <input
        id={id}
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => {
          onChange(e.target.files?.[0]);
          e.target.value = "";
        }}
        className="block w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
      />
    </Field>
  );
}

const statusClass = (s: ImportRowStatus) => (s === "errore" ? "text-danger font-medium" : s === "nuovo" || s === "ok" ? "text-foreground" : "text-muted-foreground");

function ArticlesPreview({ rows }: { rows: ArticleRow[] }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-navy">Articoli</h3>
      <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {rows.map((r) => (
          <li key={r.line} className="min-w-0 px-3 py-2 text-sm">
            <p className="flex min-w-0 flex-wrap gap-x-2">
              <span className="text-muted-foreground tabular">Riga {r.line}</span>
              <span className="font-mono">{r.sku || "—"}</span>
              <span className="min-w-0 truncate">{r.name}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {[r.unit ? UNIT[r.unit].short : null, [r.category, r.subcategory].filter(Boolean).join(" › ") || null, r.locationPath.join(" › ") || null].filter(Boolean).join(" · ")}
            </p>
            <p className={cn("text-xs", statusClass(r.status))}>{STATUS_LABEL[r.status]}</p>
            {r.errors.length > 0 && <ul className="list-disc pl-4 text-xs text-danger">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function InventoryPreview({ rows, unitOf }: { rows: InventoryRow[]; unitOf: (sku: string) => keyof typeof UNIT | null }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-navy">Quantità</h3>
      <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {rows.map((r) => {
          const unit = unitOf(r.sku);
          return (
            <li key={r.line} className="min-w-0 px-3 py-2 text-sm">
              <p className="flex min-w-0 flex-wrap gap-x-2">
                <span className="text-muted-foreground tabular">Riga {r.line}</span>
                <span className="font-mono">{r.sku || "—"}</span>
                <span className="tabular">{r.quantity > 0 ? (unit ? formatQty(r.quantity, unit) : r.quantity) : ""}</span>
              </p>
              <p className={cn("text-xs", statusClass(r.status))}>{STATUS_LABEL[r.status]}</p>
              {r.errors.length > 0 && <ul className="list-disc pl-4 text-xs text-danger">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
