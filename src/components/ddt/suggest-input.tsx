"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface Suggestion<T> {
  key: string;
  label: string;
  detail?: string;
  value: T;
}

/**
 * Campo di testo libero con suggerimenti sotto (combobox ARIA). Il testo resta sempre modificabile: scegliere un
 * suggerimento chiama `onPick` (che può compilare anche altri campi). Frecce per scorrere, Invio per scegliere,
 * Esc per chiudere.
 */
export function SuggestInput<T>({
  id,
  value,
  onChange,
  suggestions,
  onPick,
  placeholder,
  maxLength,
  className,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suggestions: Suggestion<T>[];
  onPick: (s: Suggestion<T>) => void;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const shown = open && suggestions.length > 0;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [open]);

  const pick = (s: Suggestion<T>) => {
    onPick(s);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div ref={box} className={cn("relative", className)}>
      <Input
        id={id}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(suggestions.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter" && shown && active >= 0) {
            e.preventDefault();
            pick(suggestions[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {shown && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full right-0 left-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn("min-h-11 cursor-pointer rounded px-2.5 py-2", i === active ? "bg-accent text-accent-foreground" : "hover:bg-muted")}
              onMouseDown={(e) => {
                // Prima del blur del campo: la scelta non si perde.
                e.preventDefault();
                pick(s);
              }}
            >
              <span className="block truncate font-medium">{s.label}</span>
              {s.detail && <span className="block truncate text-xs text-muted-foreground">{s.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
