"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FilePlus2, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { GenerateDdtButton } from "./operation-ddt";
import { clientLoadsWithoutDdt } from "@/features/ddt/operations";
import { RegisterIncomingDialog } from "./attachment";
import {
  DDT_CREDIT_NOTE,
  DDT_IN_STATUS,
  ddtKindLabel,
  DDT_STATUS,
  ddtList,
  deliveriesWithoutDdt,
  formatDdtNumber,
  normText,
} from "@/features/ddt/format";
import { useDb, usePermission } from "@/store/hooks";
import { formatDate } from "@/lib/utils/format";
import type { DdtDocument } from "@/types/domain";

export function statusDef(d: DdtDocument) {
  return d.direction === "entrata" && d.status !== "bozza" ? DDT_IN_STATUS[d.status] : DDT_STATUS[d.status];
}

/** Elenco dei DDT in entrata e in uscita (solo titolare), con filtri e stato della nota di credito. */
export function DdtList() {
  const db = useDb();
  const can = usePermission();
  const [direction, setDirection] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [year, setYear] = useState(ALL);
  const [credit, setCredit] = useState(ALL);
  const [origin, setOrigin] = useState(ALL);
  const [q, setQ] = useState("");

  const all = ddtList(db);
  const missing = deliveriesWithoutDdt(db);
  const missingClient = clientLoadsWithoutDdt(db);
  const years = useMemo(() => [...new Set(all.map((d) => d.year).filter((y): y is number => y !== null))].sort((a, b) => b - a), [all]);
  if (!can("ddt.manage")) return <AccessDenied />;

  const supplierName = (id: string | null) => (id ? db.suppliers.find((s) => s.id === id)?.name ?? "" : "");
  const otherParty = (d: DdtDocument) => (d.direction === "entrata" ? d.sender.name : d.recipient.name);
  const rows = all.filter((d) => {
    if (direction !== ALL && d.direction !== direction) return false;
    if (status !== ALL && d.status !== status) return false;
    if (year !== ALL && String(d.year) !== year) return false;
    if (credit !== ALL && (credit === "nessuna" ? d.creditNote !== null : d.creditNote?.status !== credit)) return false;
    if (origin === "operazione" && !d.operationId) return false;
    if (origin === "manuale" && d.operationId) return false;
    if (q.trim()) {
      const hay = normText([formatDdtNumber(d), d.supplierNumber, otherParty(d), supplierName(d.supplierId), d.causale, d.notes].join(" "));
      if (!hay.includes(normText(q))) return false;
    }
    return true;
  });

  const columns: Column<DdtDocument>[] = [
    {
      key: "number",
      header: "Numero",
      cell: (d) => <span className="font-medium tabular">{formatDdtNumber(d)}</span>,
      sortValue: (d) => `${d.docDate ?? "9999"}-${String(d.number ?? 0).padStart(6, "0")}`,
    },
    { key: "kind", header: "Tipo", cell: (d) => ddtKindLabel(d), sortValue: (d) => d.kind },
    { key: "party", header: "Mittente / destinatario", cell: (d) => <span className="block max-w-72 truncate">{otherParty(d) || "—"}</span>, sortValue: (d) => otherParty(d) },
    { key: "status", header: "Stato", cell: (d) => <StatusBadge def={statusDef(d)} />, sortValue: (d) => d.status },
    { key: "credit", header: "Nota di credito", cell: (d) => (d.creditNote ? <StatusBadge def={DDT_CREDIT_NOTE[d.creditNote.status]} /> : <span className="text-muted-foreground">—</span>) },
  ];
  const count = (n: number) => `${n} DDT`;

  return (
    <>
      <PageHeader
        title="Documenti di trasporto"
        description="DDT dei fornitori (in entrata) e DDT emessi (resi e altri). Un DDT emesso non si modifica né si cancella: si annulla con un motivo e il numero resta."
        actions={
          <Button asChild>
            <Link href="/ddt/nuovo"><FilePlus2 /> Nuovo DDT</Link>
          </Button>
        }
      />

      {missing.length > 0 && (
        <SectionCard
          title={`Ricevimenti senza DDT del fornitore (${missing.length})`}
          description="DDT non registrato: aggiungi numero e data del documento del fornitore."
          className="mb-4"
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {missing.slice(0, 10).map((m) => (
              <li key={m.deliveryId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    <Link href={`/acquisti/${m.orderId}`} className="text-navy underline-offset-2 hover:underline">{m.orderNumber}</Link>
                    {" · "}{supplierName(m.supplierId) || "Fornitore"}
                  </p>
                  <p className="text-xs text-muted-foreground">Ricevuto il {formatDate(m.date)}{m.ddtNumber ? ` · indicato «${m.ddtNumber}»` : ""}</p>
                </div>
                <RegisterIncomingDialog deliveryId={m.deliveryId} />
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {missingClient.length > 0 && (
        <SectionCard
          title={`Carichi cliente senza DDT del cliente (${missingClient.length})`}
          description="DDT del cliente non registrato: aggiungi numero, data e cliente del documento ricevuto."
          className="mb-4"
          contentClassName="p-0"
        >
          <ul className="divide-y">
            {missingClient.slice(0, 10).map((op) => (
              <li key={op.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium"><Mono>{op.number}</Mono></p>
                  <p className="text-xs text-muted-foreground">Carico del {formatDate(op.occurredAt)}{op.documentRef ? ` · indicato «${op.documentRef}»` : ""}</p>
                </div>
                <GenerateDdtButton operation={op} />
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      <FilterBar
        activeCount={[direction, status, year, credit, origin].filter((v) => v !== ALL).length}
        onReset={() => {
          setOrigin(ALL);
          setDirection(ALL);
          setStatus(ALL);
          setYear(ALL);
          setCredit(ALL);
          setQ("");
        }}
        summary={rows.length === all.length ? count(all.length) : `${rows.length} di ${count(all.length)}`}
        resultCount={rows.length}
        search={<SearchInput value={q} onChange={setQ} placeholder="Numero, mittente, destinatario…" />}
      >
        <FilterSelect label="Direzione" value={direction} onChange={setDirection} allLabel="Entrata e uscita" options={[{ value: "entrata", label: "In entrata (fornitori)" }, { value: "uscita", label: "In uscita (emessi)" }]} />
        <FilterSelect label="Stato" value={status} onChange={setStatus} allLabel="Tutti gli stati" options={[{ value: "bozza", label: "Bozza" }, { value: "emesso", label: "Emesso / registrato" }, { value: "annullato", label: "Annullato" }]} />
        <FilterSelect label="Origine" value={origin} onChange={setOrigin} allLabel="Tutte le origini" options={[{ value: "operazione", label: "Da operazione di magazzino" }, { value: "manuale", label: "Senza operazione" }]} />
        <FilterSelect label="Anno" value={year} onChange={setYear} allLabel="Tutti gli anni" options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        <FilterSelect
          label="Nota di credito"
          value={credit}
          onChange={setCredit}
          allLabel="Qualsiasi"
          options={[{ value: "attesa", label: "In attesa" }, { value: "ricevuta", label: "Ricevuta" }, { value: "non_dovuta", label: "Non dovuta" }, { value: "nessuna", label: "Senza nota di credito" }]}
        />
      </FilterBar>

      <SectionCard contentClassName="p-0">
        <DataTable
          embedded
          rows={rows}
          columns={columns}
          rowKey={(d) => d.id}
          rowHref={(d) => `/ddt/${d.id}`}
          initialSort={{ key: "number", dir: "desc" }}
          empty={
            <EmptyState
              compact
              icon={FileText}
              title={all.length === 0 ? "Nessun DDT" : "Nessun DDT con questi filtri"}
              description={all.length === 0 ? "I DDT dei fornitori si registrano dal ricevimento merce degli ordini; i resi da «Restituisci al fornitore»." : undefined}
            />
          }
          mobileCard={(d) => (
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium tabular">{formatDdtNumber(d)}</p>
                <StatusBadge def={statusDef(d)} />
              </div>
              <p className="truncate text-xs text-muted-foreground">{ddtKindLabel(d)} · {otherParty(d) || "—"}</p>
              {d.creditNote && <StatusBadge className="mt-1.5" def={DDT_CREDIT_NOTE[d.creditNote.status]} />}
            </div>
          )}
        />
      </SectionCard>
    </>
  );
}
