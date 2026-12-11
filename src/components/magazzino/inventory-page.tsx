"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeftRight, ClipboardPlus, FileUp, PackageMinus, PackagePlus, Plus, Scale, Truck, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { MoreActions } from "@/components/shared/more-actions";
import { AccessDenied } from "@/components/shared/misc";
import { ConsumptionDialog } from "@/components/quick-actions/consumption-dialog";
import { useCurrentUser, useDb, usePermission } from "@/store/hooks";
import { allowedOperationKinds } from "@/features/inventory/operation-lines";
import { selectableWarehouses } from "@/lib/domain/inventory";
import { ProductDialog } from "./product-dialog";
import { OperationDialog } from "./operation-dialog";
import { ProductsTab } from "./products-tab";
import { MovementsTab } from "./movements-tab";
import { WarehouseOverview } from "./warehouse-overview";
import { rememberWarehouseList, replaceQuery } from "./use-query-state";

/** Voce del menu ⋯ che apre un dialog (il menu resta montato finché il dialog è aperto). */
const keepMenu = (e: Event) => e.preventDefault();

type Tab = "panoramica" | "giacenze" | "movimenti";

/**
 * Scheda attiva dall'URL, compatibile con i collegamenti esistenti:
 * `?tab=movimenti`; `?tab=prodotti` (vecchio nome) e `?scorta=bassa` senza scheda aprono le giacenze.
 */
function tabFrom(params: URLSearchParams): Tab {
  const t = params.get("tab");
  if (t === "movimenti") return "movimenti";
  if (t === "giacenze" || t === "prodotti") return "giacenze";
  if (t === "panoramica") return "panoramica";
  return params.get("scorta") === "bassa" ? "giacenze" : "panoramica";
}

export function InventoryPage() {
  const db = useDb();
  const can = usePermission();
  const user = useCurrentUser();
  const params = useSearchParams();

  // Ricorda scheda e filtri: la scheda articolo li ripropone con «Magazzino».
  const query = params.toString();
  useEffect(() => {
    rememberWarehouseList();
  }, [query]);

  if (!can("inventory.view")) return <AccessDenied message="Il magazzino è consultabile da titolare e capocantiere. I materiali usati si indicano in «Registra lavoro»." />;

  const tab = tabFrom(params);
  const setTab = (v: string) =>
    replaceQuery((next) => {
      if (v === "panoramica") next.delete("tab");
      else next.set("tab", v);
    });

  const manage = can("inventory.manage");
  const unload = can("inventory.unload");
  const request = can("requests.create");
  // Il trasferimento è tra magazzini fissi: si propone solo se ce n'è più d'uno aperto.
  const warehouses = selectableWarehouses(db).length;
  const operationKinds = allowedOperationKinds(user);

  return (
    <>
      <PageHeader
        title="Magazzino"
        description={
          manage
            ? "Articoli, giacenze per magazzino e movimenti. La giacenza è calcolata dai movimenti: ogni carico, scarico o rettifica resta tracciato."
            : "Giacenze aziendali e movimenti dei tuoi cantieri. Registra il materiale usato o chiedi quello che manca."
        }
        actions={
          manage ? (
            <>
              <OperationDialog trigger={<Button><ArrowLeftRight /> Registra operazione</Button>} />
              <Button asChild variant="outline"><Link href="/magazzino/furgoni"><Warehouse /> Furgoni e squadre</Link></Button>
              <MoreActions showLabel label="Altre azioni di magazzino">
                <OperationDialog defaultKind="acquisto" title="Carico merce" trigger={<DropdownMenuItem onSelect={keepMenu}><PackagePlus /> Carico merce</DropdownMenuItem>} />
                {warehouses > 1 && (
                  <OperationDialog defaultKind="trasferimento" title="Trasferimento tra magazzini" trigger={<DropdownMenuItem onSelect={keepMenu}><ArrowLeftRight /> Trasferimento tra magazzini</DropdownMenuItem>} />
                )}
                <OperationDialog defaultKind="affidamento" title="Affidamento" trigger={<DropdownMenuItem onSelect={keepMenu}><Truck /> Affida a furgone o squadra</DropdownMenuItem>} />
                <OperationDialog defaultKind="rettifica" title="Rettifica inventario" trigger={<DropdownMenuItem onSelect={keepMenu}><Scale /> Rettifica inventario</DropdownMenuItem>} />
                {unload && <ConsumptionDialog trigger={<DropdownMenuItem onSelect={keepMenu}><PackageMinus /> Registra consumo</DropdownMenuItem>} />}
                <DropdownMenuSeparator />
                <ProductDialog trigger={<DropdownMenuItem onSelect={keepMenu}><Plus /> Nuovo articolo</DropdownMenuItem>} />
                {can("warehouses.manage") && (
                  <DropdownMenuItem asChild>
                    <Link href="/magazzino/inventario-iniziale"><FileUp /> Inventario iniziale da file</Link>
                  </DropdownMenuItem>
                )}
              </MoreActions>
            </>
          ) : unload || request ? (
            // Capocantiere: registrare il materiale usato e chiedere quello che manca sono i suoi comandi.
            <>
              {unload && <ConsumptionDialog trigger={<Button><PackageMinus /> Registra consumo</Button>} />}
              {operationKinds.length > 0 && <OperationDialog trigger={<Button variant="outline"><ArrowLeftRight /> Operazione</Button>} />}
              <Button asChild variant="outline"><Link href="/magazzino/furgoni"><Warehouse /> Furgoni e squadre</Link></Button>
              {request && (
                <Button asChild variant="outline">
                  <Link href="/richieste/nuova"><ClipboardPlus /> Richiedi materiale</Link>
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="panoramica">Panoramica</TabsTrigger>
          <TabsTrigger value="giacenze">Giacenze</TabsTrigger>
          <TabsTrigger value="movimenti">Movimenti</TabsTrigger>
        </TabsList>
        <TabsContent value="panoramica">
          <WarehouseOverview />
        </TabsContent>
        <TabsContent value="giacenze">
          <ProductsTab />
        </TabsContent>
        <TabsContent value="movimenti">
          <MovementsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
