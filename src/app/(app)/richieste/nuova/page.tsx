import type { Metadata } from "next";
import { Suspense } from "react";
import { NewRequestView } from "@/components/richieste/request-form";

export const metadata: Metadata = { title: "Nuova richiesta materiali" };

export default function NewRequestPage() {
  return (
    <Suspense>
      <NewRequestView />
    </Suspense>
  );
}
