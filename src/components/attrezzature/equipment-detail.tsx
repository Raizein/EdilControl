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

  const linkClass = "text-navy underline-offset-4 hover:underline";

  return (
    <>
      <PageHeader
        back={{ href: "/attrezzature", label: "Mezzi e attrezzature" }}
        title={eq.name}
        meta={
          <>
            <Mono>{eq.code}</Mono>
            <StatusBadge def={EQUIPMENT_STATUS[eq.status]} />
            <span className="text-muted-foreground">{EQUIPMENT_CATEGORY[eq.category]}</span>
          </>
        }
        actions={
          manage && (
            <>
              <EquipmentFormDialog
                equipment={eq}
                trigger={
                  <Button variant="outline">
                    <Pencil /> Modifica
                  </Button>
                }
              />
              <EquipmentAssignDialog
                equipment={eq}
                trigger={
                  <Button>
                    <ArrowRightLeft />
                    <span className="sm:hidden">Assegna</span>
                    <span className="hidden sm:inline">Assegna / trasferisci</span>
                  </Button>
                }
              />
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="grid min-w-0 grid-cols-1 content-start gap-4 xl:col-span-2">
          <SectionCard title="Dati principali">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3">
              <InfoItem label="Ubicazione">
                {site ? (
                  <Link href={`/cantieri/${site.id}`} className={linkClass}>
                    {site.name}
                  </Link>
                ) : (
                  "Deposito"
                )}
              </InfoItem>
              <InfoItem label="Responsabile">{employeeName(db, eq.responsibleId)}</InfoItem>
              <InfoItem label="Data di acquisto">
                <span className="tabular">{formatDate(eq.purchaseDate)}</span>
              </InfoItem>
              <InfoItem label="Prossima manutenzione">
                <MaintenanceDate value={eq.nextMaintenance} now={now} stacked />
              </InfoItem>
              {can("costs.view") && (
                <InfoItem label="Costo giornaliero indicativo">
                  <span className="tabular">{formatCurrency(eq.dailyCost)}</span>
                  <span className="block text-xs font-normal text-muted-foreground">Stima interna per il controllo costi</span>
                </InfoItem>
              )}
              {eq.notes && (
                <InfoItem label="Note" className="col-span-2 md:col-span-3">
                  <span className="font-normal">{eq.notes}</span>
                </InfoItem>
              )}
            </dl>
            <p className="mt-5 border-t pt-3 text-xs text-muted-foreground">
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
                    <li key={h.id} className="px-4 py-3 md:px-5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 text-sm font-medium text-foreground">
                          {s ? (
                            <Link href={`/cantieri/${s.id}`} className={linkClass}>
                              {s.name}
                            </Link>
                          ) : (
                            "Deposito"
                          )}
                        </p>
                        <p className="shrink-0 text-xs text-muted-foreground-strong tabular">
                          {formatDate(h.startDate)} → {h.endDate ? formatDate(h.endDate) : "oggi"}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Responsabile: {employeeName(db, h.responsibleId)}
                        {h.note ? ` · ${h.note}` : ""} · registrato da {userName(db, h.createdBy)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular">
                        {days} {days === 1 ? "giorno" : "giorni"}
                        {can("costs.view") && eq.dailyCost !== null ? ` · stima ${formatCurrency(days * eq.dailyCost)}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </SectionCard>
        </div>

        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <SectionCard title="Registro operazioni" contentClassName="p-0">
            {log.length === 0 ? (
              <EmptyState compact title="Nessuna operazione registrata" />
            ) : (
              <ol className="divide-y">
                {log.map((l) => (
                  <li key={l.id} className="px-4 py-3 md:px-5">
                    <p className="text-sm text-foreground">{l.summary}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      <span className="tabular">{formatDateTime(l.at)}</span> · {userName(db, l.userId)}
                    </p>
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
