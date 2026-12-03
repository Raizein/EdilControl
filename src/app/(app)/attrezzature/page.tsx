import type { Metadata } from "next";
import { Suspense } from "react";
import { EquipmentList } from "@/components/attrezzature/equipment-list";

export const metadata: Metadata = { title: "Mezzi e attrezzature" };

export default function EquipmentPage() {
  return (
    <Suspense>
      <EquipmentList />
    </Suspense>
  );
}
