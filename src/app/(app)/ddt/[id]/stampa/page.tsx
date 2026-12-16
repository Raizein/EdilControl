import type { Metadata } from "next";
import { DdtPrint } from "@/components/ddt/ddt-print";

export const metadata: Metadata = { title: "Stampa DDT" };

export default async function DdtPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DdtPrint id={id} />;
}
