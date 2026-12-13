#!/usr/bin/env bash
# =============================================================================
# EDILCONTROL — controllo dei backup (cron separato, ogni mattina e dopo gli orari di backup)
# =============================================================================
# Avvisa (email) se:
#   - non esiste nessun backup riuscito, o l'ultimo è più vecchio di BACKUP_MAX_AGE_HOURS (default 26);
#   - l'ultimo set non passa il controllo sha256 (file danneggiato);
#   - lo spazio libero nella cartella dei backup è sotto BACKUP_MIN_FREE_MB (default 2048);
#   - se BACKUP_OFFSITE_TARGET è impostato: la copia fuori dal server è più vecchia di BACKUP_OFFSITE_MAX_AGE_HOURS
#     (default 26).
#
# LIMITE: questo controllo gira sullo STESSO server dei backup. Copre il cron fermo, un errore silenzioso, un disco
# pieno o un file rovinato. NON copre il server spento: se la macchina è ferma non parte nemmeno questo script e
# non arriva nessuna email. Per il server spento serve un controllo da fuori (vedi docs/backup-server-interno.md).
# =============================================================================
set -Eeuo pipefail
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
. "${SELF_DIR}/backup-common.sh"
load_env
: "${BACKUP_DIR:?BACKUP_DIR non impostata}"

MAX_AGE_H="${BACKUP_MAX_AGE_HOURS:-26}"
MIN_FREE_MB="${BACKUP_MIN_FREE_MB:-2048}"
OFFSITE_MAX_AGE_H="${BACKUP_OFFSITE_MAX_AGE_HOURS:-26}"
problems=()

age_hours_of() { # file con l'ora (epoch) nella prima riga → ore trascorse, oppure vuoto
  local f="$1" t
  [ -s "$f" ] || return 0
  t="$(head -1 "$f")"
  [[ "$t" =~ ^[0-9]+$ ]] || return 0
  echo $(( ($(date -u +%s) - t) / 3600 ))
}

h="$(age_hours_of "${BACKUP_DIR}/last-success")"
if [ -z "$h" ]; then
  problems+=("Nessun backup riuscito registrato in ${BACKUP_DIR}.")
elif [ "$h" -gt "$MAX_AGE_H" ]; then
  problems+=("L'ultimo backup riuscito risale a ${h} ore fa (limite ${MAX_AGE_H}).")
fi

latest="$(sets_in "${BACKUP_DIR}/recent" | tail -1)"
if [ -z "$latest" ]; then
  problems+=("Nella cartella recent/ non c'è nessun set di backup completo.")
else
  if ! (cd "$(dirname "$latest")" && sha256sum -c "$(basename "$latest").sha256" >/dev/null 2>&1); then
    problems+=("Il controllo sha256 dell'ultimo backup ($(basename "$latest")) NON torna: il file è danneggiato.")
  fi
fi

free_mb="$(df -Pm "${BACKUP_DIR}" | awk 'NR==2 {print $4}')"
if [ -n "$free_mb" ] && [ "$free_mb" -lt "$MIN_FREE_MB" ]; then
  problems+=("Spazio libero nella cartella dei backup: ${free_mb} MB (minimo ${MIN_FREE_MB}).")
fi

if [ -n "${BACKUP_OFFSITE_TARGET:-}" ]; then
  oh="$(age_hours_of "${BACKUP_DIR}/last-offsite-success")"
  if [ -z "$oh" ]; then problems+=("La copia fuori dal server non è mai riuscita (manca last-offsite-success).")
  elif [ "$oh" -gt "$OFFSITE_MAX_AGE_H" ]; then problems+=("L'ultima copia fuori dal server risale a ${oh} ore fa (limite ${OFFSITE_MAX_AGE_H}).")
  fi
fi

if [ "${#problems[@]}" -gt 0 ]; then
  msg="$(printf '%s\n' "${problems[@]}")"
  log "CONTROLLO BACKUP: PROBLEMI — ${problems[*]}"
  alert "CONTROLLO BACKUP: PROBLEMA" "$msg"
  exit 1
fi
log "Controllo backup: ok (ultimo backup riuscito ${h} ore fa, spazio libero ${free_mb} MB)."
