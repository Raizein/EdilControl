"use client";

import { useCallback, useState } from "react";
import { uuid } from "@/lib/utils/id";

/**
 * Chiave di idempotenza per un'operazione critica (movimento, consegna...).
 * Va generata all'apertura del form e rinnovata solo dopo un esito positivo:
 * un doppio clic o un reinvio dello stesso form non crea movimenti duplicati.
 */
export function useOperationKey() {
  const [key, setKey] = useState(() => uuid());
  const renew = useCallback(() => setKey(uuid()), []);
  return [key, renew] as const;
}
