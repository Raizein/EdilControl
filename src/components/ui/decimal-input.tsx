"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { formatDecimalInput, parseDecimalOrNull } from "@/lib/utils/decimal";

type Props = Omit<React.ComponentProps<"input">, "type" | "value" | "defaultValue" | "onChange"> & {
  /** Valore numerico: `null` (o NaN) = campo vuoto o non valido. */
  value: number | null | undefined;
  /** Riceve il numero letto («12,5» → 12.5), `null` se vuoto, `NaN` se il testo non è un numero. */
  onValueChange: (value: number | null) => void;
};

/**
 * Campo numerico con valore controllato come numero: tiene il testo scritto (così «12,» resta mentre si digita)
 * e lo legge con la virgola italiana. Per i campi con il testo nello stato o registrati nel modulo basta
 * `type="text" inputMode="decimal"` + `parseDecimal`.
 */
export function DecimalInput({ value, onValueChange, inputMode = "decimal", ...props }: Props) {
  const [text, setText] = React.useState(() => formatDecimalInput(value));
  // Se il valore cambia da fuori (proposta, azzeramento), il testo si allinea; se è lo stesso numero, resta com'è.
  const parsed = parseDecimalOrNull(text);
  const external = value === undefined || value === null || Number.isNaN(value) ? null : value;
  const same = parsed === external || (external === null && (parsed === null || Number.isNaN(parsed)));
  const [lastExternal, setLastExternal] = React.useState(external);
  if (external !== lastExternal) {
    setLastExternal(external);
    if (!same) setText(formatDecimalInput(external));
  }
  return (
    <Input
      {...props}
      type="text"
      inputMode={inputMode}
      autoComplete="off"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseDecimalOrNull(e.target.value);
        setLastExternal(n === null || Number.isNaN(n) ? null : n);
        onValueChange(n);
      }}
    />
  );
}
