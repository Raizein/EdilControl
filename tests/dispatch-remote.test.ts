import { describe, expect, it, vi } from "vitest";
import { AppStore, WRITE_IN_PROGRESS_MESSAGE, type RemoteRepository } from "@/store/app-store";
import { READ_ONLY_MESSAGE } from "@/repositories/read-only-blob-repository";
import { NETWORK_ERROR, RemoteWriteError } from "@/repositories/supabase/server-errors";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { defaultWarehouse } from "@/lib/domain/inventory";
import { registerStockOperation } from "@/features/inventory/operations";
import { registerManualMovement } from "@/features/inventory/service";
import { approveRequest } from "@/features/procurement/requests";
import type { DemoDatabase } from "@/types/domain";
import type { StockOperationInput, ManualMovementInput } from "@/lib/validation/schemas";

const seed = createDemoDatabase(new Date("2026-12-10T08:00:00Z"));
const admin = seed.users.find((u) => u.role === "admin")!;
const product = seed.products.find((p) => p.active && p.unit === "sacchi")!;
const mainWh = defaultWarehouse(seed)!;
const KEY = "0b7c4a3e-5d2f-4c1a-9e8b-1f2d3c4b5a69";

const carico = (quantity = 10): StockOperationInput => ({
  kind: "carico",
  fromWarehouseId: null,
  toWarehouseId: mainWh.id,
  siteId: null,
  supplierId: null,
  employeeId: null,
  adjustment: null,
  note: "",
  reason: "",
  documentRef: "",
  lines: [{ productId: product.id, quantity }],
});

/** Server finto: un writer che registra le chiamate e un repository che conta i refresh. */
function fakeServer(opts: { rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown> } = {}) {
  const refreshed: DemoDatabase = { ...seed, organization: { ...seed.organization, name: "Dati riletti dal server" } };
  const writer = {
    rpc: vi.fn(opts.rpc ?? (async () => ({ id: "op-1", number: "OP-2026-001", duplicate: false }))),
    insert: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
  };
  const repo: RemoteRepository = {
    load: vi.fn(async () => ({ status: "ok" as const, db: seed })),
    refresh: vi.fn(async () => refreshed),
    clear: vi.fn(async () => undefined),
    writer: () => writer,
  };
  return { writer, repo, refreshed };
}

async function readyStore(repo: RemoteRepository) {
  const store = new AppStore({ mode: "supabase", createRemote: () => repo, storage: () => null, autoRefresh: false, createOutbox: null });
  await store.init(admin);
  expect(store.getState().status).toBe("ready");
  return store;
}

describe("dispatchRemote (modalità Supabase)", () => {
  it("errore di regola locale: stesso messaggio della demo, nessuna chiamata al server, stato invariato", async () => {
    const { writer, repo } = fakeServer();
    const store = await readyStore(repo);
    const before = store.getState().db;
    const values: ManualMovementInput = {
      type: "rettifica", productId: product.id, quantity: 1, fromWarehouseId: mainWh.id, toWarehouseId: null,
      siteId: null, supplierId: null, adjustment: "aumento", reason: "", documentRef: "",
    };
    const local = registerManualMovement(seed, { values, operationKey: KEY }, { user: admin, now: new Date(), newId: () => "x" });
    const res = await store.dispatchRemote(registerManualMovement, { values, operationKey: KEY });
    expect(local.ok).toBe(false);
    expect(res).toEqual({ ok: false, error: (local as { error: string }).error });
    expect(writer.rpc).not.toHaveBeenCalled();
    expect(repo.refresh).not.toHaveBeenCalled();
    expect(store.getState().db).toBe(before);
  });

  it("errore del server (EC_GIACENZA): messaggio in italiano, nessuna ricarica, stato invariato", async () => {
    const { writer, repo } = fakeServer({
      rpc: async () => {
        throw new RemoteWriteError("server", { message: "EC_GIACENZA: giacenza insufficiente per \"Cemento\" in Magazzino Centrale: disponibili 3, richiesti 5", code: "P0001" });
      },
    });
    const store = await readyStore(repo);
    const before = store.getState().db;
    const res = await store.dispatchRemote(registerStockOperation, { values: carico(), operationKey: KEY });
    expect(res).toEqual({ ok: false, error: "Giacenza insufficiente per \"Cemento\" in Magazzino Centrale: disponibili 3, richiesti 5." });
    expect(writer.rpc).toHaveBeenCalledTimes(1);
    expect(repo.refresh).not.toHaveBeenCalled();
    expect(store.getState().db).toBe(before);
  });

  it("connessione assente: «nulla è stato registrato», nessuna ricarica", async () => {
    const { repo } = fakeServer({
      rpc: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const store = await readyStore(repo);
    const res = await store.dispatchRemote(registerStockOperation, { values: carico(), operationKey: KEY });
    expect(res).toEqual({ ok: false, error: NETWORK_ERROR });
    expect(repo.refresh).not.toHaveBeenCalled();
  });

  it("successo: una chiamata con la sola chiave UUID, poi ricarica mirata; lo stato viene dal server", async () => {
    const { writer, repo, refreshed } = fakeServer();
    const store = await readyStore(repo);
    const res = await store.dispatchRemote(registerStockOperation, { values: carico(), operationKey: KEY });
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ operationId: "op-1", number: "OP-2026-001", duplicate: false });
    expect(writer.rpc).toHaveBeenCalledTimes(1);
    const [name, args] = writer.rpc.mock.calls[0] as unknown as [string, { p_operation: Record<string, unknown> }];
    expect(name).toBe("register_stock_operation");
    expect(args.p_operation.operation_key).toBe(KEY);
    expect(args.p_operation).not.toHaveProperty("unit_cost");
    expect(repo.refresh).toHaveBeenCalledTimes(1);
    expect(repo.refresh).toHaveBeenCalledWith("rapido", ["stock_operations"]);
    // Il risultato dell'azione locale non entra mai nello stato: i movimenti sono quelli riletti.
    expect(store.getState().db?.organization.name).toBe(refreshed.organization.name);
    expect(store.getState().db?.movements.length).toBe(seed.movements.length);
  });

  it("doppio clic: due invii uguali in parallelo fanno una sola chiamata e hanno lo stesso esito", async () => {
    let release: () => void = () => undefined;
    const { writer, repo } = fakeServer({
      rpc: () =>
        new Promise((resolve) => {
          release = () => resolve({ id: "op-1", number: "OP-2026-001", duplicate: false });
        }),
    });
    const store = await readyStore(repo);
    const input = { values: carico(), operationKey: KEY };
    const first = store.dispatchRemote(registerStockOperation, input);
    const second = store.dispatchRemote(registerStockOperation, { operationKey: KEY, values: { ...carico() } });
    // Un comando diverso mentre il primo attende la conferma: non parte.
    const other = await store.dispatchRemote(registerStockOperation, { values: carico(3), operationKey: KEY });
    expect(other).toEqual({ ok: false, error: WRITE_IN_PROGRESS_MESSAGE });
    expect(store.isWriting).toBe(true);
    await vi.waitFor(() => expect(writer.rpc).toHaveBeenCalledTimes(1));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(a.ok).toBe(true);
    expect(writer.rpc).toHaveBeenCalledTimes(1);
    expect(repo.refresh).toHaveBeenCalledTimes(1);
    expect(store.isWriting).toBe(false);
  });

  it("azione fuori lista bianca: «Disponibile a breve», nessuna chiamata", async () => {
    const { writer, repo } = fakeServer();
    const store = await readyStore(repo);
    const request = seed.materialRequests[0];
    const res = await store.dispatchRemote(approveRequest, { id: request.id, quantities: {} });
    expect(res).toEqual({ ok: false, error: READ_ONLY_MESSAGE });
    expect(store.dispatch(registerStockOperation, { values: carico(), operationKey: KEY })).toEqual({ ok: false, error: READ_ONLY_MESSAGE });
    expect(writer.rpc).not.toHaveBeenCalled();
    expect(writer.insert).not.toHaveBeenCalled();
  });

  it("scrittura confermata ma rilettura non riuscita: esito positivo, errore di aggiornamento segnalato", async () => {
    const { repo } = fakeServer();
    const store = await readyStore(repo);
    vi.mocked(repo.refresh).mockRejectedValueOnce(new Error("Lettura di «stock_operations» non riuscita"));
    const res = await store.dispatchRemote(registerStockOperation, { values: carico(), operationKey: KEY });
    expect(res.ok).toBe(true);
    expect(store.getState().refreshError).toContain("stock_operations");
  });

  it("modalità locale: equivale a dispatch (nessun server)", async () => {
    const store = new AppStore({ mode: "local", storage: () => null, autoRefresh: false });
    const res = await store.dispatchRemote(approveRequest, { id: "inesistente", quantities: {} });
    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.error).not.toBe(READ_ONLY_MESSAGE);
  });
});
