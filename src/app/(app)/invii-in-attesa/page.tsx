import type { Metadata } from "next";
import { OutboxView } from "@/components/outbox/outbox-view";

export const metadata: Metadata = { title: "Invii in attesa" };

export default function OutboxPage() {
  return <OutboxView />;
}
