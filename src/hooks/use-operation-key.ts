"use client";

import { useCallback, useState } from "react";
import { uuid } from "@/lib/utils/id";

/**
 * Chiave di idempotenza per un'operazione critica (movimento, consegna, ricevimento...).
 *
 * Regole:
 * - un UUID generato all'apertura del modulo (un'istanza del componente = un modulo);
 * - resta lo stesso per ogni reinvio dello stesso modulo, anche dopo un errore o una connessione persa:
 *   se il server aveva già registrato, il reinvio non crea un secondo movimento;
 * - si rinnova solo con `renew()`, dopo un esito positivo o con «Nuova registrazione».
 *
 * - «Correggi e rinvia» di un'operazione rifiutata nella coda offline riusa la chiave della voce (`reuse(key)`):
 *   un'operazione rifiutata non è stata registrata, quindi la chiave è ancora libera e la voce si sostituisce.
 *
 * Il client invia SOLO l'UUID: il prefisso (`op:`, `manual:`, `consumo:`, `request:…`, `order:…`) lo aggiunge
 * il server, come fa l'azione locale della demo.
 */
export function useOperationKey(initial?: string) {
  const [key, setKey] = useState(() => initial ?? uuid());
  const renew = useCallback(() => setKey(uuid()), []);
  const reuse = useCallback((k: string) => setKey(k), []);
  return [key, renew, reuse] as const;
}
