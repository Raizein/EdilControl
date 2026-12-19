"use client";

import { useState } from "react";
import { createSubmitGuard } from "@/lib/utils/submit-guard";

/** Blocco dei reinvii per l'istanza del modulo: vedi `createSubmitGuard`. */
export function useSubmitGuard() {
  const [guard] = useState(createSubmitGuard);
  return guard;
}
