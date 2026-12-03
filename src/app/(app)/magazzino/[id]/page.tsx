import type { Metadata } from "next";
import { ProductDetail } from "@/components/magazzino/product-detail";

export const metadata: Metadata = { title: "Scheda prodotto" };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductDetail id={id} />;
}
