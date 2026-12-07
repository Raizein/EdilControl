"use client"

import * as React from "react"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import { cn } from "@/lib/utils"

/**
 * Scelta singola a pulsanti (Radix): frecce per cambiare opzione, un solo punto di tabulazione,
 * `role="radiogroup"` e `role="radio"` con `aria-checked`.
 */
function RadioGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={cn("grid gap-2", className)} {...props} />
}

/**
 * Opzione a forma di pulsante: area di tocco ≥ 44px su smartphone, stato scelto con bordo, fondo e
 * pallino pieno (non solo colore).
 */
function RadioCard({ className, children, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-card"
      className={cn(
        "group/radio flex min-h-11 w-full items-center gap-2.5 rounded-md border border-input bg-card px-3 py-2 text-left text-sm font-medium text-foreground shadow-xs outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-navy data-[state=checked]:bg-navy-soft/60 data-[state=checked]:text-navy motion-reduce:transition-none md:min-h-9",
        className
      )}
      {...props}
    >
      <span
        aria-hidden
        className="grid size-4 shrink-0 place-items-center rounded-full border border-input bg-card group-data-[state=checked]/radio:border-navy"
      >
        <span className="size-2 rounded-full bg-navy opacity-0 group-data-[state=checked]/radio:opacity-100" />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </RadioGroupPrimitive.Item>
  )
}

export { RadioGroup, RadioCard }
