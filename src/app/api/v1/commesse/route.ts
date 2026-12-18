import { handleCommesse } from "@/features/erp-api/server";

/**
 * API per l'ERP — POST /api/v1/commesse (commesse in bozza, ambito commesse:write). Chiave in `Authorization: Bearer <chiave>`.
 * La verifica della chiave, i limiti e il registro sono nel database (funzioni api_v1_*):
 * vedi src/features/erp-api/server.ts e docs/api-erp.md.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST(request: Request) {
  return handleCommesse(request);
}
