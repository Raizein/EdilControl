import type { Metadata } from "next";
import { IssuesView } from "@/components/segnalazioni/issues-view";

export const metadata: Metadata = { title: "Segnalazioni" };

export default function IssuesPage() {
  return <IssuesView />;
}
