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
