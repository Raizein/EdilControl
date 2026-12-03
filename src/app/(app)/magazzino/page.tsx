import type { Metadata } from "next";
import { Suspense } from "react";
import { InventoryPage } from "@/components/magazzino/inventory-page";

export const metadata: Metadata = { title: "Magazzino" };

export default function WarehousePage() {
  return (
    <Suspense>
      <InventoryPage />
    </Suspense>
  );
}
