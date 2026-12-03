/**
 * Esportazione CSV compatibile con Excel in locale italiano:
 * separatore `;`, BOM UTF-8, numeri con virgola decimale.
 */
export type CsvValue = string | number | boolean | null | undefined;

function escapeCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (typeof value === "number") {
    s = Number.isFinite(value) ? String(value).replace(".", ",") : "";
  } else if (typeof value === "boolean") {
    s = value ? "Sì" : "No";
  } else {
    s = value;
  }
  // Protezione da CSV/formula injection in Excel
  if (/^[=+\-@\t\r]/.test(s) && typeof value === "string") s = `'${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers.map(escapeCell).join(";"), ...rows.map((r) => r.map(escapeCell).join(";"))];
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, headers: string[], rows: CsvValue[][]): void {
  const csv = "﻿" + toCsv(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
