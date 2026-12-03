"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useDb } from "@/store/hooks";
import { movementSign } from "@/lib/domain/inventory";
import { userName } from "@/lib/domain/core";
import { MOVEMENT_TYPE, UNIT } from "@/config/labels";
import { PERIODS, inPeriod, todayISO, type PeriodKey } from "@/lib/utils/dates";
import { formatDateTime } from "@/lib/utils/format";
import { downloadCsv } from "@/lib/utils/csv";
import { movementRoute, SignedQty } from "./movement-helpers";
import type { MovementType, StockMovement } from "@/types/domain";

/** Registro movimenti di magazzino con filtri ed esportazione CSV. */
export function MovementsTab() {
  const db = useDb();
  const [q, setQ] = useState("");
  const [type, setType] = useState(ALL);
  const [product, setProduct] = useState(ALL);
  const [warehouse, setWarehouse] = useState(ALL);
  const [site, setSite] = useState(ALL);
  const [period, setPeriod] = useState<string>("90g");

  const productOf = (m: StockMovement) => db.products.find((p) => p.id === m.productId);
  const rows = db.movements.filter((m) => {
    if (type !== ALL && m.type !== type) return false;
    if (product !== ALL && m.productId !== product) return false;
    if (warehouse !== ALL && m.fromWarehouseId !== warehouse && m.toWarehouseId !== warehouse) return false;
    if (site !== ALL && m.siteId !== site) return false;
    if (period !== ALL && !inPeriod(m.occurredAt, period as PeriodKey)) return false;
    if (q) {
      const p = productOf(m);
      const hay = `${p?.sku ?? ""} ${p?.name ?? ""} ${m.reason} ${m.documentRef}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const exportCsv = () => {
    downloadCsv(
      `movimenti-magazzino-${todayISO()}.csv`,
      ["Data", "Tipo", "SKU", "Prodotto", "Quantità", "Unità", "Segno", "Da magazzino", "A magazzino", "Cantiere", "Fornitore", "Causale", "Documento", "Utente", "Origine"],
      [...rows]
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .map((m) => {
          const p = productOf(m);
          const sign = movementSign(m);
          return [
            formatDateTime(m.occurredAt),
            MOVEMENT_TYPE[m.type].label,
            p?.sku ?? "",
            p?.name ?? "",
            m.quantity,
            p ? UNIT[p.unit].short : "",
            sign > 0 ? "Entrata" : sign < 0 ? "Uscita" : "Trasferimento",
            db.warehouses.find((w) => w.id === m.fromWarehouseId)?.name ?? "",
            db.warehouses.find((w) => w.id === m.toWarehouseId)?.name ?? "",
            db.sites.find((s) => s.id === m.siteId)?.name ?? "",
            db.suppliers.find((s) => s.id === m.supplierId)?.name ?? "",
            m.reason,
            m.documentRef,
            userName(db, m.userId),
            m.sourceType,
          ];
        }),
    );
  };

  const columns: Column<StockMovement>[] = [
    { key: "date", header: "Data", sortValue: (m) => m.occurredAt, cell: (m) => <span className="text-xs whitespace-nowrap tabular">{formatDateTime(m.occurredAt)}</span> },
    { key: "type", header: "Tipo", sortValue: (m) => m.type, cell: (m) => <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} /> },
    {
      key: "product",
      header: "Prodotto",
      sortValue: (m) => productOf(m)?.name ?? "",
      cell: (m) => {
        const p = productOf(m);
        return (
          <div className="min-w-0">
            <p className="truncate font-medium">{p?.name ?? "—"}</p>
            <p className="text-xs text-muted-foreground">{p?.sku}</p>
          </div>
        );
      },
    },
    { key: "qty", header: "Quantità", align: "right", sortValue: (m) => m.quantity * movementSign(m), cell: (m) => { const p = productOf(m); return p ? <SignedQty m={m} unit={p.unit} /> : m.quantity; } },
    { key: "route", header: "Percorso", cell: (m) => <span className="text-xs">{movementRoute(db, m)}</span> },
    { key: "reason", header: "Causale / documento", cell: (m) => <span className="line-clamp-2 text-xs text-muted-foreground">{[m.reason, m.documentRef].filter(Boolean).join(" · ") || "—"}</span> },
    { key: "user", header: "Utente", sortValue: (m) => userName(db, m.userId), cell: (m) => <span className="text-xs">{userName(db, m.userId)}</span> },
  ];

  const activeProducts = [...new Set(db.movements.map((m) => m.productId))]
    .map((id) => db.products.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sitesWithMovements = [...new Set(db.movements.map((m) => m.siteId).filter(Boolean) as string[])].map((id) => ({ value: id, label: db.sites.find((s) => s.id === id)?.name ?? "—" }));

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca prodotto, causale, documento…" className="sm:w-72" />
        <FilterSelect label="Tipo" value={type} onChange={setType} options={(Object.keys(MOVEMENT_TYPE) as MovementType[]).map((t) => ({ value: t, label: MOVEMENT_TYPE[t].label }))} allLabel="Tutti i tipi" />
        <FilterSelect label="Prodotto" value={product} onChange={setProduct} options={activeProducts.map((p) => ({ value: p.id, label: `${p.sku} · ${p.name}` }))} allLabel="Tutti i prodotti" />
        <FilterSelect label="Magazzino" value={warehouse} onChange={setWarehouse} options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} allLabel="Tutti i magazzini" />
        <FilterSelect label="Cantiere" value={site} onChange={setSite} options={sitesWithMovements} allLabel="Tutti i cantieri" />
        <FilterSelect label="Periodo" value={period} onChange={setPeriod} options={PERIODS.filter((p) => p.key !== "tutto").map((p) => ({ value: p.key, label: p.label }))} allLabel="Tutto il periodo" />
        <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
          <Download /> Esporta CSV
        </Button>
      </FilterBar>
      <p className="text-xs text-muted-foreground">{rows.length} movimenti. I movimenti non si modificano né si cancellano: per correggere registra una rettifica o un reso.</p>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        rowHref={(m) => `/magazzino/${m.productId}`}
        initialSort={{ key: "date", dir: "desc" }}
        pageSize={20}
        dense
        empty={<EmptyState title="Nessun movimento" description="Modifica i filtri o il periodo." />}
        mobileCard={(m) => {
          const p = productOf(m);
          return (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge def={MOVEMENT_TYPE[m.type]} label={MOVEMENT_TYPE[m.type].short} />
                {p && <SignedQty m={m} unit={p.unit} />}
              </div>
              <p className="truncate text-sm font-medium">{p?.name}</p>
              <p className="text-xs text-muted-foreground">{movementRoute(db, m)}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(m.occurredAt)} · {userName(db, m.userId)}{m.reason ? ` · ${m.reason}` : ""}</p>
            </div>
          );
        }}
      />
    </div>
  );
}
