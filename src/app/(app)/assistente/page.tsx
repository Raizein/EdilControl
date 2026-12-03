import type { Metadata } from "next";
import { AssistantView } from "@/components/assistente/assistant-view";

export const metadata: Metadata = { title: "Assistente aziendale" };

export default function AssistantPage() {
  return <AssistantView />;
}
