"use client";

import { PendingOperations } from "@/components/outbox/pending-operations";
import { useMemo } from "react";
import { Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Mono } from "@/components/shared/misc";
import { useDb, useVisibleSiteIds } from "@/store/hooks";
import { movementSign } from "@/lib/domain/inventory";
import { MOVEMENT_TYPE, UNIT } from "@/config/labels";
import { PERIODS, inPeriod, todayISO, type PeriodKey } from "@/lib/utils/dates";
import { formatDateTime } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { SignedQty, movementDirection, useMovementView } from "./movement-helpers";
import { replaceQuery, useQueryParam, useQueryText } from "./use-query-state";
import type { MovementType, StockMovement } from "@/types/domain";

const DEFAULT_PERIOD = "90g";

const SOURCE_LABEL: Record<StockMovement["sourceType"], string> = {
  seed: "Dati iniziali",
  manuale: "Registrazione di magazzino",
  rapportino: "Rapportino",
  consumo: "Consumo registrato",
  richiesta: "Consegna di una richiesta",
  ordine: "Ricevimento di un ordine",
  operazione: "Operazione di magazzino",
};

/**
 * Registro movimenti con filtri nell'URL (`cerca`, `periodo`, `tipo`, `articolo`, `magazzino`, `cantiere`) ed
 * esportazione CSV. Il capocantiere vede i movimenti interni del magazzino e quelli dei propri cantieri: i movimenti
 * degli altri cantieri non entrano né nell'elenco né nei filtri, nei conteggi o nel CSV.
 */
export function MovementsTab() {
  const db = useDb();
  const visible = useVisibleSiteIds();
  const view = useMovementView();
  const [q, setQ] = useQueryText("cerca");
  const [type, setType] = useQueryParam("tipo", ALL);
  const [product, setProduct] = useQueryParam("articolo", ALL);
  const [warehouse, setWarehouse] = useQueryParam("magazzino", ALL);
  const [site, setSite] = useQueryParam("cantiere", ALL);
  const [period, setPeriod] = useQueryParam("periodo", DEFAULT_PERIOD);

  const productOf = (m: StockMovement) => db.products.find((p) => p.id === m.productId);
  const needle = q.trim().toLowerCase();
  const rows = view.movements.filter((m) => {
    if (type !== ALL && m.type !== type) return false;
    if (product !== ALL && m.productId !== product) return false;
    if (warehouse !== ALL && m.fromWarehouseId !== warehouse && m.toWarehouseId !== warehouse) return false;
    if (site !== ALL && m.siteId !== site) return false;
    if (period !== ALL && !inPeriod(m.occurredAt, period as PeriodKey)) return false;
    if (needle) {
      const p = productOf(m);
      const details = view.detailHidden(m) ? "" : `${m.reason} ${m.documentRef}`;
      const hay = `${p?.sku ?? ""} ${p?.name ?? ""} ${details}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const exportCsv = () => {
    const headers = ["Data", "Tipo", "Verso", "Codice", "Articolo", "Quantità", "Unità", "Da magazzino", "A magazzino", "Cantiere"];
    if (view.showSupplier) headers.push("Fornitore");
    headers.push("Causale", "Documento", "Registrato da", "Origine");
    downloadCsv(
      `movimenti-magazzino-${todayISO()}.csv`,
      headers,
      [...rows]
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .map((m) => {
          const p = productOf(m);
          const hidden = view.detailHidden(m);
          return [
            formatDateTime(m.occurredAt),
            MOVEMENT_TYPE[m.type].label,
            movementDirection(m),
            p?.sku ?? "",
            p?.name ?? "",
            m.quantity,
            p ? UNIT[p.unit].short : "",
            db.warehouses.find((w) => w.id === m.fromWarehouseId)?.name ?? "",
            db.warehouses.find((w) => w.id === m.toWarehouseId)?.name ?? "",
            m.siteId ? db.sites.find((s) => s.id === m.siteId)?.name ?? "" : "",
            ...(view.showSupplier ? [db.suppliers.find((s) => s.id === m.supplierId)?.name ?? ""] : []),
            hidden ? "" : m.reason,
            hidden ? "" : m.documentRef,
            view.author(m),
            SOURCE_LABEL[m.sourceType],
          ];
        }),
    );
  };

  const columns: Column<StockMovement>[] = [
    { key: "date", header: "Data", sortValue: (m) => m.occurredAt, cell: (m) => <span className="whitespace-nowrap tabular">{formatDateTime(m.occurredAt)}</span> },
    {
      key: "product",
      header: "Articolo",
      sortValue: (m) => productOf(m)?.name ?? "",
      className: "max-w-64 2xl:max-w-md",
      cell: (m) => {
        const p = productOf(m);
        return (
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{p?.name ?? "—"}</p>
            {p && <Mono className="text-xs">{p.sku}</Mono>}
          </div>
        );
      },
    },
    { key: "type", header: "Tipo", sortValue: (m) => m.type, cell: (m) => <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} /> },
    { key: "qty", header: "Quantità", align: "right", sortValue: (m) => m.quantity * movementSign(m), cell: (m) => { const p = productOf(m); return p ? <SignedQty m={m} unit={p.unit} /> : m.quantity; } },
    { key: "route", header: "Da → a", cell: (m) => <span className="text-[0.8125rem]">{view.route(m)}</span> },
    {
      key: "reason",
      header: "Causale / documento",
      className: "hidden xl:table-cell max-w-64",
      headerClassName: "hidden xl:table-cell",
      cell: (m) => <span className={view.detailHidden(m) ? "text-xs text-muted-foreground italic" : "line-clamp-2 text-xs text-muted-foreground"}>{view.detail(m)}</span>,
    },
    { key: "user", header: "Registrato da", sortValue: (m) => view.author(m), cell: (m) => <span className="text-[0.8125rem] whitespace-nowrap">{view.author(m)}</span> },
  ];

  // Opzioni dei filtri: solo ciò che compare nei movimenti visibili all'utente.
  const productOptions = useMemo(
    () =>
      [...new Set(view.movements.map((m) => m.productId))]
        .map((id) => db.products.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
    [view.movements, db.products],
  );
  const siteOptions = [...new Set(view.movements.map((m) => m.siteId).filter((id): id is string => Boolean(id)))].map((id) => ({
    value: id,
    label: db.sites.find((s) => s.id === id)?.name ?? "—",
  }));

  // Filtri attivi = diversi dai valori iniziali (il periodo parte da 90 giorni).
  const activeCount = [type !== ALL, product !== ALL, warehouse !== ALL, site !== ALL, period !== DEFAULT_PERIOD].filter(Boolean).length;
  const resetFilters = () => {
    setQ("");
    replaceQuery((next) => {
      for (const k of ["tipo", "articolo", "magazzino", "cantiere", "periodo"]) next.delete(k);
    });
  };

  return (
    <>
      <PendingOperations area="magazzino" className="mb-4" />
      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca articolo, causale, documento…" />}
        activeCount={activeCount}
        onReset={resetFilters}
        resultCount={rows.length}
        summary={`${rows.length} ${rows.length === 1 ? "movimento" : "movimenti"}`}
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
            <Download /> Esporta CSV
          </Button>
        }
      >
        <FilterSelect label="Periodo" value={period} onChange={setPeriod} options={PERIODS.filter((p) => p.key !== "tutto").map((p) => ({ value: p.key, label: p.label }))} allLabel="Tutto il periodo" />
        <FilterSelect label="Tipo" value={type} onChange={setType} options={(Object.keys(MOVEMENT_TYPE) as MovementType[]).map((t) => ({ value: t, label: MOVEMENT_TYPE[t].label }))} allLabel="Tutti i tipi" />
        <FilterSelect label="Magazzino" value={warehouse} onChange={setWarehouse} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} allLabel="Tutti i magazzini" />
        <FilterSelect label="Articolo" value={product} onChange={setProduct} options={productOptions} allLabel="Tutti gli articoli" />
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={siteOptions} allLabel={visible ? "Tutti i miei cantieri" : "Tutti i cantieri"} />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        rowHref={(m) => `/magazzino/${m.productId}`}
        initialSort={{ key: "date", dir: "desc" }}
        pageSize={20}
        dense
        empty={<EmptyState title="Nessun movimento" description={activeCount > 0 || needle ? "Cambia la ricerca, il periodo o azzera i filtri." : "I movimenti compaiono qui dopo il primo carico."} />}
        mobileCard={(m) => {
          const p = productOf(m);
          return (
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-3">
                <p className="line-clamp-2 min-w-0 text-sm font-semibold text-navy">{p?.name ?? "—"}</p>
                {p && <SignedQty m={m} unit={p.unit} className="shrink-0 text-sm" />}
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                <span className="min-w-0 text-xs text-muted-foreground">{view.route(m)}</span>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground tabular">
                {formatDateTime(m.occurredAt)}
                {` · ${view.author(m)}`}
                {!view.detailHidden(m) && m.reason ? ` · ${m.reason}` : ""}
              </p>
            </div>
          );
        }}
      />
      <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" aria-hidden />
        <span>
          I movimenti non si modificano né si cancellano: per correggere si registra una rettifica o un reso.
          {!view.all && " Sono elencati i movimenti interni del magazzino e quelli dei tuoi cantieri."}
        </span>
      </p>
    </>
  );
}
