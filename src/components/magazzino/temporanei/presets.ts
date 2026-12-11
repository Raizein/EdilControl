import type { StockOperationInput } from "@/lib/validation/schemas";

/** Valori completi di un'operazione precompilata (affidamento, rabbocco, rientro, consumo dalla scheda). */
export function operationPreset(v: Partial<StockOperationInput> & Pick<StockOperationInput, "kind">): StockOperationInput {
  return {
    fromWarehouseId: null,
    toWarehouseId: null,
    siteId: null,
    supplierId: null,
    employeeId: null,
    adjustment: null,
    note: "",
    reason: "",
    documentRef: "",
    lines: [],
    ...v,
  };
}
