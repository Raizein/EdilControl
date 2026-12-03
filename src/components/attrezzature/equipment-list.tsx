"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRightLeft, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type Column } from "@/components/shared/data-table";
import { ALL, FilterBar, FilterSelect, SearchInput } from "@/components/shared/filters";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { EquipmentFormDialog } from "./equipment-form-dialog";
import { EquipmentAssignDialog } from "./equipment-assign-dialog";
import { MaintenanceDate, maintenanceState } from "./maintenance";
import { useDb, usePermission } from "@/store/hooks";
import { employeeName } from "@/lib/domain/core";
import { EQUIPMENT_CATEGORY, EQUIPMENT_STATUS } from "@/config/labels";
import { formatCurrency } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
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

  if (!can("equipment.view")) return <AccessDenied />;

  const manage = can("equipment.manage");
  const showCost = can("costs.view");
  const siteName = (id: string | null) => (id ? db.sites.find((s) => s.id === id)?.name ?? "—" : "Deposito");
  const items = db.equipment;

  const rows = items.filter((e) => {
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

  const columns: Column<Equipment>[] = [
    {
      key: "name",
      header: "Mezzo / attrezzatura",
      sortValue: (e) => e.name,
      cell: (e) => (
        <div className="min-w-0">
          <p className="font-medium">{e.name}</p>
          <p className="text-xs text-muted-foreground"><Mono>{e.code}</Mono> · {EQUIPMENT_CATEGORY[e.category]}</p>
        </div>
      ),
    },
    { key: "status", header: "Stato", sortValue: (e) => e.status, cell: (e) => <StatusBadge def={EQUIPMENT_STATUS[e.status]} /> },
    { key: "site", header: "Ubicazione", sortValue: (e) => siteName(e.siteId), cell: (e) => <span className={e.siteId ? "text-sm" : "text-sm text-muted-foreground"}>{siteName(e.siteId)}</span> },
    { key: "resp", header: "Responsabile", sortValue: (e) => employeeName(db, e.responsibleId), cell: (e) => <span className="text-sm">{employeeName(db, e.responsibleId)}</span> },
    { key: "maint", header: "Prossima manutenzione", sortValue: (e) => e.nextMaintenance ?? "9999", cell: (e) => <MaintenanceDate value={e.nextMaintenance} now={now} className="text-sm" /> },
    ...(showCost
      ? [{ key: "cost", header: "Costo/giorno ind.", align: "right" as const, sortValue: (e: Equipment) => e.dailyCost, cell: (e: Equipment) => <span className="tabular">{formatCurrency(e.dailyCost)}</span> }]
      : []),
    ...(manage
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (e: Equipment) => (
              <div onClick={(ev) => ev.stopPropagation()}>
                <EquipmentAssignDialog equipment={e} trigger={<Button variant="outline" size="sm"><ArrowRightLeft /> Sposta</Button>} />
              </div>
            ),
          },
        ]
      : []),
  ];

  const chip = (label: string, value: number, filter: string, tone: string) => (
    <button
      type="button"
      onClick={() => setMaint(maint === filter ? ALL : filter)}
      aria-pressed={maint === filter}
      className={cn("flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-left transition-colors hover:border-navy/30", maint === filter && "border-navy ring-1 ring-navy")}
    >
      <span className={cn("text-lg font-semibold tabular", value ? tone : "text-navy")}>{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </button>
  );

  return (
    <>
      <PageHeader
        title="Mezzi e attrezzature"
        description={`${items.length} in elenco · ${inUse} in uso nei cantieri`}
        actions={manage && <EquipmentFormDialog trigger={<Button><Plus /> Nuovo</Button>} />}
      />
      <div className="mb-3 flex flex-wrap gap-2">
        {chip("manutenzioni scadute", overdue, "scaduta", "text-danger")}
        {chip("in scadenza entro 30 giorni", soon + overdue, "entro30", "text-warning")}
      </div>
      <FilterBar>
        <SearchInput value={q} onChange={setQ} placeholder="Cerca codice o nome…" />
        <FilterSelect label="Stato" value={status} onChange={setStatus} options={(Object.keys(EQUIPMENT_STATUS) as EquipmentStatus[]).map((s) => ({ value: s, label: EQUIPMENT_STATUS[s].label }))} allLabel="Tutti gli stati" />
        <FilterSelect label="Categoria" value={category} onChange={setCategory} options={(Object.keys(EQUIPMENT_CATEGORY) as EquipmentCategory[]).map((c) => ({ value: c, label: EQUIPMENT_CATEGORY[c] }))} allLabel="Tutte le categorie" />
        <FilterSelect label="Ubicazione" value={site} onChange={setSite} options={siteOptions} allLabel="Tutte le ubicazioni" />
      </FilterBar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(e) => e.id}
        rowHref={(e) => `/attrezzature/${e.id}`}
        initialSort={{ key: "name", dir: "asc" }}
        empty={<EmptyState icon={Wrench} title="Nessun mezzo o attrezzatura" description="Modifica i filtri di ricerca." />}
        mobileCard={(e) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy">{e.name}</p>
                <p className="text-xs text-muted-foreground"><Mono>{e.code}</Mono> · {EQUIPMENT_CATEGORY[e.category]}</p>
              </div>
              <StatusBadge def={EQUIPMENT_STATUS[e.status]} />
            </div>
            <p className="text-xs text-muted-foreground">{siteName(e.siteId)}{e.responsibleId ? ` · ${employeeName(db, e.responsibleId)}` : ""}</p>
            <p className="text-xs">Manutenzione: <MaintenanceDate value={e.nextMaintenance} now={now} /></p>
          </div>
        )}
      />
    </>
  );
}
