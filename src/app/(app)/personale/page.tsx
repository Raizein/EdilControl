import type { Metadata } from "next";
import { Suspense } from "react";
import { EmployeesList } from "@/components/personale/employees-list";

export const metadata: Metadata = { title: "Personale" };

export default function EmployeesPage() {
  return (
    <Suspense>
      <EmployeesList />
    </Suspense>
  );
}
