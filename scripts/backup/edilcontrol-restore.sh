#!/usr/bin/env bash
# =============================================================================
# EDILCONTROL — ripristino di un backup su un database VUOTO
# =============================================================================
# Uso:
#   RESTORE_DATABASE_URL='postgresql://…' \
#   edilcontrol-restore.sh --set /percorso/recent/edilcontrol-20261213T020000Z --identity /percorso/chiave-age.txt [--no-auth]
#
#   --set        prefisso del set da ripristinare (senza estensione): c'è il file <prefisso>.sha256 accanto a
#                <prefisso>.dump.age, <prefisso>.meta e (se incluso) <prefisso>.auth.dump.age
#   --identity   file con la chiave PRIVATA age (quella custodita dal titolare, mai tenuta sul server dei backup)
#   --no-auth    non ripristina i dati degli utenti di Authentication: usalo solo se la destinazione ha GIÀ gli stessi utenti
#                (stessi id), per esempio dopo aver svuotato per errore lo schema public di un progetto che funziona;
#                altrimenti i profili non trovano il loro utente e il ripristino si ferma senza scrivere nulla
#
# Regole di sicurezza (non aggirabili con un'opzione):
#   - il database di destinazione deve essere VUOTO (nessuna tabella nello schema public): non sovrascrive mai dati;
#   - la destinazione non può essere il database di produzione indicato da BACKUP_DATABASE_URL;
#   - prima di toccare il database controlla l'impronta sha256 dei file;
#   - dopo il ripristino confronta con il file .meta righe di ogni tabella, impronta del registro dei movimenti,
#     numero di trigger, funzioni e policy: se qualcosa non coincide esce con errore e lo dice.
# La destinazione è letta SOLO da RESTORE_DATABASE_URL (variabile d'ambiente): nessuna password sulla riga di comando.
# =============================================================================
set -Eeuo pipefail
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
. "${SELF_DIR}/backup-common.sh"
load_env

SET=""; IDENTITY=""; WITH_AUTH=1
while [ $# -gt 0 ]; do
  case "$1" in
    --set) SET="${2:-}"; shift 2 ;;
    --identity) IDENTITY="${2:-}"; shift 2 ;;
    --no-auth) WITH_AUTH=0; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    *) echo "Opzione sconosciuta: $1 (usa --help)" >&2; exit 1 ;;
  esac
done
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL non impostata: indica il database VUOTO su cui ripristinare}"
[ -n "$SET" ] && [ -n "$IDENTITY" ] || { echo "Servono --set e --identity (usa --help)." >&2; exit 1; }
[ -r "$IDENTITY" ] || { echo "Non riesco a leggere la chiave: $IDENTITY" >&2; exit 1; }
need "$(pgbin pg_restore)" "$(pgbin psql)" age sha256sum >/dev/null

DIR="$(cd "$(dirname "$SET")" && pwd)"; NAME="$(basename "$SET")"
for f in "$NAME.sha256" "$NAME.meta" "$NAME.dump.age"; do
  [ -f "$DIR/$f" ] || { echo "File mancante: $DIR/$f (set incompleto: si usa solo un set con il suo .sha256)." >&2; exit 1; }
done
if [ -n "${BACKUP_DATABASE_URL:-}" ] && [ "$RESTORE_DATABASE_URL" = "$BACKUP_DATABASE_URL" ]; then
  echo "RIFIUTATO: la destinazione coincide con il database di produzione." >&2; exit 1
fi

echo "1/5 Controllo dei file (sha256)…"
(cd "$DIR" && sha256sum -c "$NAME.sha256") || { echo "RIFIUTATO: i file sono danneggiati o incompleti. Usa un altro set (recent/, daily/, weekly/ o la copia fuori dal server)." >&2; exit 1; }

PSQL=("$(pgbin psql)" -X -q -A -t -v ON_ERROR_STOP=1 "$RESTORE_DATABASE_URL")
echo "2/5 Controllo della destinazione…"
tables="$("${PSQL[@]}" -c "select count(*) from information_schema.tables where table_schema = 'public'")"
if [ "$tables" != "0" ]; then
  echo "RIFIUTATO: la destinazione NON è vuota (${tables} tabelle nello schema public). Il ripristino non sovrascrive mai dati: usa un database nuovo." >&2; exit 1
fi
missing="$("${PSQL[@]}" -c "select string_agg(r, ', ') from unnest(array['anon','authenticated','service_role']) r where not exists (select 1 from pg_roles where rolname = r)")"
[ -z "$missing" ] || { echo "RIFIUTATO: nella destinazione mancano i ruoli: ${missing}. Un progetto Supabase nuovo li ha già; su un PostgreSQL semplice vanno creati prima (vedi docs/backup-server-interno.md)." >&2; exit 1; }

WORK="$(mktemp -d)"
umask 077
cleanup() { [ -n "${WORK:-}" ] && [ -d "$WORK" ] && rm -rf -- "$WORK"; }
trap cleanup EXIT

echo "3/5 Decifratura…"
age -d -i "$IDENTITY" -o "$WORK/main.dump" "$DIR/$NAME.dump.age" || { echo "Decifratura non riuscita: la chiave non corrisponde a questo backup." >&2; exit 1; }
HAS_AUTH=0
if [ "$WITH_AUTH" = "1" ] && [ -f "$DIR/$NAME.auth.dump.age" ]; then
  age -d -i "$IDENTITY" -o "$WORK/auth.dump" "$DIR/$NAME.auth.dump.age" || { echo "Decifratura dei dati utenti non riuscita." >&2; exit 1; }
  HAS_AUTH=1
fi

echo "4/5 Ripristino (una sola transazione: o tutto o niente)…"
if [ "$HAS_AUTH" = "1" ]; then
  "$(pgbin pg_restore)" --data-only --single-transaction --exit-on-error --no-owner -d "$RESTORE_DATABASE_URL" "$WORK/auth.dump"
fi
# Lo schema `public` esiste già in ogni database nuovo (anche Supabase): si salta solo la sua creazione.
"$(pgbin pg_restore)" -l "$WORK/main.dump" > "$WORK/list.txt"
if [ "$("${PSQL[@]}" -c "select count(*) from pg_namespace where nspname = 'public'")" = "1" ]; then
  grep -v -E '[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' "$WORK/list.txt" > "$WORK/list-filtered.txt" || true
  mv "$WORK/list-filtered.txt" "$WORK/list.txt"
fi
# Un progetto Supabase nuovo dà `anon` e `authenticated` i permessi PREDEFINITI su tabelle, sequenze e funzioni create da
# chi ripristina; il dump scrive solo i GRANT/REVOKE espliciti e non li toglie. Senza questo passo le funzioni
# ripristinate sarebbero eseguibili da `anon` anche se nell'originale non lo sono. Sono gli stessi revoke della
# migrazione 0004 (security_hardening) e vengono dati PRIMA di creare gli oggetti.
"${PSQL[@]}" -c "alter default privileges in schema public revoke all on tables from anon, authenticated; alter default privileges in schema public revoke all on sequences from anon, authenticated; alter default privileges in schema public revoke all on functions from anon, authenticated" >/dev/null
if ! "$(pgbin pg_restore)" --single-transaction --exit-on-error --no-owner -L "$WORK/list.txt" -d "$RESTORE_DATABASE_URL" "$WORK/main.dump"; then
  echo "RIPRISTINO NON RIUSCITO: nulla è stato scritto (una sola transazione)." >&2
  echo "Se l'errore parla di auth.users o profiles_user_id_fkey: i profili puntano agli utenti di Authentication. Ripristina SENZA --no-auth" >&2
  echo "(il backup include gli utenti), oppure usa --no-auth solo su un progetto che ha già gli stessi utenti con gli stessi id." >&2
  exit 1
fi

echo "5/5 Confronto con il backup (.meta)…"
bad=0
while IFS='|' read -r kind a b; do
  case "$kind" in
    TABLE)
      now="$("${PSQL[@]}" -c "select count(*) from public.\"${a}\"")"
      [ "$now" = "$b" ] || { echo "  ✗ tabella ${a}: nel backup ${b} righe, ripristinate ${now}"; bad=1; } ;;
    LEDGER)
      now="$("${PSQL[@]}" -c "select count(*) || '|' || coalesce(md5(string_agg(id::text || ':' || product_id::text || ':' || quantity::text, ',' order by id)), '') from public.stock_movements")"
      [ "$now" = "${a}|${b}" ] || { echo "  ✗ registro dei movimenti: backup ${a}|${b}, ripristinato ${now}"; bad=1; } ;;
    STRUCT)
      now="$("${PSQL[@]}" -c "select 'triggers=' || (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal) || ';functions=' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) || ';policies=' || (select count(*) from pg_policies where schemaname = 'public')")"
      [ "$now" = "$a" ] || { echo "  ✗ struttura: backup ${a}, ripristinata ${now}"; bad=1; } ;;
    AUTHUSERS)
      if [ "$HAS_AUTH" = "1" ]; then
        now="$("${PSQL[@]}" -c "select count(*) from auth.users")"
        [ "$now" = "$a" ] || { echo "  ✗ utenti di Authentication: backup ${a}, ripristinati ${now}"; bad=1; }
      fi ;;
  esac
done < "$DIR/$NAME.meta"
if [ "$bad" -ne 0 ]; then
  echo "RIPRISTINO NON VERIFICATO: i dati ripristinati non coincidono con il backup. Non usare questo database." >&2
  exit 1
fi
echo "Ripristino completato e verificato: righe di ogni tabella, registro dei movimenti, trigger, funzioni e policy coincidono con il backup ${NAME}."
