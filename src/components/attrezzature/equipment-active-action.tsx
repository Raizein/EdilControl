"use client";

import { Power } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MoreActions } from "@/components/shared/more-actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { setEquipmentActive } from "@/features/misc/service";
import { useActions } from "@/store/hooks";
import { appStore } from "@/store/app-store";
import { useOnline } from "@/hooks/use-online";
import { useOperationKey } from "@/hooks/use-operation-key";
import type { Equipment } from "@/types/domain";

/**
 * Disattiva (dismette) o riattiva un mezzo: solo titolare, solo online (`set_equipment_active`, 0024).
 * Un mezzo assegnato, con attrezzature a bordo o con un magazzino-furgone aperto non si disattiva.
 */
export function EquipmentActiveAction({ equipment }: { equipment: Equipment }) {
  const { runAsync, pending } = useActions();
  const online = useOnline();
  const offline = appStore.isRemote && !online;
  const [opKey, renewKey] = useOperationKey();
  const active = equipment.active;

  const toggle = async () => {
    const res = await runAsync(setEquipmentActive, { id: equipment.id, active: !active, operationKey: opKey }, {
      success: active ? `${equipment.code} disattivato` : `${equipment.code} riattivato`,
      duplicate: "Già salvato: nulla è stato registrato due volte.",
    });
    if (res.ok) renewKey();
    return res.ok;
  };

  return (
    <MoreActions label="Altre azioni sul mezzo">
      <ConfirmDialog
        trigger={
          <DropdownMenuItem onSelect={(e) => e.preventDefault()} disabled={offline || pending}>
            <Power /> {active ? "Disattiva (dismetti)" : "Riattiva"}
            {offline && <span className="ml-auto text-xs text-muted-foreground">Serve la connessione</span>}
          </DropdownMenuItem>
        }
        title={active ? `Disattivare ${equipment.code}?` : `Riattivare ${equipment.code}?`}
        description={
          active
            ? "Il mezzo resta nello storico ma non compare più negli elenchi e non si può assegnare. Se è assegnato o ha un magazzino-furgone aperto, prima riassegna o restituisci. Per un fermo temporaneo usa lo stato «Fuori servizio»."
            : "Il mezzo torna negli elenchi e si può di nuovo assegnare."
        }
        confirmLabel={active ? "Disattiva" : "Riattiva"}
        onConfirm={toggle}
      />
    </MoreActions>
  );
}
