"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isSupabaseConfigured } from "@/config/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { generateApiKey, romeEndOfDay } from "./keys";

/**
 * Creazione di una chiave API per l'ERP (Impostazioni → Integrazione ERP).
 *
 * La chiave nasce qui, sul server, con la sessione del titolare: passa una volta a `create_api_key`
 * (che salva solo sha256) e torna al browser una sola volta per essere copiata. Non si scrive nei log.
 * Il permesso lo verifica il database (solo titolare).
 */
const input = z.object({
  name: z.string().trim().min(1, "Scrivi un nome (es. «ERP aziendale»)").max(80, "Al massimo 80 caratteri"),
  scopes: z.array(z.enum(["read", "write", "commesse:write"])).min(1, "Scegli almeno un ambito"),
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export type CreateApiKeyResult = { ok: true; key: string; prefix: string } | { ok: false; message: string };

export async function createApiKeyAction(raw: unknown): Promise<CreateApiKeyResult> {
  if (!isSupabaseConfigured) return { ok: false, message: "Disponibile solo con il database aziendale." };
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Dati non validi" };
  const { name, scopes, expiresAt } = parsed.data;
  const key = generateApiKey();
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_api_key", {
    p: {
      operation_key: randomUUID(),
      name,
      scopes,
      // Fine giornata a Roma del giorno scelto.
      expires_at: expiresAt ? romeEndOfDay(expiresAt) : null,
      key,
    },
  });
  if (error) {
    const msg = /^EC_[A-Z]+: (.*)$/.exec(error.message ?? "")?.[1];
    return { ok: false, message: msg ? msg.charAt(0).toUpperCase() + msg.slice(1) : "Creazione non riuscita: riprova." };
  }
  const prefix = (data as { prefix?: string } | null)?.prefix ?? key.slice(3, 11);
  return { ok: true, key, prefix };
}
