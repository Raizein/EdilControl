import { openApiSpec } from "@/features/erp-api/openapi";

/** Specifica OpenAPI dell'API per l'ERP: pubblica, non contiene dati. */
export const dynamic = "force-static";

export function GET() {
  return Response.json(openApiSpec);
}
