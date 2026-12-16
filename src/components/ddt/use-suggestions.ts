"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppState, useDb } from "@/store/hooks";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { fieldSuggestions, partySuggestions, type DdtTextField } from "@/features/ddt/format";
import type { DdtParty } from "@/types/domain";

const SERVER_FIELD: Record<DdtTextField, string> = {
  port: "port",
  transportBy: "transport_by",
  goodsAppearance: "goods_appearance",
  carrier: "carrier",
  causale: "causale",
};

/** Ritardo prima di chiedere al server mentre si scrive. */
const DEBOUNCE_MS = 200;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Suggerimenti di mittente/destinatario. Supabase: `ddt_party_suggestions` (solo titolare, solo la propria azienda);
 * se la chiamata non riesce si usano i DDT già letti, con la stessa regola. Demo: calcolo locale.
 */
export function usePartySuggestions(role: "mittente" | "destinatario", query: string): (DdtParty & { source: string })[] {
  const db = useDb();
  const { mode } = useAppState();
  const q = useDebounced(query, DEBOUNCE_MS);
  const local = useMemo(() => partySuggestions(db, role, q), [db, role, q]);
  const [remote, setRemote] = useState<{ q: string; rows: (DdtParty & { source: string })[] } | null>(null);

  useEffect(() => {
    if (mode !== "supabase") return;
    let alive = true;
    getSupabaseBrowserClient()
      .rpc("ddt_party_suggestions", { p_role: role, p_query: q })
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        setRemote({ q, rows: data.map((r) => ({ name: r.name, address: r.address, vat: r.vat, place: r.place, source: r.source })) });
      });
    return () => {
      alive = false;
    };
  }, [mode, role, q]);

  return mode === "supabase" && remote && remote.q === q ? remote.rows : local;
}

/** Suggerimenti per porto, trasporto a cura di, aspetto dei beni, vettore, causale (testo libero). */
export function useFieldSuggestions(field: DdtTextField, query: string): string[] {
  const db = useDb();
  const { mode } = useAppState();
  const q = useDebounced(query, DEBOUNCE_MS);
  const local = useMemo(() => fieldSuggestions(db, field, q), [db, field, q]);
  const [remote, setRemote] = useState<{ q: string; rows: string[] } | null>(null);

  useEffect(() => {
    if (mode !== "supabase") return;
    let alive = true;
    getSupabaseBrowserClient()
      .rpc("ddt_field_suggestions", { p_field: SERVER_FIELD[field], p_query: q })
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        setRemote({ q, rows: data.map((r) => r.value) });
      });
    return () => {
      alive = false;
    };
  }, [mode, field, q]);

  return mode === "supabase" && remote && remote.q === q ? remote.rows : local;
}
