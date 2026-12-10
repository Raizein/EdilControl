# Collaudo su Supabase — progetto di prova

Questa guida prepara il progetto di prova **"edil control"** per provare l'app in modalità Supabase con i
tre ruoli: titolare, capocantiere e operaio. Stato di partenza del progetto: piano Free, migrazioni
0001–0004 già applicate, nessun dato.

In questa versione l'app **legge** i dati dal database, filtrati dalle policy RLS, e non salva nulla
nel browser. Le **scritture non sono ancora collegate**: ogni azione di modifica risponde «Disponibile a
breve» e in alto c'è la striscia «Sola lettura».

> Dati: usare solo il seed (dati fittizi). Chiavi: solo in `.env.local` sul proprio PC e nelle variabili di
> Vercel, mai nei file del repository. La chiave `service_role` non serve all'app e non va mai in
> `.env.local` con il prefisso `NEXT_PUBLIC_`.

## 0. Controlli iniziali

1. **Regione**: in Supabase → *Project Settings → General* leggere la regione del progetto. Per i dati
   aziendali reali (progetto di produzione) serve una regione UE. Per il progetto di prova basta prenderne
   nota.
2. **Migrazioni già presenti**: in *SQL Editor* eseguire:

   ```sql
   -- 0001–0004 presenti? (attese: tutte true)
   select to_regclass('public.stock_movements') is not null as schema_0001,
          exists (select 1 from pg_policies where tablename = 'stock_movements') as security_0002,
          exists (select 1 from pg_proc where proname = 'register_stock_movement') as functions_0003,
          exists (select 1 from pg_proc where proname = 'is_privileged_context') as hardening_0004;

   -- 0005–0007 ancora assenti? (attese: tutte false)
   select to_regclass('public.stock_operations') is not null as magazzino_v3_0005,
          exists (select 1 from pg_proc where proname = 'movement_costs') as integrita_0006,
          exists (select 1 from pg_proc where proname = 'register_stock_operation') as operazioni_0007;

   -- Applicate con la CLI? (se la tabella non esiste, erano state incollate a mano)
   select version from supabase_migrations.schema_migrations order by version;
   ```

## 1. Migrazioni 0005, 0006 e 0007

Scegliere **una** delle due strade.

### a) Con la CLI (consigliata)

Dalla cartella del progetto, sul proprio PC:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <REF-DEL-PROGETTO>
```

Il *ref* è la parte iniziale dell'URL del progetto, `https://<ref>.supabase.co`. Il comando chiede la
password del database.

Se all'ultima query del punto 0 le migrazioni 0001–0004 **non** risultavano registrate (incollate a mano
nel SQL Editor), registrarle prima come già applicate. Altrimenti `db push` proverebbe a rieseguirle:

```bash
npx supabase migration repair --status applied 20261203000001 20261203000002 20261203000003 20261203000004
```

Poi:

```bash
npx supabase db push
```

`db push` mostra l'elenco delle migrazioni da applicare: devono essere solo
`20261210000005_magazzino_v3`, `20261210000006_integrita_registro` e
`20261210000007_operazioni_magazzino`. Confermare.

### b) Dal SQL Editor

Aprire *SQL Editor → New query*. Copiare il contenuto completo di ogni file ed eseguirlo, **uno per volta e
in quest'ordine**. Il file successivo si esegue solo se il precedente è terminato senza errori.

1. `supabase/migrations/20261210000005_magazzino_v3.sql`
2. `supabase/migrations/20261210000006_integrita_registro.sql`
3. `supabase/migrations/20261210000007_operazioni_magazzino.sql`

### Verifica

Rieseguire la seconda query del punto 0: ora tutte le colonne devono essere `true`.

## 2. Dati di prova (seed)

*SQL Editor → New query*: incollare tutto `supabase/seed.sql` ed eseguire. Il file è una sola transazione
(`begin … commit`): se qualcosa va storto non resta nulla a metà.

```sql
-- Controllo: righe attese (seed attuale)
select (select count(*) from public.profiles)        as profili,          -- 4
       (select count(*) from public.sites)           as cantieri,         -- 5
       (select count(*) from public.warehouses)      as magazzini,        -- 3 (MC, DB, FUR-01)
       (select count(*) from public.products)        as articoli,         -- 20
       (select count(*) from public.stock_movements) as movimenti,        -- 68
       (select count(*) from public.daily_reports)   as rapportini;       -- 10
```

Note:
- le date del seed sono relative al giorno in cui è stato generato (`npm run db:seed-sql`). Per avere
  scadenze e rapportini «di oggi», rigenerarlo prima di caricarlo;
- il seed si carica **una volta sola** su un database vuoto. Il registro dei movimenti è immutabile: per
  ripartire da zero serve un nuovo progetto, oppure il ripristino di un backup;
- le foto e i documenti del seed hanno solo i metadati, senza file.

## 3. Tre utenti di prova

### Creare gli account

In *Authentication → Users → Add user → Create new user* creare tre utenti con email a cui si ha accesso.
Per ognuno impostare una password e spuntare **Auto Confirm User**.

| Ruolo | Profilo del seed | `profiles.id` |
|---|---|---|
| Titolare | Marco Ferretti | `de000000-0001-4000-8000-000000000001` |
| Capocantiere | Luca Moretti (Villa Rossi, Capannone, Appartamento Bianchi) | `de000000-0001-4000-8000-000000000002` |
| Operaio | Giuseppe Esposito (Villa Rossi, responsabile del furgone FUR-01) | `de000000-0001-4000-8000-000000000004` |

### Collegare gli account ai profili

Sostituire le tre email con quelle usate in *Authentication* ed eseguire nel *SQL Editor*:

```sql
update public.profiles
   set user_id = (select id from auth.users where email = 'titolare.prova@example.com'),
       email   = 'titolare.prova@example.com'
 where id = 'de000000-0001-4000-8000-000000000001';

update public.profiles
   set user_id = (select id from auth.users where email = 'capocantiere.prova@example.com'),
       email   = 'capocantiere.prova@example.com'
 where id = 'de000000-0001-4000-8000-000000000002';

update public.profiles
   set user_id = (select id from auth.users where email = 'operaio.prova@example.com'),
       email   = 'operaio.prova@example.com'
 where id = 'de000000-0001-4000-8000-000000000004';
```

Verifica: tre righe, ognuna con `user_id` valorizzato e il ruolo giusto.

```sql
select p.full_name, p.role, p.email, p.user_id is not null as collegato, u.email as email_auth
  from public.profiles p
  left join auth.users u on u.id = p.user_id
 order by p.role, p.full_name;
```

Se `collegato` è `false`, l'email nella query non corrisponde a quella dell'utente in *Authentication*.

Configurare anche *Authentication → URL Configuration* (Site URL `http://localhost:3000`, Redirect URL
`http://localhost:3000/auth/confirm`) come descritto in `docs/architettura.md` § 6bis.

## 4. Variabili in `.env.local`

Nel file `.env.local` (copiato da `.env.example`, mai nel repository):

```dotenv
NEXT_PUBLIC_DEMO_MODE=false
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<chiave anon oppure publishable>
```

La chiave si trova in *Project Settings → API Keys*: la chiave **anon** (legacy) oppure la **publishable**
(`sb_publishable_…`). Mai la `service_role` o la `secret`.

Avvio:

```bash
npm run dev
```

## 5. Cosa provare

Accedere da `http://localhost:3000/login` con un utente alla volta. Per cambiare utente usare il menu
utente → *Esci*, oppure una finestra in navigazione privata.

**In tutti e tre i casi**
- in alto c'è la striscia **«Sola lettura · … · Aggiornato alle hh:mm»**;
- qualsiasi salvataggio (nuovo rapportino, movimento, foto…) risponde **«Disponibile a breve»** e non
  cambia nulla;
- in *Impostazioni* non c'è «Ripristina dati demo»;
- se nel browser c'erano dati della demo locale (`edilcontrol:db`), all'avvio compare la richiesta di
  scaricarli e poi eliminarli: l'app parte solo dopo la scelta;
- strumenti per sviluppatori del browser → *Application*: in *Local Storage* non c'è `edilcontrol:db`
  e in *IndexedDB* non c'è `edilcontrol-files`;
- aggiornamento: modificare un dato dal *Table Editor* di Supabase (ad esempio il nome di un cantiere).
  Tornando sulla finestra dell'app, o entro 60 secondi, il dato cambia e l'ora della striscia si aggiorna.

**Titolare (Marco Ferretti)**
- vede tutti i 5 cantieri, i 3 magazzini (MC, DB, FUR-01), fornitori, ordini, costi e audit;
- costi visibili: costo unitario e valore di giacenza in *Magazzino*, costo orario in *Personale*.

**Capocantiere (Luca Moretti)**
- vede solo Villa Rossi, Capannone Industriale e Appartamento Bianchi;
- vede i magazzini permanenti (MC, DB), non il furgone FUR-01 (non ne è responsabile e non è legato a un suo cantiere);
- **non** vede fornitori, ordini, costi (nessun importo, nessun «NaN»: celle vuote o «—») né l'audit.

**Operaio (Giuseppe Esposito)**
- vede solo Villa Rossi e le proprie attività;
- in magazzino vede solo il furgone **FUR-01** (ne è responsabile), con le sue giacenze;
- non vede magazzini permanenti, fornitori, costi, mezzi né documenti.

**Errore di lettura**: interrompere la rete (strumenti per sviluppatori → *Network → Offline*) e ricaricare la
pagina. Deve comparire «Impossibile caricare i dati dal server» con **Riprova** e nessun dato demo. Riattivare
la rete e premere *Riprova*.

## Limiti di questa versione

- **Sola lettura**: le scritture arrivano con il pacchetto successivo.
- **Collezioni vuote** in modalità Supabase:
  - *lavori registrati dagli operai* (`workEntries`): non hanno ancora una tabella;
  - *chiusure dei residui* di richieste e ordini: nessuna tabella;
  - *contatori dei documenti*: la numerazione la assegna il server.
- **File**: foto e documenti mostrano i dati ma non il file. Supabase Storage non è ancora collegato.
- **Notifiche**: si leggono quelle presenti nel database. Gli avvisi automatici calcolati nel browser
  (scorte basse, scadenze) sono disattivati in questa modalità.
