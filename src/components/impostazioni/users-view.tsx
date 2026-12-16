"use client";

import { brand } from "@/config/brand";
import Link from "next/link";
import { ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountManageDialog, LinkAccountDialog } from "@/components/impostazioni/account-dialogs";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { AccessDenied } from "@/components/shared/misc";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { visibleSiteIds } from "@/lib/permissions";
import { ROLE_LABELS, type Tone } from "@/config/labels";
import { isAuthEnabled } from "@/config/env";
import { initials } from "@/lib/utils/format";
import type { AppRole } from "@/types/domain";

const ROLE_TONE: Record<AppRole, Tone> = { admin: "navy", capocantiere: "info", operaio: "neutral" };

const ROLE_CAN: Record<AppRole, string[]> = {
  admin: ["Tutti i cantieri", "Magazzino, acquisti e fornitori", "Approvazione richieste", "Costi e report", "Impostazioni"],
  capocantiere: ["Cantieri assegnati", "Rapportini giornalieri", "Attività della squadra", "Richieste materiali", "Segnalazioni"],
  operaio: ["Il proprio cantiere", "Attività assegnate", "Materiali dichiarati nel lavoro", "Foto e segnalazioni"],
};

/**
 * Elenco utenti e ruoli. Il titolare collega un account già creato in Supabase → Authentication a una persona,
 * cambia i ruoli e disattiva gli account (funzioni della 0021, solo online). Nessuna password dall'app.
 */
export function UsersView() {
  const db = useDb();
  const can = usePermission();
  const me = useCurrentUser();
  if (!can("settings.manage")) return <AccessDenied />;

  return (
    <>
      <PageHeader
        eyebrow="Azienda"
        title="Gestione utenti"
        description={`Chi accede a ${brand.name}, con quale ruolo e su quali cantieri. Ogni ruolo vede solo ciò che gli serve.`}
        actions={
          <LinkAccountDialog
            trigger={
              <Button>
                <UserPlus className="size-4" aria-hidden />
                Collega account
              </Button>
            }
          />
        }
      />

      <SectionCard title={`${db.users.length} utenti`} description={isAuthEnabled ? "Profili letti dal database." : "Profili dimostrativi: nella demo puoi provarli da Impostazioni → Simulazione ruolo."} contentClassName="p-0">
        <ul className="divide-y">
          {db.users.map((u) => {
            const emp = u.employeeId ? db.employees.find((e) => e.id === u.employeeId) : null;
            const scope = visibleSiteIds(db, u);
            const sites = scope ? db.sites.filter((s) => scope.has(s.id)) : null;
            return (
              <li key={u.id} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-semibold text-white" aria-hidden>
                  {initials(u.fullName)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-foreground">{u.fullName}</p>
                    <StatusBadge label={ROLE_LABELS[u.role]} tone={ROLE_TONE[u.role]} />
                    {u.active === false && <StatusBadge label="Disattivato" tone="neutral" />}
                    {u.id === me.id && <span className="text-xs font-semibold text-success">Sei tu</span>}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {u.email}
                    {u.title ? ` · ${u.title}` : ""}
                  </p>
                  {emp && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Scheda personale:{" "}
                      <Link href={`/personale/${emp.id}`} className="font-medium text-muted-foreground-strong underline-offset-2 hover:underline">
                        {emp.firstName} {emp.lastName}
                      </Link>
                    </p>
                  )}
                </div>
                <div className="min-w-0 md:w-72">
                  <p className="eyebrow text-muted-foreground-strong">Cantieri visibili</p>
                  <p className="mt-0.5 text-sm">
                    {sites === null ? "Tutti" : sites.length === 0 ? "Nessuno assegnato" : sites.map((s) => s.name).join(", ")}
                  </p>
                </div>
                <div className="min-w-0 md:w-64">
                  <p className="eyebrow text-muted-foreground-strong">Può gestire</p>
                  <p className="mt-0.5 text-sm text-foreground/85">{ROLE_CAN[u.role].join(" · ")}</p>
                </div>
                {u.id !== me.id && (
                  <AccountManageDialog
                    user={u}
                    trigger={<Button variant="outline" className="min-h-11 md:min-h-9">Ruolo e accesso</Button>}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        In produzione i permessi sono verificati dal server e dalle policy di accesso del database: questa pagina mostra la configurazione, non la sostituisce.
      </p>
    </>
  );
}
