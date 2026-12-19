import { randomBytes } from "node:crypto";

/**
 * Chiave API per sistema: «ec_<prefisso 8>_<segreto 32 byte base64url>».
 * Il prefisso (minuscole e cifre) serve a riconoscerla nell'elenco; il segreto non si salva:
 * il database tiene solo sha256(chiave). Solo server.
 */
export const API_KEY_PATTERN = /^ec_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/;

export function generateApiKey(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  // 252 = 7 × 36: rifiuta i byte oltre per una distribuzione uniforme.
  let prefix = "";
  while (prefix.length < 8) {
    for (const b of randomBytes(16)) {
      if (b < 252 && prefix.length < 8) prefix += alphabet[b % 36];
    }
  }
  return `ec_${prefix}_${randomBytes(32).toString("base64url")}`;
}

/**
 * Fine del giorno `YYYY-MM-DD` a Roma, con lo scarto giusto per quella data (+01:00 d'inverno, +02:00 con l'ora
 * legale). Il cambio d'ora avviene di notte: lo scarto di mezzogiorno è quello delle 23:59.
 */
export function romeEndOfDay(day: string): string {
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", timeZoneName: "longOffset" })
    .formatToParts(new Date(`${day}T12:00:00Z`))
    .find((p) => p.type === "timeZoneName")?.value;
  const offset = zone?.replace("GMT", "") || "+00:00";
  return `${day}T23:59:59${offset}`;
}
