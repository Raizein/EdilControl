# Marchio: nome, sottotitolo e logo

Il nome dell'app si scrive **in un solo punto**: `src/config/brand.ts`. Si cambia con tre variabili d'ambiente
pubbliche; senza variabili l'app resta quella di sempre (demo, anteprime e progetto di prova non cambiano).

| Variabile | Cosa fa | Se manca |
|---|---|---|
| `NEXT_PUBLIC_BRAND_NAME` | Nome, es. `Gestionale Aziendale` (max 40 caratteri) | `EDILCONTROL` |
| `NEXT_PUBLIC_BRAND_TAGLINE` | Sottotitolo, es. `Magazzino e cantieri` (max 60) | «Gestionale per imprese edili»; **se il nome è personalizzato, nessun sottotitolo** |
| `NEXT_PUBLIC_BRAND_LOGO` | `generico` = logo nuovo; qualunque altro valore = logo attuale | logo attuale |

Esempio (`.env.local` o Vercel → Settings → Environment Variables):

```bash
NEXT_PUBLIC_BRAND_NAME="Gestionale Aziendale"
NEXT_PUBLIC_BRAND_TAGLINE="Magazzino e cantieri"
NEXT_PUBLIC_BRAND_LOGO=generico
```

**Le variabili `NEXT_PUBLIC_*` si fissano alla build**: dopo averle cambiate serve un nuovo build/deploy. Le app già
installate sul telefono mantengono nome e icone vecchi finché non si reinstallano.

## Cosa segue le variabili
Barra laterale e intestazione, pagina di accesso, titolo e descrizione della pagina, schermate di errore, testi di aiuto
che citano il nome, `manifest.webmanifest` (nome, icone), favicon e icone 192/512/180, nomi dei file scaricati
(`<prefisso>-backup-DATA.json`, `<prefisso>-dati-locali-DATA.json`, `<prefisso>-sicurezza-DATA.zip`), intestazione
dell'esportazione di sicurezza, prompt dell'Assistente.

Il **prefisso dei file** è il nome in minuscolo, senza accenti, con `-` al posto di spazi e simboli
(`Gestionale Aziendale` → `gestionale-aziendale`). Senza variabili è `edilcontrol`, come prima.

**Fogli di stampa A4:** con almeno una variabile impostata mostrano in alto il logo (inchiostro unico scuro) e il
nome; senza variabili restano com'erano. Il foglio dell'assegnazione (registro ASS) si aggiorna dopo il merge di quel pacchetto.

## Cosa NON cambia (di proposito)
- Nome del repository, di pacchetti, cartelle e file; `.claude/*`; variabili d'ambiente esistenti.
- Tabelle, funzioni, migrazioni, `seed.sql`, file di `supabase/avvio/` (anche i commenti).
- **Chiavi e database del browser**: `edilcontrol:db`, `edilcontrol:session`, `edilcontrol:percorso-demo`,
  `edilcontrol:magazzino:elenco`, IndexedDB `edilcontrol-files` e `edilcontrol-outbox`, lock `edilcontrol-outbox:…`.
  Cambiarli farebbe perdere ai browser i dati già salvati e la coda offline.
- Script e file di backup (`scripts/backup/edilcontrol-*.sh`, `/etc/edilcontrol`, prefisso dei file di backup, oggetto
  dell'email di avviso «[EDILCONTROL host]»): sono script di shell sul server e non leggono le variabili dell'app.
  Se serve cambiare anche l'oggetto dell'avviso, è un intervento a parte.
- Dati dimostrativi (e-mail `…@demo.edilcontrol.example`, azienda «Impresa Edile Demo S.r.l.») e documenti storici.

## Logo
- **Attuale**: monogramma «E» su tessera navy con accenti ambra (invariato).
- **Generico** (originale): sei quadrati arrotondati a gradini su griglia 3×3 («casse impilate»). Una sola tinta:
  *chiaro* = segno bianco su tessera navy `#24384D`; *scuro* = segno navy `#172638` senza tessera (fogli di stampa,
  sfondi chiari). Celle da 6 su 32 unità: leggibile a 32 px.
- File in `public/brand/<attuale|generico>/`: `icona-chiaro.svg`, `icona-scuro.svg`, `logo-orizzontale-chiaro.svg`,
  `logo-orizzontale-scuro.svg` (versione con testo, font di sistema), `favicon.ico` (16/32/48), `icon-192.png`,
  `icon-512.png`, `icon-512-maskable.png` (margine di sicurezza), `apple-touch-icon.png` (180).

### Rigenerare le icone
Richiede Playwright con Chromium (non è una dipendenza del progetto) e ImageMagick:

```bash
python3 scripts/marchio/genera-sorgenti.py
node scripts/marchio/genera-icone.cjs
convert $TMPDIR/fav-16.png $TMPDIR/fav-32.png $TMPDIR/fav-48.png public/brand/generico/favicon.ico
```

Il `favicon.ico` del logo attuale è il file originale del progetto (spostato qui da `src/app/favicon.ico`).
I PNG generati sono nel repository: non serve rigenerarli per usare l'app.
