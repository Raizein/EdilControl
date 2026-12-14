"use client";

import { brand } from "@/config/brand";
import { useMemo } from "react";
import Link from "next/link";
import { ChevronRight, HardHat, KeyRound, LogOut, Phone, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard, InfoItem } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { useCurrentUser, useDb, useVisibleSiteIds } from "@/store/hooks";
import { ROLE_LABELS } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import { signOut } from "@/lib/auth/actions";
import { UPDATE_PASSWORD_PATH } from "@/lib/auth/paths";
import { formatDateTime, formatRelative, initials } from "@/lib/utils/format";
import { workLog } from "@/features/worker/service";

/** Profilo personale: chi sono, dove lavoro, cosa ho registrato di recente. */
export function ProfileView() {
  const db = useDb();
  const user = useCurrentUser();
  const siteIds = useVisibleSiteIds();
  const now = useMemo(() => new Date(), []);
  const emp = user.employeeId ? db.employees.find((e) => e.id === user.employeeId) : null;
  const sites = siteIds === null ? null : db.sites.filter((s) => siteIds.has(s.id));
  const recent = db.auditLogs.filter((a) => a.userId === user.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const weekHours = workLog(db, user.id)
    .filter((w) => w.at >= weekAgo)
    .reduce((sum, w) => sum + w.hours, 0);
  const myActivities = emp ? db.activities.filter((a) => a.assigneeId === emp.id && a.status !== "completata").length : 0;

  return (
    <>
      <PageHeader eyebrow="Account" title="Profilo" />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard className="min-w-0 lg:col-span-2">
          <div className="flex items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-navy text-lg font-semibold text-white" aria-hidden>
              {initials(user.fullName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold text-navy">{user.fullName}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <StatusBadge label={ROLE_LABELS[user.role]} tone="navy" />
                {!isAuthEnabled && <span className="text-xs text-muted-foreground">profilo simulato</span>}
              </div>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <InfoItem label="Mansione">{emp?.jobTitle ?? user.title}</InfoItem>
            <InfoItem label="Email">{user.email}</InfoItem>
            {emp?.phone && (
              <InfoItem label="Telefono">
                <a href={`tel:${emp.phone.replace(/\s/g, "")}`} className="inline-flex min-h-8 items-center gap-1.5 underline-offset-2 hover:underline">
                  <Phone className="size-3.5" aria-hidden /> {emp.phone}
                </a>
              </InfoItem>
            )}
            <InfoItem label={sites && sites.length === 1 ? "Cantiere" : "Cantieri"}>
              {sites === null ? (
                "Tutti i cantieri"
              ) : sites.length === 0 ? (
                "Nessun cantiere assegnato"
              ) : (
                <span className="flex flex-col gap-1">
                  {sites.map((s) => (
                    <Link key={s.id} href={`/cantieri/${s.id}`} className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
                      <HardHat className="size-3.5 text-muted-foreground" aria-hidden /> {s.name}
                    </Link>
                  ))}
                </span>
              )}
            </InfoItem>
          </dl>
        </SectionCard>

        <SectionCard className="min-w-0" title="Account">
          <div className="grid grid-cols-1 gap-2">
            {user.role !== "admin" && (
              <div className="mb-2 grid grid-cols-2 gap-2">
                <div className="rounded-md border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground-strong">Attività da fare</p>
                  <p className="tabular text-xl font-semibold text-navy">{myActivities}</p>
                </div>
                <div className="rounded-md border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground-strong">Ore registrate negli ultimi 7 giorni</p>
                  <p className="tabular text-xl font-semibold text-navy">{weekHours.toLocaleString("it-IT")}</p>
                </div>
              </div>
            )}
            <Button asChild variant="outline" className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left md:min-h-9">
              <Link href="/impostazioni">
                <Settings /> {isAuthEnabled ? "Impostazioni" : "Impostazioni e cambio profilo demo"}
              </Link>
            </Button>
            {isAuthEnabled && (
              <>
                <Button asChild variant="outline" className="justify-start">
                  <Link href={UPDATE_PASSWORD_PATH}>
                    <KeyRound /> Cambia password
                  </Link>
                </Button>
                <form action={signOut}>
                  <Button type="submit" variant="outline" className="w-full justify-start">
                    <LogOut /> Esci
                  </Button>
                </form>
              </>
            )}
          </div>
        </SectionCard>
      </div>

      <SectionCard className="mt-4" title="Le mie ultime operazioni" description={`Quello che hai salvato di recente in ${brand.name}.`} contentClassName="p-0">
        {recent.length === 0 ? (
          <EmptyState compact title="Nessuna operazione registrata" />
        ) : (
          <ul className="divide-y">
            {recent.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <p className="min-w-0 flex-1 text-sm text-foreground/90">{a.summary.replace(/ \[lavoro:[^\]]*\]$/, "")}</p>
                <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.at} title={formatDateTime(a.at)}>
                  {formatRelative(a.at, now)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </>
  );
}
