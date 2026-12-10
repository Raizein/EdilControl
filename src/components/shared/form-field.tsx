import { cloneElement, isValidElement, useId } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const LABELABLE = new Set<unknown>(["input", "textarea", "select", Input, Textarea]);
import { cn } from "@/lib/utils";

/**
 * Id del messaggio (errore o suggerimento) di un campo con `htmlFor`: serve ai controlli che non sono figli
 * diretti (Select, Combobox dentro un Controller) per collegarlo con `aria-describedby`.
 */
export const fieldMessageId = (controlId: string) => `${controlId}-msg`;

/**
 * Campo di form con etichetta, suggerimento ed errore comprensibile.
 * Per Select e Combobox passa `htmlFor` e lo stesso `id` al trigger: l'etichetta ne diventa il nome accessibile.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: React.ReactNode;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const auto = useId();
  const messageId = htmlFor ? fieldMessageId(htmlFor) : `${auto}-msg`;
  // Collega etichetta e messaggio al controllo quando è un elemento diretto (input, textarea…):
  // il lettore di schermo legge l'errore insieme al campo.
  const direct = isValidElement<Record<string, unknown>>(children) && LABELABLE.has(children.type) ? children : null;
  const controlId = htmlFor ?? (direct ? ((direct.props.id as string | undefined) ?? `${auto}-ctl`) : undefined);
  // Le descrizioni e lo stato non valido già impostati dal chiamante (es. avviso di giacenza) si sommano, non si perdono.
  const ownDescribedBy = direct?.props["aria-describedby"] as string | undefined;
  const describedBy = [error || hint ? messageId : null, ownDescribedBy].filter(Boolean).join(" ") || undefined;
  const content = direct
    ? cloneElement(direct, {
        id: controlId,
        "aria-describedby": describedBy,
        "aria-required": required || undefined,
        "aria-invalid": error ? true : (direct.props["aria-invalid"] as boolean | undefined) || undefined,
      })
    : children;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={controlId} className="text-[0.8125rem] font-medium text-foreground">
        {label}
        {required && <span className="text-danger" aria-hidden> *</span>}
      </Label>
      {content}
      {error ? (
        <p id={messageId} className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** Intestazione di gruppo all'interno dei form lunghi. */
export function FormSection({ title, description, children, className }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("rounded-lg border bg-card p-4", className)}>
      <legend className="sr-only">{title}</legend>
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-navy">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="grid grid-cols-1 gap-4">{children}</div>
    </fieldset>
  );
}
