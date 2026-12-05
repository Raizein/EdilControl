import { Skeleton } from "@/components/ui/skeleton";

/**
 * Scheletro di una pagina di dettaglio (indietro, titolo, meta, indicatori, sezioni), con le
 * stesse misure del contenuto reale: usato da `loading.tsx`, rende istantaneo il tocco su una riga.
 */
export function DetailPageSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Caricamento della pagina in corso" className="space-y-5 md:space-y-6">
      <div className="space-y-2.5">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-7 w-72 max-w-full md:h-8" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-28" />
        </div>
      </div>
      <Skeleton className="h-24 rounded-lg" />
      <div className="grid gap-4 xl:grid-cols-3">
        <Skeleton className="h-72 rounded-lg xl:col-span-2" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </div>
  );
}
