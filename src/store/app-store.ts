import type { DemoDatabase, DemoUser, ID } from "@/types/domain";
import type { Action, ActionResult } from "@/lib/domain/core";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { syncAlerts } from "@/features/notifications/alerts";
import { LocalStorageRepository, STORAGE_KEY } from "@/repositories/local/local-storage-repository";
import { blobRepository } from "@/repositories/local/indexeddb-blob-repository";
import { uuid } from "@/lib/utils/id";

export type StoreStatus = "loading" | "ready" | "error";

export interface AppState {
  status: StoreStatus;
  db: DemoDatabase | null;
  currentUserId: ID | null;
  /** Messaggio informativo mostrato una volta (es. dati ripristinati per incompatibilità). */
  notice: string | null;
  error: string | null;
}

const SESSION_KEY = "edilcontrol:session";

const initialState: AppState = { status: "loading", db: null, currentUserId: null, notice: null, error: null };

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
class AppStore {
  private state: AppState = initialState;
  private listeners = new Set<() => void>();
  private repo = new LocalStorageRepository();
  private initialized = false;
  /**
   * Utente autenticato (Supabase Auth), se l'autenticazione reale è attiva.
   * In quel caso il selettore di ruolo simulato è disattivato.
   */
  private authUser: DemoUser | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;
  getServerState = () => initialState;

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
    if (this.authUser) return false;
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

  /** Ripristina il dataset dimostrativo iniziale ed elimina i file caricati. */
  async resetDemo(): Promise<void> {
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
    return this.repo.usageBytes();
  }
}

export const appStore = new AppStore();
