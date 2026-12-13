#!/usr/bin/env bash
# =============================================================================
# EDILCONTROL — seconda copia dei backup FUORI dal server (rsync)
# =============================================================================
# Perché: se la cartella dei backup sta solo sul server e il server si rompe, si perdono dati e backup insieme.
# Questo script copia i set cifrati su un altro disco, un altro server o una cartella di rete.
#
# Variabili (backup.env):
#   BACKUP_OFFSITE_TARGET   destinazione rsync, per esempio
#                             /mnt/nas-edilcontrol/backup/            (disco o cartella di rete già montati)
#                             backup@altro-server.example:/srv/edilcontrol-backup/   (via SSH con chiave dedicata)
#   BACKUP_OFFSITE_SSH_KEY  (facoltativa) file della chiave SSH, permessi 600
#   BACKUP_OFFSITE_DELETE   1 = cancella nella copia ciò che sul server è scaduto; vuoto = la copia cresce
#                           (default: non cancella; pulisci a mano o con una regola sulla destinazione)
#
# Copia solo i set COMPLETI (quelli con il file .sha256) e i file sono già cifrati: la destinazione non ha
# bisogno di fidarsi. Alla fine controlla con sha256sum -c che la copia sia identica; in caso di errore avvisa.
# =============================================================================
set -Eeuo pipefail
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
. "${SELF_DIR}/backup-common.sh"
load_env
: "${BACKUP_DIR:?BACKUP_DIR non impostata}"
: "${BACKUP_OFFSITE_TARGET:?BACKUP_OFFSITE_TARGET non impostata (vedi backup.env.example)}"

fail() {
  log "ERRORE: copia fuori dal server NON riuscita: $1"
  alert "COPIA FUORI DAL SERVER NON RIUSCITA" "$1 Ultima copia riuscita: $(tail -1 "${BACKUP_DIR}/last-offsite-success" 2>/dev/null || echo nessuna)."
  exit 1
}
need rsync sha256sum >/dev/null || fail "Manca il programma rsync."

target="${BACKUP_OFFSITE_TARGET%/}/"
ssh_cmd="ssh -o BatchMode=yes -o ConnectTimeout=20"
[ -n "${BACKUP_OFFSITE_SSH_KEY:-}" ] && ssh_cmd="${ssh_cmd} -i ${BACKUP_OFFSITE_SSH_KEY} -o IdentitiesOnly=yes"
opts=(--archive --partial --human-readable --exclude '.tmp-*' --exclude '.lock' --exclude '*.tmp' -e "$ssh_cmd")
[ "${BACKUP_OFFSITE_DELETE:-}" = "1" ] && opts+=(--delete)

# Prima i dati e i meta, per ultimo i .sha256: sulla destinazione un set è «completo» solo quando c'è il suo .sha256.
rsync "${opts[@]}" --exclude '*.sha256' --exclude 'last-success' "${BACKUP_DIR}/" "$target" || fail "rsync (dati) ha dato errore."
rsync "${opts[@]}" --include '*/' --include '*.sha256' --exclude '*' "${BACKUP_DIR}/" "$target" || fail "rsync (controlli) ha dato errore."

# Verifica della copia: solo per destinazioni raggiungibili come cartella locale/montata. Per SSH, con la stessa
# regola ma da remoto.
latest="$(sets_in "${BACKUP_DIR}/recent" | tail -1)"
if [ -n "$latest" ]; then
  name="$(basename "$latest")"
  if [[ "$target" == *:* && "$target" != /* ]]; then
    host="${target%%:*}"; path="${target#*:}"
    # shellcheck disable=SC2086
    $ssh_cmd "$host" "cd '${path}recent' && sha256sum -c '${name}.sha256'" >/dev/null 2>&1 || fail "La copia remota di ${name} non passa il controllo sha256."
  else
    (cd "${target}recent" && sha256sum -c "${name}.sha256" >/dev/null 2>&1) || fail "La copia di ${name} non passa il controllo sha256."
  fi
fi

printf '%s\n%s\n' "$(date -u +%s)" "${latest:+$(basename "$latest")}" > "${BACKUP_DIR}/last-offsite-success.tmp"
mv -f "${BACKUP_DIR}/last-offsite-success.tmp" "${BACKUP_DIR}/last-offsite-success"
log "OK: copia fuori dal server su ${BACKUP_OFFSITE_TARGET} (ultimo set: ${latest:+$(basename "$latest")})."
