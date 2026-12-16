import type { Metadata } from "next";
import { DdtForm } from "@/components/ddt/ddt-form";

export const metadata: Metadata = { title: "Nuovo DDT" };

export default function NewDdtPage() {
  return <DdtForm />;
}
