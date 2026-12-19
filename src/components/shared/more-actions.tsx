"use client";

import { useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * Menu "Altre azioni" (⋯) per le azioni secondarie di una pagina o di una riga.
 * I figli sono `DropdownMenuItem`. Per aprire un dialog da una voce, passa la voce come `trigger`
 * del dialog con `onSelect={(e) => e.preventDefault()}` (il menu resta montato e il dialog si apre);
 * quando il dialog si chiude e il fuoco torna alla voce, il menu si chiude da solo e il fuoco va al pulsante ⋯.
 * Le azioni distruttive vanno in fondo, dopo un `DropdownMenuSeparator`, con `variant="destructive"`.
 */
export function MoreActions({
  children,
  label = "Altre azioni",
  className,
  align = "end",
  showLabel,
}: {
  children: React.ReactNode;
  label?: string;
  className?: string;
  align?: "start" | "end";
  /** Mostra anche il testo "Altro" accanto ai tre puntini (da tablet). */
  showLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Vero mentre un dialog aperto da una voce del menu ha il fuoco.
  const inDialog = useRef(false);
  const dialogOpen = () => Boolean(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'));

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) inDialog.current = false;
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={showLabel ? "default" : "icon"}
          aria-label={showLabel ? undefined : label}
          data-more-actions=""
          className={cn("bg-card", showLabel && "max-md:size-11 max-md:px-0", className)}
        >
          <MoreHorizontal aria-hidden />
          {showLabel && (
            <>
              <span className="max-md:sr-only">Altro</span>
              <span className="sr-only"> ({label})</span>
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-60"
        // Il dialog è figlio React del menu: i suoi eventi di fuoco risalgono fin qui, quindi si guardano solo quelli del menu (DOM).
        onBlurCapture={(e) => {
          if (e.currentTarget.contains(e.target as Node)) requestAnimationFrame(() => (inDialog.current = dialogOpen()));
        }}
        onFocusCapture={(e) => {
          if (!inDialog.current || !e.currentTarget.contains(e.target as Node)) return;
          inDialog.current = false;
          setOpen(false);
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
