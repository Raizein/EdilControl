import type { Metadata } from "next";
import { UsersView } from "@/components/impostazioni/users-view";

export const metadata: Metadata = { title: "Gestione utenti" };

export default function UsersPage() {
  return <UsersView />;
}
