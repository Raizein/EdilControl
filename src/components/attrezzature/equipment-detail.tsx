"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRightLeft, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AccessDenied, Mono, NotFoundState } from "@/components/shared/misc";
import { EquipmentFormDialog } from "./equipment-form-dialog";
import { EquipmentAssignDialog } from "./equipment-assign-dialog";
import { MaintenanceDate } from "./maintenance";
import { useDb, usePermission } from "@/store/hooks";
import { employeeName, userName } from "@/lib/domain/core";
import { EQUIPMENT_CATEGORY, EQUIPMENT_STATUS } from "@/config/labels";
import { daysBetween } from "@/lib/utils/dates";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils/format";

export function EquipmentDetail({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const now = useMemo(() => new Date(), []);

  const eq = db.equipment.find((e) => e.id === id);
  if (!eq) return <NotFoundState what="Attrezzatura" backHref="/attrezzature" backLabel="Torna a mezzi e attrezzature" />;
  if (!can("equipment.view")) return <AccessDenied />;

  const manage = can("equipment.manage");
  const site = eq.siteId ? db.sites.find((s) => s.id === eq.siteId) : null;
  const history = db.equipmentAssignments.filter((a) => a.equipmentId === eq.id).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const log = db.auditLogs.filter((l) => l.entityType === "equipment" && l.entityId === eq.id).sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      <PageHeader
        back={{ href: "/attrezzature", label: "Mezzi e attrezzature" }}
        title={eq.name}
        meta={
          <>
            <Mono>{eq.code}</Mono>
            <StatusBadge def={EQUIPMENT_STATUS[eq.status]} />
            <span className="text-xs text-muted-foreground">{EQUIPMENT_CATEGORY[eq.category]}</span>
          </>
        }
        actions={
          manage && (
            <div className="flex flex-wrap gap-2">
              <EquipmentAssignDialog equipment={eq} trigger={<Button variant="outline"><ArrowRightLeft /> Assegna / trasferisci</Button>} />
              <EquipmentFormDialog equipment={eq} trigger={<Button variant="outline"><Pencil /> Modifica</Button>} />
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="grid grid-cols-1 min-w-0 content-start gap-4 xl:col-span-2">
          <SectionCard title="Dati principali">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <InfoItem label="Ubicazione">
                {site ? <Link href={`/cantieri/${site.id}`} className="text-info hover:underline">{site.name}</Link> : "Deposito"}
              </InfoItem>
              <InfoItem label="Responsabile">{employeeName(db, eq.responsibleId)}</InfoItem>
              <InfoItem label="Data di acquisto">{formatDate(eq.purchaseDate)}</InfoItem>
              <InfoItem label="Prossima manutenzione"><MaintenanceDate value={eq.nextMaintenance} now={now} /></InfoItem>
              {can("costs.view") && (
                <InfoItem label="Costo giornaliero indicativo">
                  {formatCurrency(eq.dailyCost)}
                  <span className="block text-[0.7rem] font-normal text-muted-foreground">Stima interna per il controllo costi</span>
                </InfoItem>
              )}
            </dl>
            {eq.notes && <p className="mt-4 border-t pt-3 text-sm text-foreground/90">{eq.notes}</p>}
            <p className="mt-3 text-xs text-muted-foreground">
              Le scadenze di manutenzione sono promemoria interni della demo e non attestano verifiche o controlli obbligatori.
            </p>
          </SectionCard>

          <SectionCard title="Storico assegnazioni" contentClassName="p-0">
            {history.length === 0 ? (
              <EmptyState compact title="Nessuna assegnazione registrata" />
            ) : (
              <ol className="divide-y">
                {history.map((h) => {
                  const s = h.siteId ? db.sites.find((x) => x.id === h.siteId) : null;
                  const days = daysBetween(h.startDate, h.endDate ?? now) + 1;
                  return (
                    <li key={h.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {s ? <Link href={`/cantieri/${s.id}`} className="hover:underline">{s.name}</Link> : "Deposito"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Responsabile: {employeeName(db, h.responsibleId)}{h.note ? ` · ${h.note}` : ""} · registrato da {userName(db, h.createdBy)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs tabular">{formatDate(h.startDate)} → {h.endDate ? formatDate(h.endDate) : "oggi"}</p>
                        <p className="text-[0.7rem] text-muted-foreground">
                          {days} {days === 1 ? "giorno" : "giorni"}
                          {can("costs.view") ? ` · stima ${formatCurrency(days * eq.dailyCost)}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </SectionCard>
        </div>

        <div className="grid grid-cols-1 min-w-0 content-start gap-4">
          <SectionCard title="Registro operazioni" contentClassName="p-0">
            {log.length === 0 ? (
              <EmptyState compact title="Nessuna operazione registrata" />
            ) : (
              <ol className="divide-y">
                {log.map((l) => (
                  <li key={l.id} className="px-4 py-2">
                    <p className="text-sm">{l.summary}</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(l.at)} · {userName(db, l.userId)}</p>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
