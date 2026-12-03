import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteDetail } from "@/components/cantieri/site-detail";

export const metadata: Metadata = { title: "Scheda cantiere" };

export default async function SiteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <SiteDetail id={id} />
    </Suspense>
  );
}
