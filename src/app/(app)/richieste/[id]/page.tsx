import type { Metadata } from "next";
import { RequestDetail } from "@/components/richieste/request-detail";

export const metadata: Metadata = { title: "Richiesta materiali" };

export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequestDetail id={id} />;
}
