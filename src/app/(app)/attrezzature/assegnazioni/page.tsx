import type { Metadata } from "next";
import { Suspense } from "react";
import { AssignmentRegistry } from "@/components/attrezzature/assignment-registry";

export const metadata: Metadata = { title: "Registro assegnazioni" };

export default function AssignmentRegistryPage() {
  return (
    <Suspense>
      <AssignmentRegistry />
    </Suspense>
  );
}
