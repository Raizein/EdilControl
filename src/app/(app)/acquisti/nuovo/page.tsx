import type { Metadata } from "next";
import { Suspense } from "react";
import { NewOrderView } from "@/components/acquisti/order-form";

export const metadata: Metadata = { title: "Nuovo ordine" };

export default function NewOrderPage() {
  // Suspense: il modulo legge `?prodotto=` (useSearchParams) quando arriva dal Magazzino.
  return (
    <Suspense>
      <NewOrderView />
    </Suspense>
  );
}
