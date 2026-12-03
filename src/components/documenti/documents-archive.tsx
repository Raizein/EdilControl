"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, FileText, Pencil, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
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

function ExpiryLabel({ doc, now }: { doc: DocumentRecord; now: Date }) {
  const state = expiryState(doc, now);
  if (state === "nessuna") return <span className="text-muted-foreground">—</span>;
  const d = daysUntil(doc.expiryDate as string, now);
  return (
    <span className={cn("tabular", state === "scaduto" && "font-medium text-danger", state === "in_scadenza" && "font-medium text-warning")}>
      {formatDate(doc.expiryDate)}
      {state === "scaduto" ? " · scaduto" : state === "in_scadenza" ? ` · tra ${d} gg` : ""}
    </span>
  );
}

function DocumentActions({ doc, onDeleted }: { doc: DocumentRecord; onDeleted?: () => void }) {
  const can = usePermission();
  const { run } = useActions();
  const manage = can("documents.manage");

  const remove = async () => {
    const res = run(deleteDocument, { id: doc.id }, { success: `Documento “${doc.name}” eliminato` });
    if (res.ok) {
      if (doc.storage === "indexeddb") await blobRepository.delete(doc.id).catch(() => undefined);
      onDeleted?.();
    }
    return res.ok;
  };

  return (
    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      {doc.storage === "indexeddb" ? (
        <Button variant="outline" size="sm" onClick={() => void downloadDocument(doc)}><Download /> Scarica</Button>
      ) : (
        <span className="px-1 text-[0.7rem] leading-tight text-muted-foreground">Documento dimostrativo: file non disponibile</span>
      )}
      {manage && (
        <>
          <DocumentFormDialog document={doc} trigger={<Button variant="ghost" size="icon" aria-label={`Modifica ${doc.name}`}><Pencil /></Button>} />
          <ConfirmDialog
            trigger={<Button variant="ghost" size="icon" aria-label={`Elimina ${doc.name}`}><Trash2 className="text-danger" /></Button>}
            title="Eliminare il documento?"
            description="Il documento non sarà più visibile nell'archivio e il file verrà rimosso da questo browser. L'operazione resta tracciata nel registro attività."
            confirmLabel="Elimina"
            destructive
            onConfirm={remove}
          />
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
  const router = useRouter();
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
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  useEffect(() => {
    if (selectedId) selectedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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

  const columns: Column<DocumentRecord>[] = [
    {
      key: "name",
      header: "Documento",
      sortValue: (d) => d.name,
      cell: (d) => (
        <div className="flex items-center gap-2">
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="max-w-[22rem] truncate font-medium">{d.name}</p>
            <p className="max-w-[22rem] truncate text-xs text-muted-foreground">{d.fileName} · {formatBytes(d.sizeBytes)}</p>
          </div>
        </div>
      ),
    },
    { key: "site", header: "Cantiere", sortValue: (d) => siteName(d.siteId), cell: (d) => <span className="text-sm">{siteName(d.siteId)}</span> },
    { key: "category", header: "Categoria", sortValue: (d) => DOCUMENT_CATEGORY[d.category], cell: (d) => <span className="text-sm">{DOCUMENT_CATEGORY[d.category]}</span> },
    { key: "date", header: "Data", sortValue: (d) => d.date, cell: (d) => <span className="tabular">{formatDate(d.date)}</span> },
    { key: "expiry", header: "Scadenza", sortValue: (d) => d.expiryDate ?? "9999", cell: (d) => <ExpiryLabel doc={d} now={now} /> },
    { key: "status", header: "Stato", sortValue: (d) => d.status, cell: (d) => <StatusBadge def={DOCUMENT_STATUS[d.status]} /> },
    { key: "actions", header: "", align: "right", cell: (d) => <DocumentActions doc={d} /> },
  ];

  const chip = (label: string, value: number, filter: string, tone: string) => (
    <button
      type="button"
      onClick={() => setExpiry(expiry === filter ? ALL : filter)}
      aria-pressed={expiry === filter}
      className={cn("flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-left transition-colors hover:border-navy/30", expiry === filter && "border-navy ring-1 ring-navy")}
    >
      <span className={cn("text-lg font-semibold tabular", value ? tone : "text-navy")}>{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </button>
  );

  const archiveButton = (key: string, label: string, count: number) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => setSite(key)}
        aria-current={site === key ? "true" : undefined}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted/60",
          site === key && "bg-navy/[0.06] font-medium text-navy",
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
        description={`${docs.length} documenti${visible ? " dei tuoi cantieri" : ""} · archivio dimostrativo`}
        actions={
          manage && (
            <DocumentFormDialog
              defaultSiteId={site !== ALL && site !== COMPANY ? site : null}
              onCreated={(id) => setSelected(id)}
              trigger={<Button><Upload /> Carica documento</Button>}
            />
          )
        }
      />

      <div className="mb-3 flex flex-wrap gap-2">
        {chip("scaduti", expired, "scaduti", "text-danger")}
        {chip("in scadenza entro 30 giorni", expiring, "entro30", "text-warning")}
      </div>

      {selectedId && (
        <div ref={selectedRef} className="mb-4 scroll-mt-24">
          {selectedAccessible && selected ? (
            <SectionCard
              className="border-navy/40 ring-1 ring-navy/20"
              title={<span className="flex items-center gap-2"><FileText className="size-4" /> {selected.name}</span>}
              description="Documento selezionato"
              action={<Button variant="ghost" size="icon-sm" onClick={() => setSelected(null)} aria-label="Chiudi dettaglio"><X /></Button>}
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <InfoItem label="Cantiere">
                  {selected.siteId ? <Link href={`/cantieri/${selected.siteId}?tab=documenti`} className="text-info hover:underline">{siteName(selected.siteId)}</Link> : "Documento aziendale"}
                </InfoItem>
                <InfoItem label="Categoria">{DOCUMENT_CATEGORY[selected.category]}</InfoItem>
                <InfoItem label="Data">{formatDate(selected.date)}</InfoItem>
                <InfoItem label="Scadenza"><ExpiryLabel doc={selected} now={now} /></InfoItem>
                <InfoItem label="File">{selected.fileName} · {formatBytes(selected.sizeBytes)}</InfoItem>
                <InfoItem label="Stato"><StatusBadge def={DOCUMENT_STATUS[selected.status]} /></InfoItem>
                <InfoItem label="Caricato da">{userName(db, selected.authorId)}</InfoItem>
                <InfoItem label="Ultima modifica">{formatDateTime(selected.updatedAt)}</InfoItem>
              </dl>
              {selected.notes && <p className="mt-3 text-sm text-foreground/90">{selected.notes}</p>}
              <div className="mt-4 border-t pt-3">
                <DocumentActions doc={selected} onDeleted={() => setSelected(null)} />
              </div>
            </SectionCard>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm text-muted-foreground">
              Il documento richiesto non esiste, è stato eliminato o non è tra quelli che puoi consultare.
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>Chiudi</Button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="hidden min-w-0 lg:block" aria-label="Archivio per cantiere">
          <div className="rounded-lg border bg-card p-2">
            <p className="px-2.5 pt-1 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Archivio per cantiere</p>
            <ul className="grid grid-cols-1 gap-0.5">
              {archiveButton(ALL, "Tutti i documenti", docs.length)}
              {user.role === "admin" && archiveButton(COMPANY, "Documenti aziendali", countFor(COMPANY))}
              {sitesWithDocs.map((s) => archiveButton(s.id, s.name, countFor(s.id)))}
            </ul>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-3">
          <FilterBar>
            <SearchInput value={q} onChange={setQ} placeholder="Cerca nome o file…" />
            <div className="lg:hidden">
              <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel="Tutti i cantieri" />
            </div>
            <FilterSelect label="Categoria" value={category} onChange={setCategory} options={(Object.keys(DOCUMENT_CATEGORY) as DocumentCategory[]).map((c) => ({ value: c, label: DOCUMENT_CATEGORY[c] }))} allLabel="Tutte le categorie" />
            <FilterSelect label="Stato" value={status} onChange={setStatus} options={(Object.keys(DOCUMENT_STATUS) as DocumentStatus[]).map((s) => ({ value: s, label: DOCUMENT_STATUS[s].label }))} allLabel="Tutti gli stati" />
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
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy">{d.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{siteName(d.siteId)} · {DOCUMENT_CATEGORY[d.category]}</p>
                  </div>
                  <StatusBadge def={DOCUMENT_STATUS[d.status]} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDate(d.date)}{d.expiryDate ? " · scadenza " : ""}{d.expiryDate && <ExpiryLabel doc={d} now={now} />}
                </p>
              </div>
            )}
          />
          <p className="text-xs text-muted-foreground">
            Archivio a fini organizzativi: la demo non verifica la validità legale dei documenti né attesta conformità normative.
          </p>
        </div>
      </div>
    </>
  );
}
