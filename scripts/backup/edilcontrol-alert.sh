#!/usr/bin/env bash
# EDILCONTROL — invio di un avviso (email o comando proprio). Uso: edilcontrol-alert.sh "OGGETTO" "TESTO"
#
# Variabili d'ambiente (dal file /etc/edilcontrol/backup.env, mai nel repository):
#   BACKUP_ALERT_EMAIL   indirizzo a cui scrivere (usa `mail` o, se manca, `sendmail`/msmtp)
#   BACKUP_ALERT_CMD     comando alternativo (eseguito con bash -c; riceve ALERT_SUBJECT e ALERT_BODY come variabili)
#   BACKUP_DIR           cartella dei backup (qui si scrive anche backup.log)
# Senza né email né comando l'avviso va solo nel log e nel syslog, e lo script esce con 2: quel caso è un
# errore di configurazione da correggere, perché nessuno verrebbe avvisato.
set -u
subject="${1:-Avviso EDILCONTROL}"
body="${2:-}"
host="$(hostname 2>/dev/null || echo server)"
full_subject="[EDILCONTROL ${host}] ${subject}"
stamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if [ -n "${BACKUP_DIR:-}" ] && [ -d "${BACKUP_DIR}" ]; then
  printf '%s ALERT %s | %s\n' "$stamp" "$subject" "$body" >> "${BACKUP_DIR}/backup.log" 2>/dev/null || true
fi
command -v logger >/dev/null 2>&1 && logger -t edilcontrol-backup -p user.err -- "${subject}: ${body}" 2>/dev/null || true
printf '%s\n%s\n' "$full_subject" "$body" >&2

if [ -n "${BACKUP_ALERT_CMD:-}" ]; then
  ALERT_SUBJECT="$full_subject" ALERT_BODY="$body" bash -c "$BACKUP_ALERT_CMD"
  exit $?
fi
if [ -n "${BACKUP_ALERT_EMAIL:-}" ]; then
  if command -v mail >/dev/null 2>&1; then
    printf '%s\n' "$body" | mail -s "$full_subject" "$BACKUP_ALERT_EMAIL"
    exit $?
  elif command -v sendmail >/dev/null 2>&1; then
    printf 'To: %s\nSubject: %s\nContent-Type: text/plain; charset=UTF-8\n\n%s\n' "$BACKUP_ALERT_EMAIL" "$full_subject" "$body" | sendmail -t
    exit $?
  fi
  echo "edilcontrol-alert: BACKUP_ALERT_EMAIL impostato ma né 'mail' né 'sendmail' sono installati: nessuna email inviata." >&2
  exit 2
fi
echo "edilcontrol-alert: nessun avviso configurato (BACKUP_ALERT_EMAIL o BACKUP_ALERT_CMD): nessuno è stato avvisato." >&2
exit 2
