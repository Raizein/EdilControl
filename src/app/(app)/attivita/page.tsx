import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivitiesBoard } from "@/components/attivita/activities-board";

export const metadata: Metadata = { title: "Attività" };

export default function ActivitiesPage() {
  return (
    <Suspense>
      <ActivitiesBoard />
    </Suspense>
  );
}
