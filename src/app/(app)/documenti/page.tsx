import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentsArchive } from "@/components/documenti/documents-archive";

export const metadata: Metadata = { title: "Archivio documentale" };

export default function DocumentsPage() {
  return (
    <Suspense>
      <DocumentsArchive />
    </Suspense>
  );
}
