import type { Metadata } from "next";
import { TemporaryWarehouseDetail } from "@/components/magazzino/temporanei/temporary-detail";

export const metadata: Metadata = { title: "Furgone o squadra" };

export default async function TemporaryWarehouseRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TemporaryWarehouseDetail id={id} />;
}
