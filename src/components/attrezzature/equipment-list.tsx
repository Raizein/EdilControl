"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRightLeft, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatTile } from "@/components/shared/stat-tile";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { EquipmentFormDialog } from "./equipment-form-dialog";
import { EquipmentAssignDialog } from "./equipment-assign-dialog";
import { MaintenanceDate, maintenanceState } from "./maintenance";
import { useDb, usePermission } from "@/store/hooks";
import { employeeName } from "@/lib/domain/core";
import { EQUIPMENT_CATEGORY, EQUIPMENT_STATUS } from "@/config/labels";
import { formatCurrency } from "@/lib/utils/format";
import type { Equipment, EquipmentCategory, EquipmentStatus } from "@/types/domain";

const DEPOT = "__deposito__";

export function EquipmentList() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("stato") ?? ALL);
  const [category, setCategory] = useState(ALL);
  const [site, setSite] = useState(params.get("cantiere") ?? ALL);
  const [maint, setMaint] = useState(params.get("manutenzione") ?? ALL);
  // Disattivati (dismessi, 0024): nascosti di default, visibili con il filtro «Mostra».
  const [shown, setShown] = useState<string>("attivi");

  if (!can("equipment.view")) return <AccessDenied />;

  const manage = can("equipment.manage");
  const assign = can("equipment.assign");
  const showCost = can("costs.view");
  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Deposito");
  const items = db.equipment.filter((e) => e.active);

  const rows = db.equipment.filter((e) => {
    if (shown === "attivi" && !e.active) return false;
    if (shown === "disattivati" && e.active) return false;
    if (status !== ALL && e.status !== status) return false;
    if (category !== ALL && e.category !== category) return false;
    if (site === DEPOT && e.siteId) return false;
    if (site !== ALL && site !== DEPOT && e.siteId !== site) return false;
    if (maint === "scaduta" && maintenanceState(e.nextMaintenance, now) !== "scaduta") return false;
    if (maint === "entro30" && !["scaduta", "imminente"].includes(maintenanceState(e.nextMaintenance, now))) return false;
    if (q && !`${e.code} ${e.name} ${e.notes}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  const overdue = items.filter((e) => maintenanceState(e.nextMaintenance, now) === "scaduta").length;
  const soon = items.filter((e) => maintenanceState(e.nextMaintenance, now) === "imminente").length;
  const inUse = items.filter((e) => e.status === "in_uso").length;

  const siteOptions = [
    { value: DEPOT, label: "In deposito" },
    ...[...new Set(items.map((e) => e.siteId).filter(Boolean) as string[])].map((id) => ({ value: id, label: siteName(id) })),
  ];
  const activeFilters = [status, category, site, maint].filter((v) => v !== ALL).length + (shown !== "attivi" ? 1 : 0);
  const count = (n: number) => `${n} ${n === 1 ? "mezzo o attrezzatura" : "mezzi e attrezzature"}`;
  const toggleMaint = (filter: string) => setMaint(maint === filter ? ALL : filter);

  const columns: Column<Equipment>[] = [
    {
      key: "name",
      header: "Mezzo / attrezzatura",
      sortValue: (e) => e.name,
      cell: (e) => (
        <div className="min-w-44">
          <p className="font-medium text-foreground">{e.name}</p>
          <p className="text-xs text-muted-foreground">
            <Mono className="text-xs">{e.code}</Mono> · {EQUIPMENT_CATEGORY[e.category]}
          </p>
        </div>
      ),
    },
    {
      key: "status", header: "Stato", sortValue: (e) => e.status,
      cell: (e) => (e.active ? <StatusBadge def={EQUIPMENT_STATUS[e.status]} /> : <StatusBadge label="Disattivato" tone="neutral" />),
    },
    { key: "site", header: "Ubicazione", sortValue: (e) => siteName(e.siteId), cell: (e) => <span className={e.siteId ? undefined : "text-muted-foreground"}>{siteName(e.siteId)}</span> },
    { key: "resp", header: "Responsabile", sortValue: (e) => employeeName(db, e.responsibleId), cell: (e) => employeeName(db, e.responsibleId) },
    { key: "maint", header: "Prossima manutenzione", sortValue: (e) => e.nextMaintenance ?? "9999", cell: (e) => <MaintenanceDate value={e.nextMaintenance} now={now} stacked /> },
    ...(showCost
      ? [{ key: "cost", header: "Costo giornaliero (stima)", align: "right" as const, sortValue: (e: Equipment) => e.dailyCost, cell: (e: Equipment) => <span className="tabular">{formatCurrency(e.dailyCost)}</span> }]
      : []),
    ...(assign
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (e: Equipment) => (
              // Il pulsante (e il dialog, che risale l'albero React) non deve aprire anche la scheda della riga.
              <div onClick={(ev) => ev.stopPropagation()}>
                <EquipmentAssignDialog
                  equipment={e}
                  trigger={
                    <Button variant="outline" size="sm" aria-label={`Nuova assegnazione di ${e.name}`}>
                      <ArrowRightLeft /> Assegna
                    </Button>
                  }
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Mezzi e attrezzature"
        description={`${items.length} in elenco · ${inUse} in uso nei cantieri`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/attrezzature/assegnazioni">
                <ArrowRightLeft /> Registro assegnazioni
              </Link>
            </Button>
            {manage && (
              <EquipmentFormDialog
                trigger={
                  <Button>
                    <Plus /> Nuovo mezzo
                  </Button>
                }
              />
            )}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap md:mb-6">
        <StatTile
          className="sm:min-w-52"
          label="Manutenzioni scadute"
          value={overdue}
          tone={overdue ? "danger" : undefined}
          pressed={maint === "scaduta"}
          onClick={() => toggleMaint("scaduta")}
        />
        <StatTile
          className="sm:min-w-52"
          label="In scadenza entro 30 giorni"
          value={soon + overdue}
          tone={soon + overdue ? "warning" : undefined}
          pressed={maint === "entro30"}
          onClick={() => toggleMaint("entro30")}
        />
      </div>

      <FilterBar
        search={<SearchInput value={q} onChange={setQ} placeholder="Cerca codice o nome…" />}
        activeCount={activeFilters}
        onReset={() => {
          setStatus(ALL);
          setCategory(ALL);
          setSite(ALL);
          setMaint(ALL);
          setShown("attivi");
        }}
        summary={rows.length === items.length ? count(items.length) : `${rows.length} di ${count(items.length)}`}
        resultCount={rows.length}
      >
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={(Object.keys(EQUIPMENT_STATUS) as EquipmentStatus[]).map((s) => ({ value: s, label: EQUIPMENT_STATUS[s].label }))} allLabel="Tutti gli stati" />
        <FilterSelect label="Categoria" value={category} onChange={setCategory} options={(Object.keys(EQUIPMENT_CATEGORY) as EquipmentCategory[]).map((c) => ({ value: c, label: EQUIPMENT_CATEGORY[c] }))} allLabel="Tutte le categorie" />
        <FilterSelect label="Ubicazione" value={site} onChange={setSite} options={siteOptions} allLabel="Tutte le ubicazioni" />
        <FilterSelect label="Mostra" value={shown} onChange={setShown} options={[{ value: "attivi", label: "Solo attivi" }, { value: "disattivati", label: "Solo disattivati" }]} allLabel="Attivi e disattivati" />
      </FilterBar>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(e) => e.id}
        rowHref={(e) => `/attrezzature/${e.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        empty={<EmptyState icon={Wrench} title="Nessun mezzo o attrezzatura" description="Modifica i filtri di ricerca." />}
        mobileCard={(e) => (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate text-sm font-semibold text-navy">{e.name}</p>
              <StatusBadge def={EQUIPMENT_STATUS[e.status]} />
              {!e.active && <StatusBadge label="Disattivato" tone="neutral" />}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              <Mono className="text-xs">{e.code}</Mono> · {EQUIPMENT_CATEGORY[e.category]}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {siteName(e.siteId)}
              {e.responsibleId ? ` · ${employeeName(db, e.responsibleId)}` : ""}
            </p>
            <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
              Manutenzione: <MaintenanceDate value={e.nextMaintenance} now={now} />
            </p>
          </div>
        )}
      />
    </>
  );
}
