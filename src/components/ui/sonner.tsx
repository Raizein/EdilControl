"use client"


import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {


  return (
    <Sonner
      theme="light"
      containerAriaLabel="Messaggi"
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4 text-success" aria-hidden />
        ),
        info: (
          <InfoIcon className="size-4 text-info" aria-hidden />
        ),
        warning: (
          <TriangleAlertIcon className="size-4 text-amber-ink" aria-hidden />
        ),
        error: (
          <OctagonXIcon className="size-4 text-danger" aria-hidden />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        closeButtonAriaLabel: "Chiudi il messaggio",
        classNames: {
          toast: "cn-toast shadow-md",
          title: "font-semibold text-navy",
          description: "text-muted-foreground-strong",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
