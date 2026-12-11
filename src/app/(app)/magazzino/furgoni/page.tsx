import type { Metadata } from "next";
import { TemporaryWarehousesPage } from "@/components/magazzino/temporanei/temporary-list";

export const metadata: Metadata = { title: "Furgoni e squadre" };

export default function TemporaryWarehousesRoute() {
  return <TemporaryWarehousesPage />;
}
