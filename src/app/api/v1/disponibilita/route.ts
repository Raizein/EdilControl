import { handleDisponibilita } from "@/features/erp-api/server";

/**
 * API per l'ERP — GET /api/v1/disponibilita?site_code=…&operator_code=…. Chiave in `Authorization: Bearer <chiave>`.
 * La verifica della chiave, i limiti e il registro sono nel database (funzioni api_v1_*):
 * vedi src/features/erp-api/server.ts e docs/api-erp.md.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  return handleDisponibilita(request);
}
