import { DetailPageSkeleton } from "@/components/shared/page-skeleton";

/** Stato di caricamento istantaneo della scheda (la rotta è dinamica: il link la precarica fino a qui). */
export default function Loading() {
  return <DetailPageSkeleton />;
}
