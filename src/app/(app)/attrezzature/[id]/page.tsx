import type { Metadata } from "next";
import { EquipmentDetail } from "@/components/attrezzature/equipment-detail";

export const metadata: Metadata = { title: "Scheda mezzo o attrezzatura" };

export default async function EquipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EquipmentDetail id={id} />;
}
