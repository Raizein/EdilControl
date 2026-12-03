import type { Metadata } from "next";
import { SupplierDetail } from "@/components/fornitori/supplier-detail";

export const metadata: Metadata = { title: "Scheda fornitore" };

export default async function SupplierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupplierDetail id={id} />;
}
