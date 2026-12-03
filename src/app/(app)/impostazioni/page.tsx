import type { Metadata } from "next";
import { SettingsView } from "@/components/impostazioni/settings-view";

export const metadata: Metadata = { title: "Impostazioni" };

export default function SettingsPage() {
  return <SettingsView />;
}
