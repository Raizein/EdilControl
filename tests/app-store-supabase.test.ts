import { describe, expect, it, vi } from "vitest";
import { AppStore, type RemoteRepository } from "@/store/app-store";
import { STORAGE_KEY } from "@/repositories/local/local-storage-repository";
import { READ_ONLY_MESSAGE } from "@/repositories/read-only-blob-repository";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import type { DemoUser } from "@/types/domain";
import type { Action } from "@/lib/domain/core";

const user: DemoUser = { id: "de000000-0001-4000-8000-000000000001", fullName: "Marco Ferretti", email: "titolare@example.test", role: "admin", employeeId: null, title: "Titolare" };

/** `localStorage` finto che registra ogni scrittura. */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage = {
    getItem: vi.fn((k: string) => map.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void map.set(k, v)),
    removeItem: vi.fn((k: string) => void map.delete(k)),
    clear: vi.fn(() => map.clear()),
    key: vi.fn(() => null),
    get length() {
      return map.size;
    },
  };
  return { storage: storage as unknown as Storage & typeof storage, map };
}

function remote(load: RemoteRepository["load"]): RemoteRepository {
  const writer = { rpc: vi.fn(), insert: vi.fn(), update: vi.fn() };
  return { load: vi.fn(load), refresh: vi.fn(async () => createDemoDatabase(new Date())), clear: vi.fn(async () => undefined), writer: () => writer };
}

const okLoad = async () => ({ status: "ok" as const, db: createDemoDatabase(new Date()) });

describe("Store in modalità Supabase", () => {
  it("se la lettura fallisce non mostra dati (mai la demo) e non scrive in localStorage", async () => {
    const { storage } = fakeStorage();
    const repo = remote(async () => {
      throw new Error("Lettura di «daily_reports» non riuscita");
    });
    const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => storage, autoRefresh: false, createOutbox: null });
    await store.init(user);
    const s = store.getState();
    expect(s.status).toBe("error");
    expect(s.db).toBeNull();
    expect(s.error).toContain("daily_reports");
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(store.currentUser()).toBeNull();
  });

  it("«Riprova» rilegge dal database; i dati non vengono salvati nel browser", async () => {
    const { storage } = fakeStorage();
    let fail = true;
    const repo = remote(async () => {
      if (fail) throw new Error("rete assente");
      return okLoad();
    });
    const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => storage, autoRefresh: false, createOutbox: null });
    await store.init(user);
    fail = false;
    await store.retry();
    expect(store.getState().status).toBe("ready");
    expect(store.getState().lastUpdatedAt).not.toBeNull();
    expect(store.currentUser()?.id).toBe(user.id);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("senza utente autenticato non legge nulla", async () => {
    const repo = remote(okLoad);
    const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => fakeStorage().storage, autoRefresh: false, createOutbox: null });
    await store.init(null);
    expect(store.getState().status).toBe("error");
    expect(repo.load).not.toHaveBeenCalled();
  });

  it("ogni scrittura risponde «Disponibile a breve» senza cambiare i dati", async () => {
    const { storage } = fakeStorage();
    const store = new AppStore({ mode: "supabase", createRemote: () => remote(okLoad), storage: () => storage, autoRefresh: false, createOutbox: null });
    await store.init(user);
    const before = store.getState().db;
    const action: Action<null, null> = vi.fn((db) => ({ ok: true as const, db: { ...db }, value: null }));
    const res = store.dispatch(action, null);
    expect(res).toEqual({ ok: false, error: READ_ONLY_MESSAGE });
    expect(action).not.toHaveBeenCalled();
    expect(store.getState().db).toBe(before);
    await expect(store.resetDemo()).rejects.toThrow(READ_ONLY_MESSAGE);
    expect(store.setCurrentUser(user.id)).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("dati di prova nel browser: prima la scelta (scarica/elimina), poi la lettura dal database", async () => {
    const { storage, map } = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ schemaVersion: 3 }), "edilcontrol:session": "{}" });
    const repo = remote(okLoad);
    const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => storage, autoRefresh: false, createOutbox: null });
    await store.init(user);
    expect(store.getState().status).toBe("legacy");
    expect(store.getState().db).toBeNull();
    expect(repo.load).not.toHaveBeenCalled();
    expect(store.legacyData()).toContain("schemaVersion");
    // La sessione simulata della demo viene tolta.
    expect(map.has("edilcontrol:session")).toBe(false);

    const deleteFiles = vi.fn(async () => undefined);
    await store.discardLegacyData(deleteFiles);
    expect(map.has(STORAGE_KEY)).toBe(false);
    expect(deleteFiles).toHaveBeenCalledOnce();
    expect(store.getState().status).toBe("ready");
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("aggiornamento: un errore lascia i dati letti e lo segnala", async () => {
    const repo = remote(okLoad);
    repo.refresh = vi.fn(async () => {
      throw new Error("rete assente");
    });
    const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => fakeStorage().storage, autoRefresh: false, createOutbox: null });
    await store.init(user);
    const db = store.getState().db;
    await store.refresh("rapido");
    expect(store.getState().db).toBe(db);
    expect(store.getState().refreshError).toBe("rete assente");
  });
});
