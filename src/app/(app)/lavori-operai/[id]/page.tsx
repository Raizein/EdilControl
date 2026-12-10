import type { Metadata } from "next";
import { WorkEntryDetail } from "@/components/lavori-operai/work-entry-detail";

export const metadata: Metadata = { title: "Lavoro registrato" };

export default async function WorkEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WorkEntryDetail id={id} />;
}
