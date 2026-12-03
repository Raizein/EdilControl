import type { Metadata } from "next";
import { DeadlinesView } from "@/components/scadenze/deadlines-view";

export const metadata: Metadata = { title: "Scadenze" };

export default function DeadlinesPage() {
  return <DeadlinesView />;
}
