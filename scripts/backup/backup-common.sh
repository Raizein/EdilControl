# EDILCONTROL — funzioni comuni dei backup (da includere con `source`, non si esegue da solo).
# Nessun segreto qui: URL e password del database, chiavi e indirizzi stanno solo in /etc/edilcontrol/backup.env.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "${BACKUP_DIR:-/dev/null}/backup.log" 2>/dev/null || printf '%s\n' "$*"; }

# Carica il file delle variabili. Rifiuta un file leggibile da altri utenti: contiene la password del database.
load_env() {
  local f="${BACKUP_ENV_FILE:-/etc/edilcontrol/backup.env}"
  if [ -f "$f" ]; then
    local mode
    mode="$(stat -c %a "$f" 2>/dev/null || stat -f %Lp "$f")"
    case "$mode" in
      400|600) ;;
      *) echo "Il file $f ha permessi $mode: deve essere 600 (solo il proprietario). Correggi con: chmod 600 $f" >&2; exit 1 ;;
    esac
    set -a
    # shellcheck disable=SC1090
    . "$f"
    set +a
  fi
}

alert() { "${SCRIPT_DIR}/edilcontrol-alert.sh" "$1" "$2" || true; }

need() {
  local c
  for c in "$@"; do command -v "$c" >/dev/null 2>&1 || { echo "Manca il programma '$c': installalo (vedi docs/backup-server-interno.md)." >&2; return 1; }; done
}

# PG_BIN (facoltativo): cartella dei programmi PostgreSQL da usare (es. /usr/lib/postgresql/16/bin).
pgbin() { if [ -n "${PG_BIN:-}" ]; then echo "${PG_BIN}/$1"; else echo "$1"; fi; }

# Elenco dei set di backup (prefissi) di una cartella, dal più vecchio al più recente: un set è completo quando
# esiste il suo file .sha256 (scritto per ultimo).
sets_in() { local d="$1"; [ -d "$d" ] && find "$d" -maxdepth 1 -name 'edilcontrol-*.sha256' -print 2>/dev/null | sed 's/\.sha256$//' | sort || true; }

remove_set() { local p="$1"; rm -f -- "$p".sha256 "$p".meta "$p".dump.age "$p".auth.dump.age; }

# Copia (hard link: stesso disco, nessuno spazio in più) un set in un'altra cartella. L'.sha256 per ultimo.
link_set() {
  local p="$1" dest="$2" f
  mkdir -p "$dest"
  for f in "$p".dump.age "$p".auth.dump.age "$p".meta "$p".sha256; do
    [ -e "$f" ] && ln -f -- "$f" "$dest/$(basename "$f")"
  done
  return 0
}
