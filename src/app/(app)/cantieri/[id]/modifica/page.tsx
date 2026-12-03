import type { Metadata } from "next";
import { EditSiteView } from "@/components/cantieri/site-form-views";

export const metadata: Metadata = { title: "Modifica cantiere" };

export default async function EditSitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditSiteView id={id} />;
}
