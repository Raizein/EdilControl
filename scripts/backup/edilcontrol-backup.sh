#!/usr/bin/env bash
# =============================================================================
# EDILCONTROL — backup del database (da eseguire dal cron del server interno)
# =============================================================================
# Cosa fa, in ordine:
#   1. legge /etc/edilcontrol/backup.env (permessi 600) e impedisce due backup contemporanei;
#   2. apre UNA sessione di sola lettura sul database e ne esporta lo "snapshot": dump e conteggi
#      (file .meta) fotografano lo stesso istante, anche se nel frattempo si lavora;
#   3. pg_dump (formato custom) dello schema `public` (tabelle, funzioni, permessi, trigger, DATI) e, se
#      BACKUP_INCLUDE_AUTH=1, dei dati degli utenti di Authentication (servono a ricollegare i profili);
#   4. controlla che il dump si legga (pg_restore -l), lo CIFRA con age (solo chiave pubblica sul server);
#   5. scrive tutto in modo atomico: cartella temporanea → rename; il file .sha256 per ultimo segna «completo»;
#   6. copie per livelli (hard link, nessuno spazio in più): recent/ (ogni esecuzione), daily/ (l'ultima di ogni
#      giorno UTC), weekly/ (l'ultima della settimana: BACKUP_WEEKLY_DAY, default domenica);
#   7. toglie i set scaduti; scrive last-success.
# A OGNI errore: avviso (edilcontrol-alert.sh), riga nel log e uscita ≠ 0. Mai una password nei log.
#
# Variabili (tutte in backup.env, vedi backup.env.example):
#   obbligatorie: BACKUP_DATABASE_URL, BACKUP_DIR, BACKUP_AGE_RECIPIENT (o BACKUP_AGE_RECIPIENTS_FILE)
#   facoltative:  BACKUP_INCLUDE_AUTH (1), BACKUP_AUTH_TABLES ("auth.users auth.identities"),
#                 BACKUP_KEEP_RECENT_HOURS (48), BACKUP_KEEP_DAILY (14), BACKUP_KEEP_WEEKLY (8),
#                 BACKUP_WEEKLY_DAY (7 = domenica, come `date +%u`), PG_BIN, BACKUP_ALERT_EMAIL / BACKUP_ALERT_CMD
# =============================================================================
set -Eeuo pipefail
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
. "${SELF_DIR}/backup-common.sh"
load_env

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL non impostata (vedi backup.env.example)}"
: "${BACKUP_DIR:?BACKUP_DIR non impostata}"
INCLUDE_AUTH="${BACKUP_INCLUDE_AUTH:-1}"
AUTH_TABLES="${BACKUP_AUTH_TABLES:-auth.users auth.identities}"
KEEP_RECENT_HOURS="${BACKUP_KEEP_RECENT_HOURS:-48}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-8}"
WEEKLY_DAY="${BACKUP_WEEKLY_DAY:-7}"
for v in KEEP_RECENT_HOURS KEEP_DAILY KEEP_WEEKLY; do
  [[ "${!v}" =~ ^[0-9]+$ ]] && [ "${!v}" -ge 1 ] || { echo "$v deve essere un numero intero ≥ 1." >&2; exit 1; }
done

mkdir -p "${BACKUP_DIR}/recent" "${BACKUP_DIR}/daily" "${BACKUP_DIR}/weekly"
chmod 700 "${BACKUP_DIR}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
PREFIX="edilcontrol-${TS}"
TMP="${BACKUP_DIR}/.tmp-${TS}-$$"
PSQL_PID=""

on_exit() {
  local code=$?
  [ -n "$PSQL_PID" ] && kill "$PSQL_PID" 2>/dev/null || true
  [ -n "${TMP:-}" ] && [ -d "$TMP" ] && rm -rf -- "${BACKUP_DIR}/.tmp-${TS}-$$"
  if [ "$code" -ne 0 ]; then
    log "ERRORE: backup ${PREFIX} NON riuscito (codice ${code})."
    alert "BACKUP NON RIUSCITO" "Il backup ${PREFIX} non è riuscito (codice ${code}). Ultimo backup riuscito: $(tail -1 "${BACKUP_DIR}/last-success" 2>/dev/null || echo nessuno). Dettagli in ${BACKUP_DIR}/backup.log."
  fi
}
trap on_exit EXIT

exec 9>"${BACKUP_DIR}/.lock"
flock -n 9 || { log "Un altro backup è ancora in corso: questo non parte."; exit 1; }

need "$(pgbin pg_dump)" "$(pgbin pg_restore)" "$(pgbin psql)" age sha256sum flock >/dev/null
umask 077
mkdir -p "$TMP"

if [ -n "${BACKUP_AGE_RECIPIENTS_FILE:-}" ]; then AGE_ARGS=(-R "$BACKUP_AGE_RECIPIENTS_FILE")
elif [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then AGE_ARGS=(-r "$BACKUP_AGE_RECIPIENT")
else echo "Manca BACKUP_AGE_RECIPIENT (chiave PUBBLICA age1…) o BACKUP_AGE_RECIPIENTS_FILE." >&2; exit 1; fi

PSQL=("$(pgbin psql)" -X -q -A -t -v ON_ERROR_STOP=1 "$BACKUP_DATABASE_URL")

# --- versioni: pg_dump non può essere più vecchio del server --------------------------------------------------
SERVER_NUM="$("${PSQL[@]}" -c 'show server_version_num')"
SERVER_MAJOR=$(( SERVER_NUM / 10000 ))
DUMP_MAJOR="$("$(pgbin pg_dump)" --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
if [ "$DUMP_MAJOR" -lt "$SERVER_MAJOR" ]; then
  echo "pg_dump è la versione ${DUMP_MAJOR} ma il database è la ${SERVER_MAJOR}: installa postgresql-client-${SERVER_MAJOR} (o imposta PG_BIN)." >&2
  exit 1
fi

# --- sessione di sola lettura con snapshot esportato ------------------------------------------------------------
coproc DB { "${PSQL[@]}" 2>"$TMP/psql.err"; }
PSQL_PID=$DB_PID
send() { printf '%s\n' "$1" >&"${DB[1]}"; }
send "begin isolation level repeatable read read only;"
send "select 'SNAP:' || pg_export_snapshot();"
SNAP=""
while IFS= read -r -t 30 line <&"${DB[0]}"; do
  case "$line" in SNAP:*) SNAP="${line#SNAP:}"; break ;; esac
done
[ -n "$SNAP" ] || { echo "Non riesco a ottenere lo snapshot dal database: $(cat "$TMP/psql.err" 2>/dev/null)" >&2; exit 1; }

# Conteggi e impronta del registro, nello stesso istante del dump.
send "select 'TABLE|' || table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name;"
send "select 'LEDGER|' || count(*) || '|' || coalesce(md5(string_agg(id::text || ':' || product_id::text || ':' || quantity::text, ',' order by id)), '') from public.stock_movements;"
send "select 'STRUCT|triggers=' || (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal) || ';functions=' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) || ';policies=' || (select count(*) from pg_policies where schemaname = 'public');"
send "select 'AUTHUSERS|' || (select count(*) from auth.users);"
send "select 'END|ok';"
{
  echo "version=1"
  echo "created_utc=${TS}"
  echo "server_version=${SERVER_NUM}"
  echo "pg_dump_major=${DUMP_MAJOR}"
  echo "include_auth=${INCLUDE_AUTH}"
} > "$TMP/${PREFIX}.meta"
got_end=""
while IFS= read -r -t 120 line <&"${DB[0]}"; do
  case "$line" in
    END\|*) got_end=1; break ;;
    TABLE\|*|LEDGER\|*|STRUCT\|*|AUTHUSERS\|*) echo "$line" >> "$TMP/${PREFIX}.meta" ;;
  esac
done
[ -n "$got_end" ] || { echo "Conteggi del database incompleti: $(cat "$TMP/psql.err" 2>/dev/null)" >&2; exit 1; }
grep -q '^LEDGER|' "$TMP/${PREFIX}.meta" || { echo "Manca l'impronta del registro dei movimenti." >&2; exit 1; }

# --- dump ----------------------------------------------------------------------------------------------------------------
"$(pgbin pg_dump)" --dbname="$BACKUP_DATABASE_URL" --snapshot="$SNAP" -Fc --no-owner -n public -f "$TMP/${PREFIX}.dump"
"$(pgbin pg_restore)" -l "$TMP/${PREFIX}.dump" >/dev/null
[ -s "$TMP/${PREFIX}.dump" ] || { echo "Il dump è vuoto." >&2; exit 1; }
if [ "$INCLUDE_AUTH" = "1" ]; then
  targs=(); for t in $AUTH_TABLES; do targs+=(-t "$t"); done
  "$(pgbin pg_dump)" --dbname="$BACKUP_DATABASE_URL" --snapshot="$SNAP" -Fc --no-owner -a "${targs[@]}" -f "$TMP/${PREFIX}.auth.dump"
  "$(pgbin pg_restore)" -l "$TMP/${PREFIX}.auth.dump" >/dev/null
fi
send "rollback;"; send '\q'
wait "$PSQL_PID" 2>/dev/null || true
PSQL_PID=""

# --- cifratura (il file in chiaro non resta sul disco) -----------------------------------------------------------------
age "${AGE_ARGS[@]}" -o "$TMP/${PREFIX}.dump.age" "$TMP/${PREFIX}.dump"
rm -f -- "${BACKUP_DIR}/.tmp-${TS}-$$/${PREFIX}.dump"
if [ "$INCLUDE_AUTH" = "1" ]; then
  age "${AGE_ARGS[@]}" -o "$TMP/${PREFIX}.auth.dump.age" "$TMP/${PREFIX}.auth.dump"
  rm -f -- "${BACKUP_DIR}/.tmp-${TS}-$$/${PREFIX}.auth.dump"
fi
SUM_FILES=("${PREFIX}.dump.age" "${PREFIX}.meta")
[ "$INCLUDE_AUTH" = "1" ] && SUM_FILES+=("${PREFIX}.auth.dump.age")
(cd "$TMP" && sha256sum "${SUM_FILES[@]}" > "${PREFIX}.sha256.tmp")

# --- pubblicazione atomica: dati e meta, poi il .sha256 (segna «completo») ----------------------------------------------
for f in "$TMP/${PREFIX}".dump.age "$TMP/${PREFIX}".auth.dump.age "$TMP/${PREFIX}".meta; do
  [ -e "$f" ] && mv -f -- "$f" "${BACKUP_DIR}/recent/"
done
mv -f -- "$TMP/${PREFIX}.sha256.tmp" "${BACKUP_DIR}/recent/${PREFIX}.sha256"
SET="${BACKUP_DIR}/recent/${PREFIX}"
(cd "${BACKUP_DIR}/recent" && sha256sum -c "${PREFIX}.sha256" >/dev/null) || { echo "Il controllo del file appena scritto non torna." >&2; exit 1; }

# --- livelli: daily = l'ultima di ogni giorno UTC; weekly = l'ultima della settimana --------------------------------
DAY="${TS:0:8}"
for old in $(sets_in "${BACKUP_DIR}/daily"); do
  b="$(basename "$old")"
  if [ "${b:12:8}" = "$DAY" ]; then remove_set "$old"; fi
done
link_set "$SET" "${BACKUP_DIR}/daily"
if [ "$(date -u +%u)" = "$WEEKLY_DAY" ]; then
  week_of() { date -u -d "${1:0:4}-${1:4:2}-${1:6:2}" +%G-%V; }
  cur="$(week_of "$DAY")"
  for old in $(sets_in "${BACKUP_DIR}/weekly"); do
    b="$(basename "$old")"
    if [ "$(week_of "${b:12:8}")" = "$cur" ]; then remove_set "$old"; fi
  done
  link_set "$SET" "${BACKUP_DIR}/weekly"
fi

# --- scadenze ------------------------------------------------------------------------------------------------------------------------
prune_newest() { # cartella, quanti tenerne
  local d="$1" keep="$2" n i=0 old
  local all=()
  mapfile -t all < <(sets_in "$d")
  n=${#all[@]}
  for old in "${all[@]}"; do
    i=$((i + 1))
    if [ $((n - i)) -ge "$keep" ]; then remove_set "$old"; fi
  done
  return 0
}
limit="$(date -u -d "-${KEEP_RECENT_HOURS} hours" +%Y%m%dT%H%M%SZ)"
for old in $(sets_in "${BACKUP_DIR}/recent"); do
  b="$(basename "$old")"; t="${b#edilcontrol-}"
  if [[ "$t" < "$limit" ]] && [ "$old" != "$SET" ]; then remove_set "$old"; fi
done
prune_newest "${BACKUP_DIR}/daily" "$KEEP_DAILY"
prune_newest "${BACKUP_DIR}/weekly" "$KEEP_WEEKLY"

# --- esito -----------------------------------------------------------------------------------------------------------------------------
printf '%s\n%s\n' "$(date -u +%s)" "$PREFIX" > "${BACKUP_DIR}/last-success.tmp"
mv -f "${BACKUP_DIR}/last-success.tmp" "${BACKUP_DIR}/last-success"
size="$(du -ch "${BACKUP_DIR}/recent/${PREFIX}".* | tail -1 | cut -f1)"
log "OK: backup ${PREFIX} (${size}); recent=$(sets_in "${BACKUP_DIR}/recent" | wc -l) daily=$(sets_in "${BACKUP_DIR}/daily" | wc -l) weekly=$(sets_in "${BACKUP_DIR}/weekly" | wc -l)"
