"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/store/hooks";

function HomeLoading() {
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-label="Caricamento della home in corso">
      <Skeleton className="h-8 w-60" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <Skeleton className="h-32" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    </div>
  );
}

// Ogni ruolo vede una sola home: le altre due (e i grafici del titolare) non vengono scaricate.
const AdminDashboard = dynamic(() => import("./admin-dashboard").then((m) => m.AdminDashboard), { loading: HomeLoading });
const ForemanHome = dynamic(() => import("./foreman-home").then((m) => m.ForemanHome), { loading: HomeLoading });
const WorkerHome = dynamic(() => import("./worker-home").then((m) => m.WorkerHome), { loading: HomeLoading });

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
