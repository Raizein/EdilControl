import type { z } from "zod";
import { DomainError } from "./core";
import { firstZodError } from "@/lib/validation/schemas";

/** Valida l'input di un servizio con lo stesso schema usato dal form. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const res = schema.safeParse(input);
  if (!res.success) throw new DomainError(firstZodError(res.error));
  return res.data;
}
