import type { Metadata } from "next";
import { NewSiteView } from "@/components/cantieri/site-form-views";

export const metadata: Metadata = { title: "Nuovo cantiere" };

export default function NewSitePage() {
  return <NewSiteView />;
}
