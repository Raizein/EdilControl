import type { Metadata } from "next";
import { NewOrderView } from "@/components/acquisti/order-form";

export const metadata: Metadata = { title: "Nuovo ordine" };

export default function NewOrderPage() {
  return <NewOrderView />;
}
