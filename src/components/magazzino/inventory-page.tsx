"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight, PackageMinus, PackagePlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { AccessDenied } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { useDb, usePermission } from "@/store/hooks";
import { buildStockIndex, inventoryValue, lowStockProducts } from "@/lib/domain/inventory";
import { inPeriod } from "@/lib/utils/dates";
import { formatCurrency } from "@/lib/utils/format";
import { ProductDialog } from "./product-dialog";
import { MovementDialog } from "./movement-dialog";
import { ProductsTab } from "./products-tab";
import { MovementsTab } from "./movements-tab";

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold text-navy tabular ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export function InventoryPage() {
  const db = useDb();
  const can = usePermission();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  if (!can("inventory.view")) return <AccessDenied message="Il magazzino è consultabile da titolare e capocantiere." />;

  const tab = params.get("tab") === "movimenti" ? "movimenti" : "prodotti";
  const setTab = (v: string) => {
    const next = new URLSearchParams(params.toString());
    next.delete("scorta");
    if (v === "prodotti") next.delete("tab");
    else next.set("tab", v);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const low = lowStockProducts(db, index).length;
  const recent = db.movements.filter((m) => inPeriod(m.occurredAt, "30g")).length;
  const manage = can("inventory.manage");

  return (
    <>
      <PageHeader
        title="Magazzino"
        description={manage ? "Giacenze calcolate dai movimenti: ogni carico, scarico o rettifica resta tracciato." : "Consultazione giacenze. Puoi registrare il materiale utilizzato nei tuoi cantieri."}
        actions={
          <div className="flex flex-wrap gap-2">
            {can("inventory.consume") && (
              <ConsumptionDialog trigger={<Button variant="outline"><PackageMinus /> Registra consumo</Button>} />
            )}
            {manage && (
              <>
                <MovementDialog trigger={<Button variant="outline"><ArrowLeftRight /> Registra movimento</Button>} />
                <MovementDialog defaultType="acquisto" trigger={<Button variant="outline" className="hidden xl:inline-flex"><PackagePlus /> Carico merce</Button>} />
                <ProductDialog trigger={<Button><Plus /> Nuovo prodotto</Button>} />
              </>
            )}
          </div>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label="Prodotti attivi" value={db.products.filter((p) => p.active).length} />
        <Stat label="Sotto scorta minima" value={low} tone={low ? "text-danger" : undefined} />
        <Stat label="Movimenti ultimi 30 giorni" value={recent} />
        {can("costs.view") ? <Stat label="Valore giacenze (a costo)" value={formatCurrency(inventoryValue(db, index), { compact: true })} /> : <Stat label="Magazzini" value={db.warehouses.length} />}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="prodotti" className="px-3">Prodotti e giacenze</TabsTrigger>
          <TabsTrigger value="movimenti" className="px-3">Movimenti</TabsTrigger>
        </TabsList>
        <TabsContent value="prodotti" className="min-w-0">
          <ProductsTab initialLowOnly={params.get("scorta") === "bassa"} />
        </TabsContent>
        <TabsContent value="movimenti" className="min-w-0">
          <MovementsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
