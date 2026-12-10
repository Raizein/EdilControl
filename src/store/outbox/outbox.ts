/**
 * Coda offline (outbox) delle operazioni di magazzino e del rapportino.
 *
 * Regole (pacchetto 4b):
 * - un'operazione si scrive nella coda sul dispositivo PRIMA di chiamare il server; esce dalla coda solo con
 *   la conferma del server, anche come «duplicato» (era già arrivata);
 * - errori di rete, timeout, 5xx, conflitti di concorrenza (40001, 40P01, 57014): resta in coda e si reinvia
 *   con la stessa chiave; 401/JWT scaduto: resta in coda e si chiede un nuovo accesso;
 * - rifiuto del server (EC_*, 23514, 42501): «rifiutata», non si reinvia mai da sola e resta visibile finché
 *   l'utente non la corregge o la annulla;
 * - errore non riconosciuto: resta in coda; dopo 5 tentativi passa a «richiede attenzione» (in rosso, con il
 *   messaggio) e non viene mai scartata;
 * - un solo invio alla volta, anche tra più schede (`navigator.locks`); le voci partono nell'ordine in cui
 *   sono state registrate; un errore che lascia una voce in coda ferma le successive (l'ordine non si salta);
 *   una rifiutata ferma solo le voci dello stesso gruppo (lo stesso rapportino);
 * - la coda di un utente la invia solo una sessione dello stesso utente.
 */
import { classifyError, type ClassifiedError } from "@/repositories/supabase/server-errors";
import type { RemoteWriter } from "@/store/remote-commands";
import { QUEUED_COMMANDS, type QueuedSendResult } from "./commands";
import type { NewOutboxEntry, OutboxEntry, OutboxStorage } from "./types";

/** Errori non riconosciuti dopo i quali una voce passa a «richiede attenzione». */
export const ATTENTION_AFTER = 5;
/** Giro del timer di reinvio. */
export const RETRY_TICK_MS = 30_000;
/** Attesa massima tra due tentativi (l'attesa raddoppia a ogni fallimento). */
export const MAX_BACKOFF_MS = 5 * 60_000;

export interface OutboxState {
  /** Voci dell'utente in ordine di registrazione. */
  entries: OutboxEntry[];
  /** In attesa di invio (comprese quelle che richiedono attenzione). */
  pending: number;
  rejected: number;
  attention: number;
  /** Sessione scaduta: serve un nuovo accesso per inviare. */
  authRequired: boolean;
  /** Il browser non ha concesso l'archiviazione persistente: la coda potrebbe essere cancellata. */
  persistDenied: boolean;
  /** Invio in corso. */
  sending: boolean;
  /** Archivio della coda non disponibile (navigazione privata, spazio esaurito...). */
  storageError: string | null;
}

export const EMPTY_OUTBOX_STATE: OutboxState = {
  entries: [],
  pending: 0,
  rejected: 0,
  attention: 0,
  authRequired: false,
  persistDenied: false,
  sending: false,
  storageError: null,
};

/** Sottoinsieme di `navigator.locks` usato dalla coda (iniettabile nei test). */
export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export type SendOutcome =
  | { status: "confirmed"; entry: OutboxEntry; result: QueuedSendResult }
  | { status: "queued"; entry: OutboxEntry }
  | { status: "rejected"; entry: OutboxEntry; message: string };

export interface OutboxDeps {
  userId: string;
  storage: OutboxStorage;
  writer: () => RemoteWriter;
  locks?: LockManagerLike | null;
  /** `navigator.storage.persist()`; `null` = non disponibile. */
  persist?: (() => Promise<boolean>) | null;
  /** Dopo le conferme (le voci sono già fuori dalla coda): rilettura dei dati. */
  onConfirmed?: (confirmed: { entry: OutboxEntry; result: QueuedSendResult }[]) => Promise<void> | void;
  now?: () => number;
  /** Avvia timer ed evento `online`. Predefinito: sì nel browser. */
  autoRetry?: boolean;
}

/** Mutex in memoria per i browser senza `navigator.locks` (e per più code nello stesso contesto). */
const memoryLocks = new Map<string, Promise<unknown>>();
export const memoryLockManager: LockManagerLike = {
  request<T>(name: string, callback: () => Promise<T>): Promise<T> {
    const prev = memoryLocks.get(name) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(callback);
    const tail = run.catch(() => undefined);
    memoryLocks.set(name, tail);
    void tail.then(() => {
      if (memoryLocks.get(name) === tail) memoryLocks.delete(name);
    });
    return run;
  },
};

function browserLocks(): LockManagerLike | null {
  if (typeof navigator === "undefined" || !("locks" in navigator) || !navigator.locks) return null;
  const locks = navigator.locks;
  return { request: <T>(name: string, cb: () => Promise<T>) => locks.request(name, { mode: "exclusive" }, cb) as unknown as Promise<T> };
}

function browserPersist(): (() => Promise<boolean>) | null {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return null;
  const s = navigator.storage;
  return async () => ((await s.persisted?.().catch(() => false)) ? true : s.persist());
}

export class Outbox {
  private state: OutboxState = EMPTY_OUTBOX_STATE;
  private listeners = new Set<() => void>();
  private readonly locks: LockManagerLike;
  private readonly now: () => number;
  private flushing: Promise<void> | null = null;
  private again = false;
  /** Esiti dell'ultimo invio, per chi attende la propria voce (`sendNow`). */
  private outcomes = new Map<string, SendOutcome>();
  private failures = 0;
  private nextAttemptAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private persistAsked = false;

  constructor(private readonly deps: OutboxDeps) {
    this.locks = deps.locks === undefined ? (browserLocks() ?? memoryLockManager) : (deps.locks ?? memoryLockManager);
    this.now = deps.now ?? Date.now;
  }

  get userId() {
    return this.deps.userId;
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getState = () => this.state;

  private set(patch: Partial<OutboxState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  private setEntries(entries: OutboxEntry[]) {
    this.set({
      entries,
      pending: entries.filter((e) => e.status !== "rifiutata").length,
      rejected: entries.filter((e) => e.status === "rifiutata").length,
      attention: entries.filter((e) => e.status === "attenzione").length,
      storageError: null,
    });
  }

  /** Rilegge la coda dall'archivio (anche le modifiche fatte da altre schede). */
  async reload(): Promise<OutboxEntry[]> {
    try {
      const entries = await this.deps.storage.list(this.deps.userId);
      if (!this.stopped) this.setEntries(entries);
      return entries;
    } catch (e) {
      this.set({ storageError: e instanceof Error ? e.message : "Archivio della coda non disponibile" });
      return this.state.entries;
    }
  }

  /** Avvio: legge la coda, la invia e prepara i reinvii (evento `online`, timer). */
  async start(): Promise<void> {
    this.stopped = false;
    await this.reload();
    const auto = this.deps.autoRetry ?? typeof window !== "undefined";
    if (auto && !this.timer) {
      window.addEventListener("online", this.onOnline);
      this.timer = setInterval(this.onTick, RETRY_TICK_MS);
    }
    if (this.state.pending > 0) await this.flush();
  }

  /** Fine della sessione (uscita, altro utente): si fermano i reinvii. La coda resta sul dispositivo. */
  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (typeof window !== "undefined") window.removeEventListener("online", this.onOnline);
  }

  private onOnline = () => {
    void this.retryNow();
  };

  private onTick = () => {
    if (this.state.pending > 0 && this.now() >= this.nextAttemptAt) void this.flush();
    else if (this.state.pending === 0) void this.reload();
  };

  /** «Riprova ora», ritorno della rete, nuovo accesso: si azzera l'attesa e si invia. */
  retryNow(): Promise<void> {
    this.failures = 0;
    this.nextAttemptAt = 0;
    if (this.state.authRequired) this.set({ authRequired: false });
    return this.flush();
  }

  /**
   * Registra l'operazione sul dispositivo (prima di qualsiasi chiamata al server). Una chiave già in coda
   * (correzione di una rifiutata) sostituisce la voce mantenendo la posizione. Una nuova voce dello stesso
   * gruppo e comando sostituisce le rifiutate precedenti di quel gruppo (es. nuovo salvataggio del rapportino).
   * Un errore dell'archivio si propaga: il chiamante non deve chiamare il server.
   */
  async enqueue(entry: NewOutboxEntry): Promise<OutboxEntry> {
    if (entry.userId !== this.deps.userId) throw new Error("Operazione di un altro utente");
    const saved = await this.deps.storage.add(entry);
    if (entry.group) {
      const current = await this.deps.storage.list(this.deps.userId);
      for (const e of current) {
        if (e.operationKey !== saved.operationKey && e.group === entry.group && e.command === entry.command && e.status === "rifiutata") {
          await this.deps.storage.remove(e.operationKey);
        }
      }
    }
    await this.reload();
    void this.askPersist();
    return saved;
  }

  private async askPersist() {
    if (this.persistAsked) return;
    this.persistAsked = true;
    const persist = this.deps.persist === undefined ? browserPersist() : this.deps.persist;
    if (!persist) return;
    try {
      const granted = await persist();
      if (!granted) this.set({ persistDenied: true });
    } catch {
      this.set({ persistDenied: true });
    }
  }

  /**
   * Invia la coda (un invio alla volta, anche tra schede) e attende l'esito della voce `operationKey`, al
   * massimo `timeoutMs`: oltre, la voce resta in coda e l'invio prosegue in background.
   */
  async sendNow(operationKey: string, timeoutMs = 25_000): Promise<SendOutcome> {
    this.outcomes.delete(operationKey);
    this.failures = 0;
    this.nextAttemptAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    await Promise.race([this.flush(), timeout]);
    clearTimeout(timer);
    const outcome = this.outcomes.get(operationKey);
    if (outcome) return outcome;
    const entry = (await this.deps.storage.get(operationKey).catch(() => undefined)) ?? this.state.entries.find((e) => e.operationKey === operationKey);
    if (entry?.status === "rifiutata") return { status: "rejected", entry, message: entry.lastError ?? "Operazione rifiutata dal server." };
    if (!entry) {
      // Non più in coda e nessun esito qui: confermata da un'altra scheda.
      return { status: "confirmed", entry: { operationKey } as OutboxEntry, result: { duplicate: true, data: null } };
    }
    return { status: "queued", entry };
  }

  /**
   * Invio della coda. Le chiamate concorrenti nella stessa scheda si uniscono; tra schede decide il lock.
   */
  flush(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.flushing) {
      this.again = true;
      return this.flushing;
    }
    const run = (async () => {
      try {
        do {
          this.again = false;
          await this.flushOnce();
        } while (this.again && !this.stopped);
      } finally {
        this.flushing = null;
      }
    })();
    this.flushing = run;
    return run;
  }

  private async flushOnce(): Promise<void> {
    const confirmed: { entry: OutboxEntry; result: QueuedSendResult }[] = [];
    this.set({ sending: true });
    try {
      await this.locks.request(`edilcontrol-outbox:${this.deps.userId}`, async () => {
        // Dentro il lock si rilegge la coda: una voce inviata da un'altra scheda non riparte.
        const entries = await this.deps.storage.list(this.deps.userId);
        // Una rifiutata ferma le voci SUCCESSIVE dello stesso gruppo (es. l'invio dopo un salvataggio rifiutato).
        const blocked = new Set<string>();
        for (const entry of entries) {
          if (this.stopped) return;
          if (entry.status === "rifiutata") {
            if (entry.group) blocked.add(entry.group);
            continue;
          }
          if (entry.group && blocked.has(entry.group)) continue;
          const stop = await this.sendOne(entry, confirmed, blocked);
          if (stop) return;
        }
        this.failures = 0;
        this.nextAttemptAt = 0;
      });
    } catch (e) {
      this.set({ storageError: e instanceof Error ? e.message : "Archivio della coda non disponibile" });
    } finally {
      this.set({ sending: false });
    }
    await this.reload();
    if (confirmed.length && this.deps.onConfirmed) {
      try {
        await this.deps.onConfirmed(confirmed);
      } catch {
        /* la rilettura dei dati non cambia l'esito: le voci sono confermate */
      }
    }
  }

  /** Invia una voce. `true` = fermare l'invio (la voce resta in coda e l'ordine non si salta). */
  private async sendOne(entry: OutboxEntry, confirmed: { entry: OutboxEntry; result: QueuedSendResult }[], blocked: Set<string>): Promise<boolean> {
    const send = QUEUED_COMMANDS[entry.command];
    const attemptAt = new Date(this.now()).toISOString();
    if (!send) {
      await this.deps.storage.put({ ...entry, status: "attenzione", lastError: `Comando sconosciuto: ${entry.command}`, lastErrorCode: null, lastAttemptAt: attemptAt });
      return true;
    }
    let result: QueuedSendResult;
    try {
      result = await send(this.deps.writer(), entry.payload);
    } catch (e) {
      const c = classifyError(e);
      const updated = this.failed(entry, c, attemptAt);
      await this.deps.storage.put(updated);
      if (c.kind === "rejected") {
        this.outcomes.set(entry.operationKey, { status: "rejected", entry: updated, message: c.message });
        if (entry.group) blocked.add(entry.group);
        return false;
      }
      this.outcomes.set(entry.operationKey, { status: "queued", entry: updated });
      if (c.kind === "auth") this.set({ authRequired: true });
      this.failures += 1;
      this.nextAttemptAt = this.now() + Math.min(RETRY_TICK_MS * 2 ** (this.failures - 1), MAX_BACKOFF_MS);
      return true;
    }
    await this.deps.storage.remove(entry.operationKey);
    if (this.state.authRequired) this.set({ authRequired: false });
    this.outcomes.set(entry.operationKey, { status: "confirmed", entry, result });
    confirmed.push({ entry, result });
    return false;
  }

  private failed(entry: OutboxEntry, c: ClassifiedError, at: string): OutboxEntry {
    const base = { ...entry, attempts: entry.attempts + 1, lastAttemptAt: at, lastError: c.message, lastErrorCode: c.code };
    if (c.kind === "rejected") return { ...base, status: "rifiutata" };
    if (c.kind === "unknown") {
      const unknownFailures = entry.unknownFailures + 1;
      return { ...base, unknownFailures, status: unknownFailures >= ATTENTION_AFTER ? "attenzione" : entry.status };
    }
    return base;
  }

  /** «Annulla» di una voce rifiutata o che richiede attenzione: l'unico modo di toglierla senza conferma. */
  async cancel(operationKey: string): Promise<boolean> {
    let removed = false;
    await this.locks.request(`edilcontrol-outbox:${this.deps.userId}`, async () => {
      const entry = await this.deps.storage.get(operationKey);
      if (!entry || entry.userId !== this.deps.userId || entry.status === "in_attesa") return;
      await this.deps.storage.remove(operationKey);
      removed = true;
    });
    await this.reload();
    return removed;
  }
}

/** `true` se la voce aspetta la correzione di una rifiutata precedente dello stesso gruppo. */
export function isBlocked(entries: readonly OutboxEntry[], entry: OutboxEntry): boolean {
  return Boolean(entry.group) && entries.some((e) => e.status === "rifiutata" && e.group === entry.group && e.order < entry.order);
}

/** Voci in attesa (non rifiutate) che fanno parte dello stato «simulato» per validare le nuove operazioni. */
export const pendingForValidation = (entries: readonly OutboxEntry[]) => entries.filter((e) => e.status !== "rifiutata");
