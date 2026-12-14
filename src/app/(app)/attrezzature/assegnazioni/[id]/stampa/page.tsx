import type { Metadata } from "next";
import { AssignmentPrintSheet } from "@/components/attrezzature/assignment-print";

export const metadata: Metadata = { title: "Foglio di assegnazione" };

export default async function AssignmentPrintRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AssignmentPrintSheet id={id} />;
}
