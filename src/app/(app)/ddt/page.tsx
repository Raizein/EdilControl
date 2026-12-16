import type { Metadata } from "next";
import { DdtList } from "@/components/ddt/ddt-list";

export const metadata: Metadata = { title: "Documenti di trasporto" };

export default function DdtPage() {
  return <DdtList />;
}
