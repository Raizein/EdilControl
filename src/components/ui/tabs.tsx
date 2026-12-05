"use client"

import * as React from "react"
import { cn } from "cn"
import { Tabs as TabsPrimitive } from "radix-ui"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

/**
 * Schede di EDILCONTROL: una sola variante "a linea" (testo + sottolineatura ambra sulla scheda attiva),
 * bordo inferiore continuo a tutta larghezza. Altezza 44px su mobile, 40px da tablet.
 * Se le schede non entrano (smartphone) la riga scorre in orizzontale, con una sfumatura sul bordo
 * destro, e la scheda attiva viene sempre portata in vista.
 */
function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = React.useState(false)

  React.useEffect(() => {
    const list = ref.current
    if (!list) return
    const reveal = () => {
      const active = list.querySelector<HTMLElement>('[data-state="active"]')
      setOverflow(list.scrollWidth > list.clientWidth + 1 && list.scrollLeft + list.clientWidth < list.scrollWidth - 1)
      if (!active || list.scrollWidth <= list.clientWidth) return
      const left = active.offsetLeft - list.offsetLeft
      const right = left + active.offsetWidth
      if (left < list.scrollLeft) list.scrollLeft = left - 16
      else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 16
    }
    reveal()
    const onScroll = () => setOverflow(list.scrollLeft + list.clientWidth < list.scrollWidth - 1)
    const mo = new MutationObserver(reveal)
    mo.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-state"] })
    const ro = new ResizeObserver(reveal)
    ro.observe(list)
    list.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      mo.disconnect()
      ro.disconnect()
      list.removeEventListener("scroll", onScroll)
    }
  }, [])

  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      data-overflow={overflow || undefined}
      className={cn(
        "scrollbar-none relative flex w-full max-w-full items-stretch gap-1 overflow-x-auto border-b text-muted-foreground data-[overflow]:[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]",
        className
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-t-md border-b-2 border-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:border-border hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/70 focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 data-active:border-amber data-active:font-semibold data-active:text-navy data-active:hover:border-amber md:h-10 motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
