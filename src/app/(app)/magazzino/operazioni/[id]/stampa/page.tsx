import type { Metadata } from "next";
import { OperationPrintSheet } from "@/components/magazzino/temporanei/operation-print";

export const metadata: Metadata = { title: "Foglio di affidamento" };

export default async function OperationPrintRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OperationPrintSheet id={id} />;
}
