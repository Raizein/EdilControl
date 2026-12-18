import type { Metadata } from "next";
import { ErpSettings } from "@/components/impostazioni/erp-settings";

export const metadata: Metadata = { title: "Integrazione ERP" };

export default function ErpSettingsPage() {
  return <ErpSettings />;
}
