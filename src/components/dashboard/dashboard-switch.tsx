"use client";

import { useCurrentUser } from "@/store/hooks";
import { AdminDashboard } from "./admin-dashboard";
import { ForemanHome } from "./foreman-home";
import { WorkerHome } from "./worker-home";

/**
 * Tre esperienze distinte sullo stesso prodotto:
 * titolare → panoramica aziendale; capocantiere → il cantiere di oggi; operaio → il proprio lavoro.
 */
export function DashboardSwitch() {
  const user = useCurrentUser();
  if (user.role === "admin") return <AdminDashboard />;
  if (user.role === "capocantiere") return <ForemanHome />;
  return <WorkerHome />;
}
