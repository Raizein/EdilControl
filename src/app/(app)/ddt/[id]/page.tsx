import type { Metadata } from "next";
import { DdtDetail } from "@/components/ddt/ddt-detail";

export const metadata: Metadata = { title: "Documento di trasporto" };

export default async function DdtDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DdtDetail id={id} />;
}
