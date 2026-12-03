import type { Metadata } from "next";
import { Suspense } from "react";
import { SitesList } from "@/components/cantieri/sites-list";

export const metadata: Metadata = { title: "Cantieri" };

export default function SitesPage() {
  return (
    <Suspense>
      <SitesList />
    </Suspense>
  );
}
