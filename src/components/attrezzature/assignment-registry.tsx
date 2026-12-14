"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRightLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { ALL, FilterBar, FilterSelect } from "@/components/shared/filters";
import { AccessDenied, Mono } from "@/components/shared/misc";
import { AssignmentLogList } from "./assignment-log";
import { employeeLabel, isVehicleCategory, siteLabel, visibleAssignmentRows } from "@/features/equipment/assignments";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { EQUIPMENT_CATEGORY } from "@/config/labels";
import type { AssignmentLogEntry, ID } from "@/types/domain";

/** Data locale (aaaa-mm-gg) di un istante, per il filtro per periodo. */
const dayOf = (isoTime: string) => {
  const d = new Date(isoTime);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Registro delle assegnazioni (ASS-AAAA-NNN) con filtri per mezzo, attrezzatura, dipendente, commessa e periodo.
 * L'operaio vede solo i mezzi che ha in carico e le righe in cui è (o era) responsabile.
 */
export function AssignmentRegistry() {
  const db = useDb();
  const can = usePermission();
  const user = useCurrentUser();
  const params = useSearchParams();

  const initialEq = params.get("mezzo") ?? ALL;
  const initialIsVehicle = initialEq !== ALL && isVehicleCategory(db.equipment.find((e) => e.id === initialEq)?.category ?? "");
  const [vehicle, setVehicle] = useState(initialIsVehicle ? initialEq : ALL);
  const [tool, setTool] = useState(initialEq !== ALL && !initialIsVehicle ? initialEq : ALL);
  const [employee, setEmployee] = useState(params.get("dipendente") ?? ALL);
  const [site, setSite] = useState(params.get("commessa") ?? ALL);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  if (!can("equipment.log")) return <AccessDenied />;

  const isWorker = user.role === "operaio";
  const all = visibleAssignmentRows(db, user);
  const ids = <K extends keyof AssignmentLogEntry>(...keys: K[]) => new Set(all.flatMap((r) => keys.map((k) => r[k] as ID | null)).filter(Boolean) as ID[]);

  const eqIds = ids("equipmentId", "vehicleId", "prevVehicleId");
  const eqOptions = (vehicleOnly: boolean) =>
    db.equipment
      .filter((e) => eqIds.has(e.id) && isVehicleCategory(e.category) === vehicleOnly)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((e) => ({ value: e.id, label: `${e.code} · ${e.name}` }));
  const empOptions = [...ids("responsibleId", "prevResponsibleId")]
    .map((id) => ({ value: id, label: employeeLabel(db, id) || "Dipendente" }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const siteOptions = [...ids("siteId", "prevSiteId")]
    .map((id) => ({ value: id, label: siteLabel(db, id) || "Commessa" }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const rows = all.filter((r) => {
    if (vehicle !== ALL && r.equipmentId !== vehicle && r.vehicleId !== vehicle && r.prevVehicleId !== vehicle) return false;
    if (tool !== ALL && r.equipmentId !== tool) return false;
    if (employee !== ALL && r.responsibleId !== employee && r.prevResponsibleId !== employee) return false;
    if (site !== ALL && r.siteId !== site && r.prevSiteId !== site) return false;
    const day = dayOf(r.createdAt);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });

  const mine = isWorker && user.employeeId ? db.equipment.filter((e) => e.responsibleId === user.employeeId) : [];
  const active = [vehicle, tool, employee, site].filter((v) => v !== ALL).length + (from ? 1 : 0) + (to ? 1 : 0);
  const count = (n: number) => `${n} ${n === 1 ? "riga" : "righe"}`;

  return (
    <>
      <PageHeader
        back={isWorker ? undefined : { href: "/attrezzature", label: "Mezzi e attrezzature" }}
        title={isWorker ? "I miei mezzi" : "Registro assegnazioni"}
        description={
          isWorker
            ? "Mezzi e attrezzature che hai in carico e le assegnazioni che ti riguardano. Sola lettura."
            : "Ogni cambio di responsabile, mezzo o commessa ha un numero ASS. Le righe non si cancellano: un errore si annulla con una nuova riga."
        }
      />

      {isWorker && (
        <SectionCard title="In carico a te" className="mb-4" contentClassName="p-0">
          {mine.length === 0 ? (
            <EmptyState compact title="Nessun mezzo in carico" />
          ) : (
            <ul className="divide-y">
              {mine.map((e) => (
                <li key={e.id} className="px-4 py-3 text-sm md:px-5">
                  <p className="font-medium text-foreground">
                    <Mono>{e.code}</Mono> · {e.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {EQUIPMENT_CATEGORY[e.category]} · {siteLabel(db, e.siteId) || "In deposito"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      <FilterBar
        activeCount={active}
        onReset={() => {
          setVehicle(ALL);
          setTool(ALL);
          setEmployee(ALL);
          setSite(ALL);
          setFrom("");
          setTo("");
        }}
        summary={rows.length === all.length ? count(all.length) : `${rows.length} di ${count(all.length)}`}
        resultCount={rows.length}
      >
        <FilterSelect label="Mezzo" value={vehicle} onChange={setVehicle} options={eqOptions(true)} allLabel="Tutti i mezzi" />
        <FilterSelect label="Attrezzatura" value={tool} onChange={setTool} options={eqOptions(false)} allLabel="Tutte le attrezzature" />
        {!isWorker && <FilterSelect label="Dipendente" value={employee} onChange={setEmployee} options={empOptions} allLabel="Tutti i dipendenti" />}
        <FilterSelect label="Commessa" value={site} onChange={setSite} options={siteOptions} allLabel="Tutte le commesse" />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Dal
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full bg-card sm:w-40" aria-label="Dal giorno" />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Al
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full bg-card sm:w-40" aria-label="Al giorno" />
        </label>
      </FilterBar>

      <SectionCard contentClassName="p-0">
        {rows.length === 0 ? (
          <EmptyState
            compact
            icon={ArrowRightLeft}
            title={all.length === 0 ? "Nessuna assegnazione nel registro" : "Nessuna riga con questi filtri"}
            description={
              all.length === 0 && !isWorker ? (
                <>
                  Apri un mezzo da <Link href="/attrezzature" className="text-navy underline">Mezzi e attrezzature</Link> e usa «Nuova assegnazione».
                </>
              ) : undefined
            }
          />
        ) : (
          <AssignmentLogList rows={rows} showEquipment />
        )}
      </SectionCard>
    </>
  );
}
