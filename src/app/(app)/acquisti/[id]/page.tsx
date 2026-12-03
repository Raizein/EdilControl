import type { Metadata } from "next";
import { OrderDetail } from "@/components/acquisti/order-detail";

export const metadata: Metadata = { title: "Ordine al fornitore" };

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderDetail id={id} />;
}
