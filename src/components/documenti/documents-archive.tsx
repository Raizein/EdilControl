"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle, Download, FileText, Info, Pencil, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatTile } from "@/components/shared/stat-tile";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MoreActions } from "@/components/shared/more-actions";
import { AccessDenied } from "@/components/shared/misc";
import { DocumentFormDialog } from "./document-form-dialog";
import { downloadDocument } from "./document-files";
import { useActions, useCurrentUser, useDb, usePermission, useVisibleSiteIds } from "@/store/hooks";
import { deleteDocument } from "@/features/misc/service";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { userName } from "@/lib/domain/core";
import { DOCUMENT_CATEGORY, DOCUMENT_STATUS } from "@/config/labels";
import { daysUntil } from "@/lib/utils/dates";
import { formatBytes, formatDate, formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { DocumentCategory, DocumentRecord, DocumentStatus } from "@/types/domain";

const COMPANY = "__azienda__";

type ExpiryState = "scaduto" | "in_scadenza" | "valido" | "nessuna";

function expiryState(doc: DocumentRecord, now: Date): ExpiryState {
  if (!doc.expiryDate) return "nessuna";
  const d = daysUntil(doc.expiryDate, now);
  if (d < 0) return "scaduto";
  if (d <= 30) return "in_scadenza";
  return "valido";
}

/** Scadenza del documento: data e, se serve attenzione, testo + colore + icona (mai solo colore). */
function ExpiryLabel({ doc, now, stacked }: { doc: DocumentRecord; now: Date; stacked?: boolean }) {
  const state = expiryState(doc, now);
  if (state === "nessuna") return <span className="text-muted-foreground">—</span>;
  const d = daysUntil(doc.expiryDate as string, now);
  const tone = state === "scaduto" ? "font-medium text-danger" : state === "in_scadenza" ? "font-medium text-warning" : "";
  const relative = state === "scaduto" ? "scaduto" : state === "in_scadenza" ? (d === 0 ? "scade oggi" : `tra ${d} ${d === 1 ? "giorno" : "giorni"}`) : "";
  const icon = state === "scaduto" && <AlertCircle className="size-3.5 shrink-0" aria-hidden />;
  if (stacked) {
    return (
      <span className={cn("block whitespace-nowrap", tone)}>
        <span className="block tabular">{formatDate(doc.expiryDate)}</span>
        {relative && (
          <span className="flex items-center gap-1 text-xs">
            {icon}
            {relative}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1 tabular", tone)}>
      {icon}
      {formatDate(doc.expiryDate)}
      {relative && ` · ${relative}`}
    </span>
  );
}

/**
 * Azioni sul documento. Riga di tabella: "Scarica" (icona) + menu ⋯ (Modifica, Elimina).
 * Pannello di dettaglio: "Scarica" e "Modifica" visibili, "Elimina" nel menu ⋯.
 */
function DocumentActions({ doc, layout, onDeleted }: { doc: DocumentRecord; layout: "row" | "panel"; onDeleted?: () => void }) {
  const can = usePermission();
  const { run } = useActions();
  const manage = can("documents.manage");
  const downloadable = doc.storage === "indexeddb";

  const remove = async () => {
    const res = run(deleteDocument, { id: doc.id }, { success: `Documento «${doc.name}» eliminato` });
    if (res.ok) {
      if (doc.storage === "indexeddb") await blobRepository.delete(doc.id).catch(() => undefined);
      onDeleted?.();
    }
    return res.ok;
  };

  const deleteItem = (
    <ConfirmDialog
      trigger={
        <DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>
          <Trash2 aria-hidden /> Elimina documento
        </DropdownMenuItem>
      }
      title="Eliminare il documento?"
      description="Il documento non sarà più visibile nell'archivio e il file verrà rimosso da questo browser. L'eliminazione resta nel registro delle operazioni."
      confirmLabel="Elimina"
      destructive
      onConfirm={remove}
    />
  );

  if (layout === "row") {
    return (
      // Le azioni non devono aprire anche il dettaglio della riga (gli eventi dei menu risalgono l'albero React).
      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {downloadable && (
          <Button variant="ghost" size="icon" onClick={() => void downloadDocument(doc)} aria-label={`Scarica ${doc.name}`} title="Scarica">
            <Download />
          </Button>
        )}
        {manage && (
          <MoreActions label={`Azioni per ${doc.name}`}>
            <DocumentFormDialog
              document={doc}
              trigger={
                <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                  <Pencil aria-hidden /> Modifica
                </DropdownMenuItem>
              }
            />
            <DropdownMenuSeparator />
            {deleteItem}
          </MoreActions>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:[&>*:not([data-more-actions])]:flex-1">
      {downloadable ? (
        <Button variant="outline" onClick={() => void downloadDocument(doc)}>
          <Download /> Scarica
        </Button>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden />
          Documento dimostrativo: file non disponibile
        </p>
      )}
      {manage && (
        <>
          <DocumentFormDialog
            document={doc}
            trigger={
              <Button variant="outline">
                <Pencil /> Modifica
              </Button>
            }
          />
          <MoreActions label={`Altre azioni per ${doc.name}`}>{deleteItem}</MoreActions>
        </>
      )}
    </div>
  );
}

export function DocumentsArchive() {
  const db = useDb();
  const user = useCurrentUser();
  const can = usePermission();
  const visible = useVisibleSiteIds();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);
  const selectedRef = useRef<HTMLDivElement>(null);

  const [q, setQ] = useState("");
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [category, setCategory] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [expiry, setExpiry] = useState(params.get("scadenza") ?? ALL);
  const selectedId = params.get("documento");

  const setSelected = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("documento", id);
    else next.delete("documento");
    const qs = next.toString();
    // API History nativa: Next aggiorna comunque useSearchParams, senza una navigazione del router.
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  useEffect(() => {
    if (!selectedId) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    selectedRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [selectedId]);

  // Documenti accessibili: il capocantiere vede solo quelli dei propri cantieri
  const docs = db.documents.filter((d) => !d.deletedAt && (visible === null || (d.siteId !== null && visible.has(d.siteId))));

  if (!can("documents.view")) return <AccessDenied />;

  const manage = can("documents.manage");
  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Documenti aziendali");
  const sitesWithDocs = db.sites.filter((s) => !s.deletedAt && (visible === null || visible.has(s.id)));
  const countFor = (key: string) => docs.filter((d) => (key === COMPANY ? d.siteId === null : d.siteId === key)).length;

  const rows = docs.filter((d) => {
    if (site === COMPANY && d.siteId !== null) return false;
    if (site !== ALL && site !== COMPANY && d.siteId !== site) return false;
    if (category !== ALL && d.category !== category) return false;
    if (status !== ALL && d.status !== status) return false;
    if (expiry !== ALL) {
      const st = expiryState(d, now);
      if (expiry === "scaduti" && st !== "scaduto") return false;
      if (expiry === "entro30" && st !== "in_scadenza") return false;
      if (expiry === "con" && st === "nessuna") return false;
      if (expiry === "senza" && st !== "nessuna") return false;
    }
    if (q && !`${d.name} ${d.fileName} ${d.notes}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  const expired = docs.filter((d) => d.status !== "archiviato" && expiryState(d, now) === "scaduto").length;
  const expiring = docs.filter((d) => d.status !== "archiviato" && expiryState(d, now) === "in_scadenza").length;
  const selected = selectedId ? db.documents.find((d) => d.id === selectedId) : null;
  const selectedAccessible = selected && !selected.deletedAt && docs.some((d) => d.id === selected.id);

  const siteOptions = [
    ...(user.role === "admin" ? [{ value: COMPANY, label: "Documenti aziendali" }] : []),
    ...sitesWithDocs.map((s) => ({ value: s.id, label: s.name })),
  ];
  const activeFilters = [site, category, status, expiry].filter((v) => v !== ALL).length;
  const resetFilters = () => {
    setSite(ALL);
    setCategory(ALL);
    setStatus(ALL);
    setExpiry(ALL);
  };
  const docCount = (n: number) => `${n} ${n === 1 ? "documento" : "documenti"}`;

  const columns: Column<DocumentRecord>[] = [
    {
      key: "name",
      header: "Documento",
      sortValue: (d) => d.name,
      cell: (d) => (
        <div className="max-w-[18rem] min-w-40">
          <p className="truncate font-medium text-foreground">{d.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {/* Da 1536px categoria e data hanno la loro colonna: qui il nome del file. */}
            <span className="2xl:hidden">
              {DOCUMENT_CATEGORY[d.category]} · {formatDate(d.date)}
            </span>
            <span className="hidden 2xl:inline">
              {d.fileName} · {formatBytes(d.sizeBytes)}
            </span>
          </p>
        </div>
      ),
    },
    { key: "site", header: "Cantiere", sortValue: (d) => siteName(d.siteId), cell: (d) => <span className="line-clamp-2 min-w-32">{siteName(d.siteId)}</span> },
    {
      key: "category",
      header: "Categoria",
      headerClassName: "hidden 2xl:table-cell",
      className: "hidden 2xl:table-cell",
      sortValue: (d) => DOCUMENT_CATEGORY[d.category],
      cell: (d) => DOCUMENT_CATEGORY[d.category],
    },
    {
      key: "date",
      header: "Data",
      headerClassName: "hidden 2xl:table-cell",
      className: "hidden 2xl:table-cell",
      sortValue: (d) => d.date,
      cell: (d) => <span className="whitespace-nowrap tabular">{formatDate(d.date)}</span>,
    },
    { key: "expiry", header: "Scadenza", sortValue: (d) => d.expiryDate ?? "9999", cell: (d) => <ExpiryLabel doc={d} now={now} stacked /> },
    { key: "status", header: "Stato", sortValue: (d) => d.status, cell: (d) => <StatusBadge def={DOCUMENT_STATUS[d.status]} /> },
    { key: "actions", header: "", align: "right", cell: (d) => <DocumentActions doc={d} layout="row" /> },
  ];

  const toggleExpiry = (filter: string) => setExpiry(expiry === filter ? ALL : filter);

  const archiveButton = (key: string, label: string, count: number) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => setSite(key)}
        aria-current={site === key ? "true" : undefined}
        className={cn(
          "flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring",
          site === key && "bg-navy-soft font-medium text-navy hover:bg-navy-soft",
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        <span className="text-xs text-muted-foreground tabular">{count}</span>
      </button>
    </li>
  );

  return (
    <>
      <PageHeader
        title="Documenti"
        description={visible ? "Documenti dei tuoi cantieri: stato, scadenze e file." : "Documenti di cantiere e aziendali: stato, scadenze e file."}
        actions={
          manage && (
            <DocumentFormDialog
              defaultSiteId={site !== ALL && site !== COMPANY ? site : null}
              onCreated={(id) => setSelected(id)}
              trigger={
                <Button>
                  <Upload /> Carica documento
                </Button>
              }
            />
          )
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap md:mb-6">
        <StatTile
          className="sm:min-w-52"
          label="Documenti scaduti"
          value={expired}
          tone={expired ? "danger" : undefined}
          pressed={expiry === "scaduti"}
          onClick={() => toggleExpiry("scaduti")}
        />
        <StatTile
          className="sm:min-w-52"
          label="In scadenza entro 30 giorni"
          value={expiring}
          tone={expiring ? "warning" : undefined}
          pressed={expiry === "entro30"}
          onClick={() => toggleExpiry("entro30")}
        />
      </div>

      {selectedId && (
        <div ref={selectedRef} className="mb-4 scroll-mt-24 md:mb-6">
          {selectedAccessible && selected ? (
            <SectionCard
              id="documento-selezionato"
              className="border-navy/30 ring-1 ring-navy/15"
              title={selected.name}
              description="Documento selezionato"
              action={
                <Button variant="ghost" size="icon-sm" onClick={() => setSelected(null)} aria-label="Chiudi dettaglio">
                  <X />
                </Button>
              }
            >
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-4">
                <InfoItem label="Cantiere" className="col-span-2 md:col-span-1">
                  {selected.siteId ? (
                    <Link href={`/cantieri/${selected.siteId}?tab=documenti`} className="text-navy underline-offset-4 hover:underline">
                      {siteName(selected.siteId)}
                    </Link>
                  ) : (
                    "Documento aziendale"
                  )}
                </InfoItem>
                <InfoItem label="Categoria">{DOCUMENT_CATEGORY[selected.category]}</InfoItem>
                <InfoItem label="Stato">
                  <StatusBadge def={DOCUMENT_STATUS[selected.status]} />
                </InfoItem>
                <InfoItem label="Data">
                  <span className="tabular">{formatDate(selected.date)}</span>
                </InfoItem>
                <InfoItem label="Scadenza">
                  <ExpiryLabel doc={selected} now={now} />
                </InfoItem>
                <InfoItem label="Caricato da">{userName(db, selected.authorId)}</InfoItem>
                <InfoItem label="Ultima modifica">
                  <span className="tabular">{formatDateTime(selected.updatedAt)}</span>
                </InfoItem>
                <InfoItem label="File" className="col-span-2">
                  {selected.fileName} · {formatBytes(selected.sizeBytes)}
                </InfoItem>
                {selected.notes && (
                  <InfoItem label="Note" className="col-span-2 md:col-span-3 xl:col-span-4">
                    <span className="font-normal">{selected.notes}</span>
                  </InfoItem>
                )}
              </dl>
              <div className="mt-5 border-t pt-4">
                <DocumentActions doc={selected} layout="panel" onDeleted={() => setSelected(null)} />
              </div>
            </SectionCard>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 shadow-xs">
              <p className="text-sm text-muted-foreground">Il documento richiesto non esiste, è stato eliminato o non è tra quelli che puoi consultare.</p>
              <Button variant="outline" size="sm" onClick={() => setSelected(null)}>
                Chiudi
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="hidden min-w-0 lg:block" aria-label="Archivio per cantiere">
          <div className="rounded-lg border bg-card p-2 shadow-xs">
            <p className="eyebrow px-2.5 pt-1.5 pb-2 text-muted-foreground-strong">Archivio per cantiere</p>
            <ul className="grid grid-cols-1 gap-0.5">
              {archiveButton(ALL, "Tutti i documenti", docs.length)}
              {user.role === "admin" && archiveButton(COMPANY, "Documenti aziendali", countFor(COMPANY))}
              {sitesWithDocs.map((s) => archiveButton(s.id, s.name, countFor(s.id)))}
            </ul>
          </div>
        </aside>

        <div className="min-w-0">
          <FilterBar
            search={<SearchInput value={q} onChange={setQ} placeholder="Cerca nome o file…" className="sm:w-64" />}
            activeCount={activeFilters}
            onReset={resetFilters}
            summary={rows.length === docs.length ? docCount(docs.length) : `${rows.length} di ${docCount(docs.length)}`}
            resultCount={rows.length}
          >
            {/* Da desktop il cantiere si sceglie dall'archivio a sinistra. */}
            <FilterSelect label="Cantiere" className="lg:hidden" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
            <FilterSelect
              label="Categoria"
              value={category}
              onChange={setCategory}
              options={(Object.keys(DOCUMENT_CATEGORY) as DocumentCategory[]).map((c) => ({ value: c, label: DOCUMENT_CATEGORY[c] }))}
              allLabel="Tutte le categorie"
            />
            <FilterSelect
              label="Stato"
              value={status}
              onChange={setStatus}
              options={(Object.keys(DOCUMENT_STATUS) as DocumentStatus[]).map((s) => ({ value: s, label: DOCUMENT_STATUS[s].label }))}
              allLabel="Tutti gli stati"
            />
            <FilterSelect
              label="Scadenza"
              value={expiry}
              onChange={setExpiry}
              options={[
                { value: "scaduti", label: "Scaduti" },
                { value: "entro30", label: "In scadenza entro 30 giorni" },
                { value: "con", label: "Con scadenza" },
                { value: "senza", label: "Senza scadenza" },
              ]}
              allLabel="Qualsiasi scadenza"
            />
          </FilterBar>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(d) => d.id}
            onRowClick={(d) => setSelected(d.id)}
            initialSort={{ key: "date", dir: "desc" }}
            empty={<EmptyState icon={FileText} title="Nessun documento" description={manage ? "Modifica i filtri o carica un nuovo documento." : "Modifica i filtri di ricerca."} />}
            mobileCard={(d) => (
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 truncate text-sm font-semibold text-navy">{d.name}</p>
                  <StatusBadge def={DOCUMENT_STATUS[d.status]} />
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {siteName(d.siteId)} · {DOCUMENT_CATEGORY[d.category]}
                </p>
                <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                  <span className="tabular">{formatDate(d.date)}</span>
                  {d.expiryDate && (
                    <>
                      <span aria-hidden>·</span> scadenza <ExpiryLabel doc={d} now={now} />
                    </>
                  )}
                </p>
              </div>
            )}
          />
          <p className="mt-4 text-xs text-muted-foreground">
            Archivio a fini organizzativi: la demo non verifica la validità legale dei documenti né attesta conformità normative.
          </p>
        </div>
      </div>
    </>
  );
}
