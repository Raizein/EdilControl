import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { it } from "date-fns/locale";
import { UNIT } from "@/config/labels";
import type { Unit } from "@/types/domain";

const eur = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const eurCompact = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

export function formatCurrency(value: number, opts?: { compact?: boolean }): string {
  if (!Number.isFinite(value)) return "—";
  if (opts?.compact) {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toLocaleString("it-IT", { maximumFractionDigits: 2 })} M€`;
    if (Math.abs(value) >= 10_000) return `${(value / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} k€`;
    return eurCompact.format(value);
  }
  return eur.format(value);
}

export function formatNumber(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("it-IT", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
}

export function formatPercent(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "—";
  return `${value.toLocaleString("it-IT", { maximumFractionDigits: decimals })}%`;
}

export function formatQty(value: number, unit: Unit): string {
  const u = UNIT[unit];
  return `${formatNumber(value, u.decimals)} ${u.short}`;
}

function toDate(value: string | Date): Date {
  return typeof value === "string" ? parseISO(value) : value;
}

export function formatDate(value: string | Date | null | undefined, pattern = "dd/MM/yyyy"): string {
  if (!value) return "—";
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return format(d, pattern, { locale: it });
}

export function formatDateLong(value: string | Date | null | undefined): string {
  return formatDate(value, "d MMMM yyyy");
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return formatDate(value, "dd/MM/yyyy HH:mm");
}

export function formatRelative(value: string | Date | null | undefined, now: Date = new Date()): string {
  if (!value) return "—";
  const d = toDate(value);
  if (Math.abs(now.getTime() - d.getTime()) < 60_000) return "adesso";
  return formatDistanceToNowStrict(d, { locale: it, addSuffix: true });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("it-IT", { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;
}

export function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}
