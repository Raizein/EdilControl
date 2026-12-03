"use client";

import { useCallback } from "react";
import { useCurrentUser, useVisibleSiteIds } from "@/store/hooks";
import type { Employee } from "@/types/domain";

/**
 * Dipendenti consultabili dall'utente: il titolare vede tutti, il capocantiere
 * solo il personale dei propri cantieri (oltre a sé stesso).
 * Nella versione reale lo stesso filtro va applicato dalle policy RLS.
 */
export function useEmployeeScope() {
  const user = useCurrentUser();
  const visible = useVisibleSiteIds();
  return useCallback(
    (e: Employee) => visible === null || e.id === user.employeeId || (e.siteId !== null && visible.has(e.siteId)),
    [visible, user.employeeId],
  );
}
