import type { Metadata } from "next";
import { EditOrderView } from "@/components/acquisti/order-form";

export const metadata: Metadata = { title: "Modifica ordine" };

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditOrderView id={id} />;
}
