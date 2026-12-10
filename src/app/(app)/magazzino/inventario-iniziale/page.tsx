import type { Metadata } from "next";
import { InitialInventoryImport } from "@/components/magazzino/initial-inventory-import";

export const metadata: Metadata = { title: "Inventario iniziale" };

export default function InitialInventoryPage() {
  return <InitialInventoryImport />;
}
