"use client"; // I confini di errore devono essere Client Component.

import { useEffect } from "react";
import { RouteErrorState } from "@/components/shared/route-error";

/** Errore in una pagina dell'app: il menu e la testata restano visibili. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <RouteErrorState retry={retry} />;
}
