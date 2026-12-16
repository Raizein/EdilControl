"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { RegisterIncomingDialog } from "./attachment";
import { ReturnDialog } from "./return-dialog";
import { formatDdtNumber, incomingOfDelivery, returnedByLine } from "@/features/ddt/format";
import { useDb } from "@/store/hooks";
import { Button } from "@/components/ui/button";

/** Nel dettaglio dell'ordine: DDT del fornitore del ricevimento, oppure «DDT non registrato» con la registrazione. */
export function DeliveryDdt({ deliveryId }: { deliveryId: string }) {
  const db = useDb();
  const ddt = incomingOfDelivery(db, deliveryId);
  if (!ddt) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusBadge label="DDT non registrato" tone="warning" />
        <RegisterIncomingDialog deliveryId={deliveryId} />
      </div>
    );
  }
  const returned = [...returnedByLine(db, ddt.id).values()].reduce((a, b) => a + b, 0);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={`/ddt/${ddt.id}`}><FileText /> DDT n. {formatDdtNumber(ddt)}</Link>
      </Button>
      {returned > 0 && <StatusBadge label="Reso in parte" tone="info" />}
      <ReturnDialog original={ddt} trigger={<Button variant="outline" size="sm">Restituisci al fornitore</Button>} />
    </div>
  );
}
