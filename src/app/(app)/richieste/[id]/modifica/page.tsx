import type { Metadata } from "next";
import { Suspense } from "react";
import { NewRequestView } from "@/components/richieste/request-form";

export const metadata: Metadata = { title: "Modifica richiesta materiali" };

export default async function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <NewRequestView key={id} requestId={id} />
    </Suspense>
  );
}
