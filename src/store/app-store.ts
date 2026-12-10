import type { DemoDatabase, DemoUser, ID } from "@/types/domain";
import type { Action, ActionResult } from "@/lib/domain/core";
import type { LoadResult } from "@/repositories/interfaces";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { syncAlerts } from "@/features/notifications/alerts";
import { LocalStorageRepository, STORAGE_KEY } from "@/repositories/local/local-storage-repository";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { READ_ONLY_MESSAGE } from "@/repositories/read-only-blob-repository";
import { isAuthEnabled } from "@/config/env";
import { uuid } from "@/lib/utils/id";
import type { ReadTable } from "@/repositories/supabase/mappers";
import { remoteCommandFor, type RemoteCommand, type RemoteWriter } from "@/store/remote-commands";
import { remoteErrorMessage } from "@/repositories/supabase/server-errors";

/** Messaggio quando un'altra scrittura è ancora in attesa di conferma dal server. */
export const WRITE_IN_PROGRESS_MESSAGE = "Attendi la conferma della registrazione in corso.";

/**
 * `legacy`: modalità Supabase con dati di prova ancora salvati nel browser (`edilcontrol:db`): l'app resta
 * ferma finché l'utente non li scarica e/o li cancella.
 */
export type StoreStatus = "loading" | "ready" | "error" | "legacy";
export type StoreMode = "local" | "supabase";

export interface AppState {
  status: StoreStatus;
  mode: StoreMode;
  db: DemoDatabase | null;
  currentUserId: ID | null;
  /** Messaggio informativo mostrato una volta (es. dati ripristinati per incompatibilità). */
  notice: string | null;
  error: string | null;
  /** Modalità Supabase: ora dell'ultima lettura riuscita dal database. */
  lastUpdatedAt: string | null;
  /** Modalità Supabase: ultimo aggiornamento non riuscito (i dati mostrati restano quelli già letti). */
  refreshError: string | null;
}

const SESSION_KEY = "edilcontrol:session";

/** Intervalli di aggiornamento in modalità Supabase. */
export const QUICK_REFRESH_MS = 30_000;
export const FULL_REFRESH_MS = 60_000;

/** Repository remoto (Supabase): lettura completa, aggiornamenti e scritture. */
export interface RemoteRepository {
  load(): Promise<LoadResult>;
  /** `tables`: con `rapido`, rilegge anche queste tabelle (dopo una scrittura). */
  refresh(kind: "rapido" | "completo", tables?: readonly ReadTable[]): Promise<DemoDatabase>;
  clear(): Promise<void>;
  /** Scritture (RPC e insert/update consentiti da RLS). */
  writer(): RemoteWriter;
}

export interface StoreDeps {
  mode: StoreMode;
  /** Crea il repository remoto per l'utente autenticato (solo modalità Supabase). */
  createRemote?: (user: DemoUser) => RemoteRepository;
  local?: LocalStorageRepository;
  /** `localStorage` (iniettabile nei test). */
  storage?: () => Storage | null;
  /** Avvia l'aggiornamento automatico (focus, visibilità, timer). Predefinito: sì. */
  autoRefresh?: boolean;
}

const initialState: AppState = { status: "loading", mode: "local", db: null, currentUserId: null, notice: null, error: null, lastUpdatedAt: null, refreshError: null };

const errorMessage = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * Store applicativo (pattern "external store" per useSyncExternalStore).
 *
 * Garanzie:
 * - ATOMICITÀ: ogni azione è una funzione pura che restituisce un nuovo stato completo;
 *   lo stato viene sostituito solo se l'azione riesce E il salvataggio va a buon fine.
 * - SERIALIZZAZIONE: le azioni sono eseguite in modo sincrono una alla volta.
 * - IDEMPOTENZA: le azioni critiche (movimenti, consegne) usano chiavi operazione.
 * - MULTI-SCHEDA: le modifiche fatte in un'altra scheda vengono ricaricate (evento `storage`).
 */
export class AppStore {
  private state: AppState;
  private listeners = new Set<() => void>();
  private repo: LocalStorageRepository;
  private remote: RemoteRepository | null = null;
  private initialized = false;
  private refreshing: Promise<void> | null = null;
  private lastFullRefresh = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Scrittura verso il server in attesa di conferma (una alla volta). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private writing: { key: string; promise: Promise<ActionResult<any>> } | null = null;
  /**
   * Utente autenticato (Supabase Auth), se l'autenticazione reale è attiva.
   * In quel caso il selettore di ruolo simulato è disattivato.
   */
  private authUser: DemoUser | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  constructor(private readonly deps: StoreDeps) {
    this.repo = deps.local ?? new LocalStorageRepository();
    this.state = { ...initialState, mode: deps.mode };
    this.serverState = this.state;
  }

  /** `true` in modalità Supabase: dati dal database, nulla salvato nel browser; scritture solo con `dispatchRemote`. */
  get isRemote(): boolean {
    return this.deps.mode === "supabase";
  }

  private storage(): Storage | null {
    if (this.deps.storage) return this.deps.storage();
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  }

  getState = () => this.state;
  getServerState = () => this.serverState;
  private serverState: AppState;

  private setState(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  private newId = () => uuid();

  /**
   * Carica i dati. Con `authUser` l'utente corrente è quello autenticato sul server
   * (ruolo letto da `profiles` via RLS) e non può essere cambiato dal browser.
   */
  async init(authUser: DemoUser | null = null) {
    this.authUser = authUser;
    if (this.isRemote) return this.initRemote(authUser);
    if (this.initialized) {
      // Nuovo accesso nella stessa scheda (es. uscita e accesso con un altro utente).
      if (authUser && this.state.db) this.setState({ db: this.withAuthUser(this.state.db), currentUserId: authUser.id });
      return;
    }
    this.initialized = true;
    try {
      const res = await this.repo.load();
      let db: DemoDatabase;
      let notice: string | null = null;
      if (res.status === "ok") {
        db = res.db;
        if (res.migratedFrom) notice = "Dati demo aggiornati alla nuova versione dell'app.";
      } else {
        db = createDemoDatabase(new Date());
        if (res.status === "invalid") notice = `I dati salvati in questo browser non erano leggibili (${res.reason}): sono stati ripristinati i dati dimostrativi iniziali.`;
      }
      db = this.withAuthUser(syncAlerts(db, { now: new Date(), newId: this.newId }));
      this.repo.saveSync(db);
      this.setState({ status: "ready", db, currentUserId: this.loadSession(db), notice });
      window.addEventListener("storage", this.onStorage);
    } catch (e) {
      this.setState({ status: "error", error: e instanceof Error ? e.message : "Errore durante il caricamento dei dati" });
    }
  }

  // -------------------------------------------------------------------------
  // Modalità Supabase (letture; le scritture sono in dispatchRemote)
  // -------------------------------------------------------------------------

  private async initRemote(authUser: DemoUser | null) {
    if (!authUser) {
      // Fallisce in modo chiuso: senza profilo autenticato nessun dato, mai la demo.
      this.setState({ status: "error", db: null, currentUserId: null, error: "Accesso non valido: esci e accedi di nuovo" });
      return;
    }
    if (this.initialized && this.remote && this.state.currentUserId === authUser.id) return;
    // Nuovo accesso (o altro utente nella stessa scheda): si riparte da zero.
    this.stopAutoRefresh();
    await this.remote?.clear();
    this.remote = this.deps.createRemote ? this.deps.createRemote(authUser) : null;
    this.initialized = true;
    const storage = this.storage();
    // La sessione simulata della demo non serve con l'accesso reale.
    try {
      storage?.removeItem(SESSION_KEY);
    } catch {
      /* archiviazione non disponibile: niente da togliere */
    }
    if (storage?.getItem(STORAGE_KEY)) {
      this.setState({ status: "legacy", db: null, currentUserId: null, error: null });
      return;
    }
    await this.loadRemote();
  }

  /** Dati di prova ancora nel browser (modalità Supabase): il documento salvato, per la copia prima della cancellazione. */
  legacyData(): string | null {
    return this.storage()?.getItem(STORAGE_KEY) ?? null;
  }

  /** Cancella i dati di prova dal browser (documento e file) e prosegue con la lettura dal database. */
  async discardLegacyData(deleteFiles: () => Promise<void>): Promise<void> {
    if (!this.isRemote) return;
    this.storage()?.removeItem(STORAGE_KEY);
    await deleteFiles();
    if (this.state.status === "legacy") await this.loadRemote();
  }

  private async loadRemote() {
    if (!this.remote) {
      this.setState({ status: "error", db: null, error: "Database non configurato" });
      return;
    }
    this.setState({ status: "loading", error: null });
    try {
      const res = await this.remote.load();
      if (res.status !== "ok") throw new Error(res.status === "invalid" ? res.reason : "Nessun dato leggibile");
      const db = this.withAuthUser(res.db);
      this.lastFullRefresh = Date.now();
      this.setState({ status: "ready", db, currentUserId: this.authUser!.id, error: null, refreshError: null, lastUpdatedAt: new Date().toISOString() });
      this.startAutoRefresh();
    } catch (e) {
      // Mai i dati demo e mai una copia locale: solo il messaggio e «Riprova».
      this.setState({ status: "error", db: null, error: errorMessage(e, "Impossibile leggere i dati dal database") });
    }
  }

  /** Nuovo tentativo dopo un errore di lettura (modalità Supabase). */
  async retry(): Promise<void> {
    if (this.isRemote && this.state.status === "error" && this.authUser) await this.loadRemote();
  }

  /**
   * Aggiornamento dal database. `completo` rilegge anche anagrafiche e documenti; `rapido` solo movimenti, audit
   * e notifiche nuovi e le giacenze. Un solo aggiornamento alla volta; un errore lascia i dati già letti.
   */
  refresh(kind: "rapido" | "completo"): Promise<void> {
    if (!this.isRemote || !this.remote || this.state.status !== "ready") return Promise.resolve();
    if (this.refreshing) return this.refreshing;
    const remote = this.remote;
    const run = (async () => {
      try {
        const db = await remote.refresh(kind);
        if (remote !== this.remote) return;
        if (kind === "completo") this.lastFullRefresh = Date.now();
        this.setState({ db: this.withAuthUser(db), refreshError: null, lastUpdatedAt: new Date().toISOString() });
      } catch (e) {
        if (remote === this.remote) this.setState({ refreshError: errorMessage(e, "Aggiornamento non riuscito") });
      } finally {
        this.refreshing = null;
      }
    })();
    this.refreshing = run;
    return run;
  }

  private isVisible() {
    return typeof document === "undefined" || document.visibilityState === "visible";
  }

  /** Giro del timer (30 s): rapido, oppure completo se l'ultimo completo ha più di 60 s. Solo a pagina visibile. */
  private onTick = () => {
    if (!this.isVisible()) return;
    void this.refresh(Date.now() - this.lastFullRefresh >= FULL_REFRESH_MS ? "completo" : "rapido");
  };

  /** Ritorno sulla finestra: aggiornamento completo. */
  private onFocus = () => {
    if (this.isVisible()) void this.refresh("completo");
  };

  private startAutoRefresh() {
    if (this.deps.autoRefresh === false || typeof window === "undefined" || this.timer) return;
    window.addEventListener("focus", this.onFocus);
    document.addEventListener("visibilitychange", this.onFocus);
    this.timer = setInterval(this.onTick, QUICK_REFRESH_MS);
  }

  private stopAutoRefresh() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    window.removeEventListener("focus", this.onFocus);
    document.removeEventListener("visibilitychange", this.onFocus);
  }

  private onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      void this.repo.load().then((res) => {
        if (res.status === "ok") this.setState({ db: this.withAuthUser(res.db) });
      });
    }
    if (e.key === SESSION_KEY && this.state.db && !this.authUser) {
      this.setState({ currentUserId: this.loadSession(this.state.db) });
    }
  };

  /**
   * Garantisce che l'utente autenticato sia presente tra gli utenti dei dati locali,
   * con i valori del profilo sul server (autorevoli per nome e ruolo).
   */
  private withAuthUser(db: DemoDatabase): DemoDatabase {
    const auth = this.authUser;
    if (!auth) return db;
    const existing = db.users.find((u) => u.id === auth.id);
    if (existing && JSON.stringify(existing) === JSON.stringify(auth)) return db;
    return { ...db, users: existing ? db.users.map((u) => (u.id === auth.id ? auth : u)) : [...db.users, auth] };
  }

  /** `true` se l'utente corrente viene dall'autenticazione reale (selettore disattivato). */
  isAuthenticatedSession(): boolean {
    return this.authUser !== null;
  }

  private loadSession(db: DemoDatabase): ID {
    if (this.authUser) return this.authUser.id;
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      const id = raw ? (JSON.parse(raw) as { userId?: string }).userId : undefined;
      if (id && db.users.some((u) => u.id === id)) return id;
    } catch {
      /* sessione non valida: si usa il titolare */
    }
    return db.users.find((u) => u.role === "admin")?.id ?? db.users[0].id;
  }

  currentUser(): DemoUser | null {
    const { db, currentUserId } = this.state;
    return db?.users.find((u) => u.id === currentUserId) ?? null;
  }

  /** Cambia il profilo simulato. Restituisce `false` se il cambio non è avvenuto. */
  setCurrentUser(userId: ID): boolean {
    // Con l'autenticazione reale l'utente non si cambia dal browser.
    if (this.authUser || this.isRemote) return false;
    if (!this.state.db?.users.some((u) => u.id === userId)) return false;
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify({ userId }));
    } catch {
      return false;
    }
    this.setState({ currentUserId: userId });
    return true;
  }

  dismissNotice() {
    this.setState({ notice: null });
  }

  /** Esegue un'azione di dominio in modo atomico e persiste il risultato. */
  dispatch<I, T>(action: Action<I, T>, input: I): ActionResult<T> {
    const { db } = this.state;
    const user = this.currentUser();
    if (!db || !user) return { ok: false, error: "Dati non ancora caricati: attendi qualche secondo e riprova." };
    // Modalità Supabase: scrivono sul server solo i comandi in lista bianca (`dispatchRemote`); nessun salvataggio
    // nel browser, mai una registrazione solo locale.
    if (this.isRemote) return { ok: false, error: READ_ONLY_MESSAGE };
    const now = new Date();
    let res: ActionResult<T>;
    try {
      res = action(db, input, { user, now, newId: this.newId });
    } catch (e) {
      console.error(e);
      return { ok: false, error: "Errore imprevisto: l'operazione non è stata salvata. Riprova." };
    }
    if (!res.ok || res.db === db) return res;
    const next = syncAlerts(res.db, { now, newId: this.newId });
    try {
      this.repo.saveSync(next);
    } catch {
      // Stato invariato: l'operazione viene annullata se non può essere salvata
      return { ok: false, error: "Memoria del browser piena: l'operazione non è stata salvata. Libera spazio (ad esempio eliminando foto) e riprova." };
    }
    this.setState({ db: next });
    return { ...res, db: next };
  }

  /**
   * Esegue un'azione che in modalità Supabase scrive sul server (solo i comandi in lista bianca,
   * `src/store/remote-commands.ts`). In modalità locale equivale a `dispatch`.
   *
   * Modalità Supabase:
   * 1. una scrittura alla volta: lo stesso comando con lo stesso input già in corso restituisce la stessa
   *    promessa (doppio clic = una sola chiamata); un comando diverso riceve «Attendi la conferma…»;
   * 2. l'azione di dominio gira in locale SOLO per validare: con un errore lo restituisce tale e quale
   *    (stessi messaggi della demo) e non chiama il server. Lo stato locale non viene mai sostituito
   *    con il risultato dell'azione;
   * 3. invia la scrittura: un errore del server (EC_*) diventa il messaggio in italiano, un errore di rete
   *    «Connessione assente: nulla è stato registrato»;
   * 4. dopo la conferma rilegge solo i dati interessati (movimenti nuovi, giacenze e le tabelle del comando)
   *    e restituisce l'esito con il nuovo stato.
   */
  dispatchRemote<I, T>(action: Action<I, T>, input: I, command: RemoteCommand<I, T> | null = remoteCommandFor(action)): Promise<ActionResult<T>> {
    if (!this.isRemote) return Promise.resolve(this.dispatch(action, input));
    if (!command) return Promise.resolve({ ok: false, error: READ_ONLY_MESSAGE });
    const key = `${command.name}:${stableKey(input)}`;
    if (this.writing) {
      if (this.writing.key === key) return this.writing.promise as Promise<ActionResult<T>>;
      return Promise.resolve({ ok: false, error: WRITE_IN_PROGRESS_MESSAGE });
    }
    const promise = this.runRemote(action, input, command).finally(() => {
      if (this.writing?.promise === promise) this.writing = null;
    });
    this.writing = { key, promise };
    return promise;
  }

  /** `true` se una scrittura verso il server è in attesa di conferma. */
  get isWriting(): boolean {
    return this.writing !== null;
  }

  private async runRemote<I, T>(action: Action<I, T>, input: I, command: RemoteCommand<I, T>): Promise<ActionResult<T>> {
    const { db } = this.state;
    const user = this.currentUser();
    const remote = this.remote;
    if (!db || !user || !remote || this.state.status !== "ready") {
      return { ok: false, error: "Dati non ancora caricati: attendi qualche secondo e riprova." };
    }
    let local: ActionResult<T>;
    try {
      local = action(db, input, { user, now: new Date(), newId: this.newId });
    } catch (e) {
      console.error(e);
      return { ok: false, error: "Errore imprevisto: l'operazione non è stata registrata. Riprova." };
    }
    if (!local.ok) return local;

    let sent: { value: T; duplicate?: boolean };
    try {
      sent = await command.send(remote.writer(), { input, local: { db: local.db, value: local.value }, before: db, user });
    } catch (e) {
      return { ok: false, error: remoteErrorMessage(e) };
    }
    // Confermato dal server: si rileggono i dati interessati. Se la rilettura non riesce, la scrittura resta
    // registrata: l'aggiornamento successivo mostrerà i dati.
    const next = await this.reloadAfterWrite(remote, command.reload);
    return { ok: true, db: next ?? this.state.db ?? db, value: sent.value, duplicate: sent.duplicate || undefined };
  }

  private async reloadAfterWrite(remote: RemoteRepository, tables: readonly ReadTable[]): Promise<DemoDatabase | null> {
    // Un aggiornamento automatico già in corso non contiene la scrittura: si aspetta che finisca e si rilegge.
    await this.refreshing?.catch(() => undefined);
    try {
      const db = this.withAuthUser(await remote.refresh("rapido", tables));
      if (remote !== this.remote) return null;
      this.setState({ db, refreshError: null, lastUpdatedAt: new Date().toISOString() });
      return db;
    } catch (e) {
      if (remote === this.remote) this.setState({ refreshError: errorMessage(e, "Aggiornamento non riuscito") });
      return null;
    }
  }

  /** Ripristina il dataset dimostrativo iniziale ed elimina i file caricati. */
  async resetDemo(): Promise<void> {
    // Con il database reale non esistono dati demo da ripristinare.
    if (this.isRemote) throw new Error(READ_ONLY_MESSAGE);
    const db = this.withAuthUser(syncAlerts(createDemoDatabase(new Date()), { now: new Date(), newId: this.newId }));
    await blobRepository.clear().catch(() => undefined);
    this.repo.saveSync(db);
    if (this.authUser) {
      this.setState({ db, currentUserId: this.authUser.id, notice: null });
      return;
    }
    const admin = db.users.find((u) => u.role === "admin")!.id;
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: admin }));
    this.setState({ db, currentUserId: admin, notice: null });
  }

  storageUsage(): number | null {
    return this.isRemote ? null : this.repo.usageBytes();
  }
}

/** Chiave stabile di un input (ordine delle proprietà indifferente): due invii uguali hanno la stessa chiave. */
function stableKey(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}

/** Crea il repository Supabase solo nel browser e solo in modalità Supabase (import pigro del client). */
function createSupabaseRemote(user: DemoUser): RemoteRepository {
  let repo: Promise<RemoteRepository> | null = null;
  const get = () =>
    (repo ??= Promise.all([import("@/lib/supabase/client"), import("@/repositories/supabase/supabase-repository")]).then(
      ([client, mod]) => new mod.SupabaseDataRepository(client.getSupabaseBrowserClient(), user.role),
    ));
  return {
    load: async () => (await get()).load(),
    refresh: async (kind, tables) => (await get()).refresh(kind, tables),
    clear: async () => (repo ? (await repo).clear() : undefined),
    writer: () => ({
      rpc: async (name, args) => (await get()).writer().rpc(name, args),
      insert: async (table, row) => (await get()).writer().insert(table, row),
      update: async (table, id, patch) => (await get()).writer().update(table, id, patch),
    }),
  };
}

export const appStore = new AppStore(isAuthEnabled ? { mode: "supabase", createRemote: createSupabaseRemote } : { mode: "local" });
