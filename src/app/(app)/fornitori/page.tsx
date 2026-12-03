import type { Metadata } from "next";
import { SuppliersList } from "@/components/fornitori/suppliers-list";

export const metadata: Metadata = { title: "Fornitori" };

export default function SuppliersPage() {
  return <SuppliersList />;
}
