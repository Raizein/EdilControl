import type { Metadata } from "next";
import { NotificationsView } from "@/components/notifiche/notifications-view";

export const metadata: Metadata = { title: "Notifiche" };

export default function NotificationsPage() {
  return <NotificationsView />;
}
