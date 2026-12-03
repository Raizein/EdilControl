import { addDays, differenceInCalendarDays, format, parseISO, startOfDay, subDays } from "date-fns";
import type { ISODate } from "@/types/domain";

/** Restituisce la data locale in formato YYYY-MM-DD. */
export function toISODate(d: Date): ISODate {
  return format(d, "yyyy-MM-dd");
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

export function daysBetween(fromISO: string, to: Date | string): number {
  const to2 = typeof to === "string" ? parseISO(to) : to;
  return differenceInCalendarDays(startOfDay(to2), startOfDay(parseISO(fromISO)));
}

export function isPastDate(iso: ISODate, now: Date = new Date()): boolean {
  return differenceInCalendarDays(startOfDay(parseISO(iso)), startOfDay(now)) < 0;
}

export function daysUntil(iso: ISODate, now: Date = new Date()): number {
  return differenceInCalendarDays(startOfDay(parseISO(iso)), startOfDay(now));
}

export type PeriodKey = "7g" | "30g" | "90g" | "365g" | "tutto";

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "7g", label: "Ultimi 7 giorni" },
  { key: "30g", label: "Ultimi 30 giorni" },
  { key: "90g", label: "Ultimi 90 giorni" },
  { key: "365g", label: "Ultimi 12 mesi" },
  { key: "tutto", label: "Tutto il periodo" },
];

export function periodStart(period: PeriodKey, now: Date = new Date()): Date | null {
  switch (period) {
    case "7g":
      return startOfDay(subDays(now, 6));
    case "30g":
      return startOfDay(subDays(now, 29));
    case "90g":
      return startOfDay(subDays(now, 89));
    case "365g":
      return startOfDay(subDays(now, 364));
    default:
      return null;
  }
}

export function inPeriod(iso: string, period: PeriodKey, now: Date = new Date()): boolean {
  const start = periodStart(period, now);
  if (!start) return true;
  const d = parseISO(iso);
  return d >= start && d <= addDays(startOfDay(now), 1);
}
