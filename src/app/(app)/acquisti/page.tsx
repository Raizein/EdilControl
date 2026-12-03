import type { Metadata } from "next";
import { Suspense } from "react";
import { OrdersList } from "@/components/acquisti/orders-list";

export const metadata: Metadata = { title: "Acquisti e ordini" };

export default function OrdersPage() {
  return (
    <Suspense>
      <OrdersList />
    </Suspense>
  );
}
