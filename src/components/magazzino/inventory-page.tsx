"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeftRight, PackageMinus, PackagePlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { KpiStrip, KpiStripItem } from "@/components/shared/kpi-strip";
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

/** Aggiorna la query string senza navigazione: Next intercetta `replaceState` e aggiorna `useSearchParams`. */
function replaceQuery(edit: (next: URLSearchParams) => void) {
  const next = new URLSearchParams(window.location.search);
  edit(next);
  const qs = next.toString();
  const { pathname } = window.location;
  window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
}

/** Voce del menu ⋯ che apre un dialog (il menu resta montato finché il dialog è aperto). */
const keepMenu = (e: Event) => e.preventDefault();

export function InventoryPage() {
  const db = useDb();
  const can = usePermission();
  const params = useSearchParams();
  const index = useMemo(() => buildStockIndex(db.movements), [db.movements]);

  if (!can("inventory.view")) return <AccessDenied message="Il magazzino è consultabile da titolare e capocantiere." />;

  const tab = params.get("tab") === "movimenti" ? "movimenti" : "prodotti";
  const setTab = (v: string) =>
    replaceQuery((next) => {
      next.delete("scorta");
      if (v === "prodotti") next.delete("tab");
      else next.set("tab", v);
    });
  // Il filtro "Sotto scorta" vive nell'URL (?scorta=bassa): così il riquadro in alto e i link
  // della dashboard lo attivano anche quando la pagina è già aperta.
  const lowOnly = params.get("scorta") === "bassa";
  const setLowOnly = (v: boolean) =>
    replaceQuery((next) => {
      if (v) next.set("scorta", "bassa");
      else next.delete("scorta");
    });

  const low = lowStockProducts(db, index).length;
  const recent = db.movements.filter((m) => inPeriod(m.occurredAt, "30g")).length;
  const manage = can("inventory.manage");
  const unload = can("inventory.unload");

  return (
    <>
      <PageHeader
        title="Magazzino"
        description={manage ? "Giacenze calcolate dai movimenti: ogni carico, scarico o rettifica resta tracciato." : "Consultazione giacenze. Puoi registrare il materiale utilizzato nei tuoi cantieri."}
        actions={
          manage ? (
            <>
              <ProductDialog trigger={<Button><Plus /> Nuovo prodotto</Button>} />
              <MoreActions showLabel label="Altre azioni di magazzino">
                {unload && <ConsumptionDialog trigger={<DropdownMenuItem onSelect={keepMenu}><PackageMinus /> Registra consumo</DropdownMenuItem>} />}
                <MovementDialog trigger={<DropdownMenuItem onSelect={keepMenu}><ArrowLeftRight /> Registra movimento</DropdownMenuItem>} />
                <MovementDialog defaultType="acquisto" trigger={<DropdownMenuItem onSelect={keepMenu}><PackagePlus /> Carico merce</DropdownMenuItem>} />
              </MoreActions>
            </>
          ) : unload ? (
            // Capocantiere: registrare il materiale utilizzato è il suo comando principale.
            <ConsumptionDialog trigger={<Button><PackageMinus /> Registra consumo</Button>} />
          ) : undefined
        }
      />
      <KpiStrip cols={4} label="Riepilogo magazzino">
        <KpiStripItem label="Prodotti attivi" value={db.products.filter((p) => p.active).length} />
        <KpiStripItem
          label="Sotto scorta minima"
          value={low}
          tone={low ? "danger" : undefined}
          hint={low ? "Da riordinare" : undefined}
          href={low ? "/magazzino?scorta=bassa" : undefined}
          emphasis={low > 0}
        />
        <KpiStripItem label="Movimenti ultimi 30 giorni" value={recent} />
        {can("costs.view") ? (
          <KpiStripItem label="Valore giacenze (a costo)" value={formatCurrency(inventoryValue(db, index), { compact: true })} />
        ) : (
          <KpiStripItem label="Magazzini" value={db.warehouses.length} />
        )}
      </KpiStrip>
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="prodotti">Prodotti e giacenze</TabsTrigger>
          <TabsTrigger value="movimenti">Movimenti</TabsTrigger>
        </TabsList>
        <TabsContent value="prodotti">
          <ProductsTab lowOnly={lowOnly} onLowOnlyChange={setLowOnly} />
        </TabsContent>
        <TabsContent value="movimenti">
          <MovementsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
