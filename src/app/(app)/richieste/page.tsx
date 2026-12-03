import type { Metadata } from "next";
import { Suspense } from "react";
import { RequestsList } from "@/components/richieste/requests-list";

export const metadata: Metadata = { title: "Richieste materiali" };

export default function RequestsPage() {
  return (
    <Suspense>
      <RequestsList />
    </Suspense>
  );
}
