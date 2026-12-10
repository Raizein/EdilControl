import { cn } from "@/lib/utils";

/**
 * Barra delle azioni di un modulo. Su smartphone resta fissa sopra la bottom nav (safe area
 * compresa), così "Invia" è sempre raggiungibile col pollice; da `from` in su torna nel flusso.
 * Il modulo deve lasciare spazio in fondo (`pb-28` fino a `from`).
 */
export function StickyActionBar({ children, from = "lg", className }: { children: React.ReactNode; from?: "md" | "lg"; className?: string }) {
  return (
    <div
      className={cn(
        "bottom-mobile-nav px-safe fixed inset-x-0 z-20 border-t bg-card/95 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/85",
        from === "lg" ? "lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none" : "md:static md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none",
        className,
      )}
    >
      <div className={cn("flex gap-2 px-3", from === "lg" ? "lg:px-0" : "md:px-0")}>{children}</div>
    </div>
  );
}
