import type { Metadata } from "next";
import { ProfileView } from "@/components/profilo/profile-view";

export const metadata: Metadata = { title: "Profilo" };

export default function ProfilePage() {
  return <ProfileView />;
}
