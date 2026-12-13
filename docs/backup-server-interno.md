# Backup su un server interno (guida per chi gestisce il server)

Cosa fa: ogni poche ore un `pg_dump` del database Supabase, **cifrato** con una chiave pubblica, salvato sul server e **copiato fuori dal server**. Se qualcosa non va, arriva un'**email**. Il ripristino è provato (vedi «Ripristino»).

Script in `scripts/backup/`: `edilcontrol-backup.sh`, `edilcontrol-offsite-sync.sh`, `edilcontrol-backup-check.sh`, `edilcontrol-restore.sh`, `edilcontrol-alert.sh` (+ `backup-common.sh`), modelli `backup.env.example` e `crontab.example`.

> **La password del database sta solo in `/etc/edilcontrol/backup.env` sul server (permessi 600).** Mai nel repository, in email, in chat. Gli script rifiutano di partire se il file ha permessi diversi da 600/400.

## 1. Cosa serve sul server

| Cosa | Note |
|---|---|
| Linux con `bash`, `flock`, `rsync`, `sha256sum` | normali su Debian/Ubuntu |
| `postgresql-client` **di versione uguale o più nuova di quella del database** | `pg_dump` si rifiuta (e lo script con lui) se è più vecchio. Versione del progetto: Supabase → Settings → Infrastructure. Pacchetti più nuovi: repository PGDG, poi `PG_BIN=/usr/lib/postgresql/NN/bin` in `backup.env` |
| `age` (≥ 1.0) | cifratura a chiave pubblica |
| `mail` (mailutils/bsd-mailx) o `sendmail` configurati per la posta in uscita, **oppure** un comando proprio in `BACKUP_ALERT_CMD` | senza nessuno dei due lo script di avviso esce con errore 2 (non tace) |
| Un utente di servizio, per esempio `edilbackup`, **senza** accesso interattivo | possiede la cartella dei backup e `backup.env` |
| Rete verso Supabase | vedi «Connessione» |

## 2. Installazione

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin edilbackup
sudo install -d -m 750 -o edilbackup -g edilbackup /etc/edilcontrol /var/backups/edilcontrol
sudo install -m 600 -o edilbackup -g edilbackup scripts/backup/backup.env.example /etc/edilcontrol/backup.env
sudo -u edilbackup nano /etc/edilcontrol/backup.env      # compila i valori (nessuno è nel repository)
sudo install -d -m 755 /opt/edilcontrol && sudo cp -r scripts/backup /opt/edilcontrol/scripts/ && sudo chmod 755 /opt/edilcontrol/scripts/backup/*.sh
```

Prova a mano, come l'utente di servizio, **prima** di mettere il cron:

```bash
sudo -u edilbackup /opt/edilcontrol/scripts/backup/edilcontrol-backup.sh
sudo -u edilbackup /opt/edilcontrol/scripts/backup/edilcontrol-offsite-sync.sh
sudo -u edilbackup /opt/edilcontrol/scripts/backup/edilcontrol-backup-check.sh
ls -l /var/backups/edilcontrol/recent
```

Poi `sudo -u edilbackup crontab -e` con il contenuto di `scripts/backup/crontab.example`.

### Connessione al database

Supabase → Connect. Se il server ha **solo IPv4**, la connessione diretta (host `db.…supabase.co`, solo IPv6) non funziona: usa il **Session pooler** (porta **5432**, utente `postgres.<id progetto>`), **non** il Transaction pooler (porta 6543: non va bene per `pg_dump`). Se la password ha caratteri speciali (`@ : / ? # %`) va codificata nell'indirizzo (`%40`, …).

### Chiavi di cifratura (age)

1. **Non sul server di backup**: genera la coppia sul computer del titolare (o di una persona di fiducia): `age-keygen -o chiave-privata.txt`. Stampa la chiave **pubblica** (`age1…`).
2. Sul server va **solo la chiave pubblica** (`BACKUP_AGE_RECIPIENT`). Con più destinatari (titolare + una persona di fiducia): un file con una chiave pubblica per riga (`BACKUP_AGE_RECIPIENTS_FILE`).
3. La chiave **privata** si custodisce in **almeno due copie fuori dal server** (per esempio una chiavetta in cassaforte e un gestore di password), mai nel repository. **Se la chiave si perde, tutti i backup sono illeggibili**: nessuno può aiutare.

## 3. Quanto spesso: configurabile, e cosa si perde

**Quello che si può perdere, al massimo, è il tempo tra due backup** (RPO). Il calendario di `crontab.example` fa un backup **ogni 3 ore in orario di lavoro** (07, 10, 13, 16, 19, lunedì–sabato) più uno **ogni notte alle 02:30**: in una giornata di lavoro si perdono al massimo 3 ore di movimenti; la notte e la domenica fino a ~12 ore (di norma nessuno lavora).

Si cambia modificando solo il cron:

| Se vuoi… | Riga di cron |
|---|---|
| ogni ora in orario di lavoro | `0 7-19 * * 1-6 …edilcontrol-backup.sh` |
| ogni 2 ore | `0 7-19/2 * * 1-6 …` |
| anche la domenica | togli `1-6` e metti `*` |
| solo la notte (**sconsigliato**: fino a 24 ore perse) | `30 2 * * * …` |

Un backup di questa dimensione richiede da pochi secondi a pochi minuti e non blocca l'app (legge da uno snapshot in sola lettura). Due esecuzioni non si sovrappongono (blocco `flock`).

## 4. Ritenzione: quante copie e per quanto

Ogni esecuzione crea un «set» (dump cifrato, `.meta` con i conteggi, `.sha256`) e lo tiene su **tre livelli** (hard link: nessuno spazio in più per lo stesso file):

| Livello | Cosa contiene | Quanto dura | Variabile (default dello script → valore del modello) |
|---|---|---|---|
| `recent/` | **tutti** i backup | ore | `BACKUP_KEEP_RECENT_HOURS` (48 → 72) |
| `daily/` | l'ultimo backup di ogni giorno (UTC) | giorni | `BACKUP_KEEP_DAILY` (14) |
| `weekly/` | l'ultimo della domenica (`BACKUP_WEEKLY_DAY=7`) | settimane | `BACKUP_KEEP_WEEKLY` (8) |

**Come cambia la ritenzione se cambi la frequenza:** il numero di copie in `recent/` è `ore di ritenzione ÷ ore tra un backup e l'altro`. Con un backup ogni 3 ore in giornata e 72 ore di ritenzione sono circa 24–30 copie; con un backup **ogni ora** diventano ~70–90 (più spazio, stessa finestra). Se vuoi meno copie, abbassa `BACKUP_KEEP_RECENT_HOURS`; se vuoi tornare più indietro nel tempo, alza `BACKUP_KEEP_DAILY`/`BACKUP_KEEP_WEEKLY` (costano una copia al giorno/settimana, non una per esecuzione). Regola pratica per lo spazio: tieni libero almeno `(copie in recent + daily + weekly) × dimensione di un dump` (`BACKUP_MIN_FREE_MB` avvisa quando manca).

Un set incompleto (senza il file `.sha256`, scritto per ultimo) non viene mai contato come backup.

## 5. Seconda copia FUORI dal server

**Con solo la cartella locale, se il server muore (disco, incendio, ransomware) perdi i dati e i backup insieme.** La seconda copia va su **un altro disco, un altro server o una cartella di rete (NAS)**. I file sono già cifrati: la destinazione non ha bisogno di fidarsi.

`edilcontrol-offsite-sync.sh` fa questo (`rsync`, prima i dati, `.sha256` per ultimo, poi controllo `sha256sum -c` sulla destinazione, avviso se fallisce). Si imposta in `backup.env`:

```bash
# cartella di rete o disco già montato
BACKUP_OFFSITE_TARGET='/mnt/nas-edilcontrol/backup/'
# oppure un altro server via SSH, con una chiave dedicata (permessi 600, solo per questo uso)
BACKUP_OFFSITE_TARGET='backup@altro-server.example:/srv/edilcontrol-backup/'
BACKUP_OFFSITE_SSH_KEY=/etc/edilcontrol/chiave-ssh-copia
```

Equivale a:

```bash
rsync -a --partial -e "ssh -i /etc/edilcontrol/chiave-ssh-copia" /var/backups/edilcontrol/ backup@altro-server.example:/srv/edilcontrol-backup/
```

(lo script è la forma da usare: gestisce l'ordine e i controlli). Per default la destinazione **non cancella** le copie scadute: pulisci a mano o imposta `BACKUP_OFFSITE_DELETE=1`. Il controllo di mattina avvisa se la copia esterna è più vecchia di `BACKUP_OFFSITE_MAX_AGE_HOURS` (26).

Anche questa va fuori dal server: se l'altro disco è nello stesso armadio, un incendio porta via tutto. Idealmente almeno una copia in un altro luogo.

## 6. Avvisi: cosa copre e cosa NO

| Evento | Chi avvisa |
|---|---|
| Backup fallito (password, rete, disco, `pg_dump`) | `edilcontrol-backup.sh` stesso: email subito |
| Copia fuori dal server fallita | `edilcontrol-offsite-sync.sh`: email subito |
| **Cron fermo / backup che non parte più** | `edilcontrol-backup-check.sh` (cron separato): email se l'ultimo successo ha più di 26 ore, se il set è rovinato, se manca spazio, se la copia esterna è vecchia |
| **Server spento o rete assente** | **NESSUNO.** Il controllo gira sullo **stesso** server: se è spento non parte e non arriva nessuna email. |

Il controllo delle 26 ore **copre solo il cron fermo**, non il server spento. Per il server spento serve un controllo **da fuori** (un servizio che si aspetta un «ping» periodico dal server e avvisa se smette di arrivare, oppure un controllo da un altro computer): **da valutare dopo**, non è ancora attivo. Fino ad allora il titolare/chi gestisce il server controlla a mano, ogni mattina, che arrivi la mail del controllo o che `last-success` sia di oggi:

```bash
date -u -d @"$(head -1 /var/backups/edilcontrol/last-success)"
```

Prova gli avvisi dopo l'installazione: `sudo -u edilbackup /opt/edilcontrol/scripts/backup/edilcontrol-alert.sh "Prova avviso" "Se leggi questo, la posta funziona"`.

## 7. Ripristino (procedura)

Il ripristino **non sovrascrive mai** dati: rifiuta un database non vuoto e rifiuta il database di produzione. Si fa su un database nuovo.

1. Procurati il set da ripristinare (`recent/`, `daily/`, `weekly/` o dalla copia esterna): il prefisso è il nome senza estensione, per esempio `…/daily/edilcontrol-20261213T073000Z`.
2. Procurati la **chiave privata** age (dal titolare).
3. Prepara un database **vuoto**: un progetto Supabase nuovo (ha già i ruoli `anon`, `authenticated`, `service_role`) oppure un PostgreSQL con quei ruoli e lo schema `auth` (vedi lo script di prova).
4. Esegui:

```bash
RESTORE_DATABASE_URL='postgresql://…database-vuoto…' \
  /opt/edilcontrol/scripts/backup/edilcontrol-restore.sh \
  --set /var/backups/edilcontrol/daily/edilcontrol-20261213T073000Z \
  --identity /percorso/chiave-privata.txt
```

5. Lo script controlla l'impronta `sha256`, decifra, ripristina **in una sola transazione** (o tutto o niente), poi confronta con il `.meta`: righe di ogni tabella, impronta del registro dei movimenti, numero di trigger, funzioni e policy. Se qualcosa non coincide esce con errore.
6. Gli utenti (`auth.users`) sono nel backup per default e vengono ripristinati con i profili. `--no-auth` serve solo se la destinazione ha già gli stessi utenti con gli stessi id.
7. Dopo: punta l'app al nuovo database (variabili su Vercel) e controlla il registro.

**Non è nel backup**: i file in Supabase Storage (foto dei rapportini, se usate) e le impostazioni di Authentication (provider, URL, modelli e-mail), da riconfigurare a mano.

**Provato qui** (`npm run db:verify:backup`): ripristino su un PostgreSQL **16** temporaneo e vuoto, con confronto di conteggi, impronta del registro, permessi, trigger e registro ancora immutabile; file alterato rifiutato, chiave sbagliata rifiutata, destinazione non vuota o di produzione rifiutata, ritenzione, copia esterna, avvisi. **NON provato qui** (e va fatto, vedi `docs/primo-giorno.md`): ripristino **dentro un progetto Supabase vero** (ruoli e schemi gestiti da Supabase, `auth.users` reale, versione di PostgreSQL del servizio), un server con il suo cron e la sua posta in uscita, la rete IPv4/IPv6.

**Prova trimestrale**: ogni tre mesi ripeti il ripristino su un progetto di prova e guarda che i conteggi coincidano. Un backup mai ripristinato non è un backup.
