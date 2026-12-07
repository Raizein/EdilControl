"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Aggiorna la query string senza navigazione: Next intercetta `replaceState` e aggiorna `useSearchParams`
 * (vedi «Native History API» nella guida di Next). Nessuna nuova voce nella cronologia.
 */
export function replaceQuery(edit: (next: URLSearchParams) => void) {
  const next = new URLSearchParams(window.location.search);
  edit(next);
  const qs = next.toString();
  const { pathname } = window.location;
  window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
}

/**
 * Filtro che vive nell'URL: tornando dalla scheda di un articolo (indietro del browser o «Magazzino»)
 * i filtri sono ancora quelli scelti. `fallback` è il valore quando il parametro manca: non si scrive nell'URL.
 */
export function useQueryParam(key: string, fallback: string): [string, (value: string) => void] {
  const params = useSearchParams();
  const value = params.get(key) ?? fallback;
  const set = useCallback(
    (v: string) =>
      replaceQuery((next) => {
        if (v === fallback || v === "") next.delete(key);
        else next.set(key, v);
      }),
    [key, fallback],
  );
  return [value, set];
}

/**
 * Testo di ricerca: lo stato locale rende la digitazione immediata (letto dall'URL all'apertura),
 * l'URL lo conserva dopo una breve pausa. Per azzerarlo si usa lo stesso setter.
 */
export function useQueryText(key: string): [string, (value: string) => void] {
  const params = useSearchParams();
  const [text, setText] = useState(() => params.get(key) ?? "");
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );

  const set = useCallback(
    (v: string) => {
      setText(v);
      if (pending.current) clearTimeout(pending.current);
      const write = () =>
        replaceQuery((next) => {
          if (v.trim()) next.set(key, v.trim());
          else next.delete(key);
        });
      // Svuotare il campo aggiorna subito l'URL; la digitazione dopo una pausa.
      if (!v.trim()) write();
      else pending.current = setTimeout(write, 250);
    },
    [key],
  );
  return [text, set];
}

/** Ultimo indirizzo dell'elenco Magazzino (con scheda e filtri), per il «torna al Magazzino» della scheda articolo. */
const LAST_LIST_KEY = "edilcontrol:magazzino:elenco";

export function rememberWarehouseList() {
  try {
    sessionStorage.setItem(LAST_LIST_KEY, `${window.location.pathname}${window.location.search}`);
  } catch {
    // sessionStorage non disponibile (navigazione privata restrittiva): si torna a /magazzino.
  }
}

export function lastWarehouseList(): string {
  try {
    const v = sessionStorage.getItem(LAST_LIST_KEY);
    return v && v.startsWith("/magazzino") && !v.startsWith("/magazzino/") ? v : "/magazzino";
  } catch {
    return "/magazzino";
  }
}
