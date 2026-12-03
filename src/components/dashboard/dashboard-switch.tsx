"use client";

import { useCurrentUser } from "@/store/hooks";
import { AdminDashboard } from "./admin-dashboard";
import { FieldDashboard } from "./field-dashboard";

/** Il titolare vede la dashboard aziendale; capocantiere e operaio quella operativa. */
export function DashboardSwitch() {
  const user = useCurrentUser();
  return user.role === "admin" ? <AdminDashboard /> : <FieldDashboard />;
}
