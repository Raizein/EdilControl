import { describe, expect, it, vi } from "vitest";
import { consumptionPayload } from "@/store/remote-commands";
import { ATTENTION_AFTER } from "@/store/outbox/outbox";
import type { NewOutboxEntry } from "@/store/outbox/types";
import { FakeServer, freshIndexedDb, makeOutbox, sharedLocks } from "./helpers/outbox-fakes";

const PRODUCT = "prod-cemento";
let n = 0;
const key = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function consumo(opts: { quantity?: number; userId?: string; operationKey?: string; at?: string } = {}): NewOutboxEntry {
  const operationKey = opts.operationKey ?? key();
  const values = { productId: PRODUCT, quantity: opts.quantity ?? 4, warehouseId: "wh-1", siteId: "site-1", note: "" };
  return {
    operationKey,
    userId: opts.userId ?? "user-a",
    command: "register_stock_movement",
    payload: { ...consumptionPayload(values, operationKey), client_recorded_at: opts.at ?? "2026-12-10T07:30:00.000Z" },
    action: "stock.consumption",
    input: { values, operationKey },
    summary: `Consumo · ${values.quantity} sacchi Cemento → Villa`,
    area: "magazzino",
    group: null,
    clientRecordedAt: opts.at ?? "2026-12-10T07:30:00.000Z",
  };
}

function reportSave(reportId: string): NewOutboxEntry {
  return {
    operationKey: key(),
    userId: "user-a",
    command: "save_daily_report",
    payload: { id: reportId },
    action: "reports.save",
    input: {},
    summary: "Rapportino · bozza",
    area: "rapportini",
    group: reportId,
    clientRecordedAt: "2026-12-10T07:30:00.000Z",
  };
}

function reportSubmit(reportId: string): NewOutboxEntry {
  const operationKey = key();
  return { ...reportSave(reportId), operationKey, command: "submit_daily_report", payload: { report_id: reportId, operation_key: operationKey }, action: "reports.submit", summary: "Invio rapportino" };
}

describe("Coda offline: invio e reinvio", () => {
  it("errore di rete: resta in coda; al reinvio passa una sola volta", async () => {
    const server = new FakeServer();
    const idb = freshIndexedDb();
    const outbox = makeOutbox(server, idb.storage());
    server.mode = "offline";
    const entry = await outbox.enqueue(consumo());
    const first = await outbox.sendNow(entry.operationKey);
    expect(first.status).toBe("queued");
    expect(outbox.getState().pending).toBe(1);
    expect(outbox.getState().entries[0].lastError).toMatch(/Connessione assente/);
    expect(server.movementCount()).toBe(0);

    server.mode = "online";
    await outbox.retryNow();
    await outbox.retryNow();
    expect(server.movementCount()).toBe(1);
    expect(outbox.getState().pending).toBe(0);
    // Ancora un giro: nessun invio, la coda è vuota.
    const calls = server.calls.length;
    await outbox.flush();
    expect(server.calls.length).toBe(calls);
  });

  it("401 / JWT scaduto: resta in coda e chiede un nuovo accesso; dopo l'accesso parte", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    server.mode = "auth";
    const entry = await outbox.enqueue(consumo());
    const res = await outbox.sendNow(entry.operationKey);
    expect(res.status).toBe("queued");
    expect(outbox.getState().authRequired).toBe(true);
    expect(outbox.getState().entries[0].status).toBe("in_attesa");
    server.mode = "online";
    await outbox.retryNow();
    expect(outbox.getState().authRequired).toBe(false);
    expect(outbox.getState().pending).toBe(0);
    expect(server.movementCount()).toBe(1);
  });

  it("«duplicato» (registrato ma risposta persa): tolta dalla coda senza un secondo movimento", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    server.next("lost-response");
    const entry = await outbox.enqueue(consumo());
    expect((await outbox.sendNow(entry.operationKey)).status).toBe("queued");
    expect(server.movementCount()).toBe(1); // il server l'aveva registrato
    const again = await outbox.sendNow(entry.operationKey);
    expect(again.status).toBe("confirmed");
    expect(server.movementCount()).toBe(1);
    expect(outbox.getState().entries).toHaveLength(0);
  });

  it("EC_GIACENZA: rifiutata, mai reinviata da sola; «correggi e rinvia» con la stessa chiave la fa passare", async () => {
    const server = new FakeServer();
    server.stock.set(PRODUCT, 3);
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    const entry = await outbox.enqueue(consumo({ quantity: 5 }));
    const res = await outbox.sendNow(entry.operationKey);
    expect(res.status).toBe("rejected");
    if (res.status === "rejected") expect(res.message).toMatch(/Giacenza insufficiente/);
    const rejected = outbox.getState().entries[0];
    expect(rejected.status).toBe("rifiutata");
    expect(rejected.lastErrorCode).toBe("EC_GIACENZA");
    expect(outbox.getState()).toMatchObject({ rejected: 1, pending: 0 });

    const calls = server.calls.length;
    await outbox.flush();
    await outbox.retryNow();
    expect(server.calls.length).toBe(calls);
    expect(outbox.getState().entries[0].status).toBe("rifiutata");

    // Correzione: stessa chiave, quantità giusta; la voce mantiene la posizione.
    await outbox.enqueue(consumo({ quantity: 2, operationKey: entry.operationKey }));
    expect(outbox.getState().entries[0]).toMatchObject({ status: "in_attesa", order: entry.order });
    expect((await outbox.sendNow(entry.operationKey)).status).toBe("confirmed");
    expect(server.movementCount()).toBe(1);
    expect(server.movements.values().next().value?.quantity).toBe(2);
  });

  it("annulla: solo una rifiutata (o che richiede attenzione), mai una in attesa", async () => {
    const server = new FakeServer();
    server.stock.set(PRODUCT, 0);
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    const bad = await outbox.enqueue(consumo());
    await outbox.sendNow(bad.operationKey);
    server.mode = "offline";
    const waiting = await outbox.enqueue(consumo({ quantity: 0.5 }));
    expect(await outbox.cancel(waiting.operationKey)).toBe(false);
    expect(await outbox.cancel(bad.operationKey)).toBe(true);
    expect(outbox.getState().entries.map((e) => e.operationKey)).toEqual([waiting.operationKey]);
  });

  it("ordine: partono nell'ordine di registrazione; un errore di rete su B ferma C", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    server.mode = "offline";
    const a = await outbox.enqueue(consumo());
    const b = await outbox.enqueue(consumo());
    const c = await outbox.enqueue(consumo());
    server.calls.length = 0;
    server.mode = "online";
    server.next("online", "offline");
    await outbox.retryNow();
    expect(server.calls.map((x) => x.key)).toEqual([a.operationKey, b.operationKey]);
    expect(outbox.getState().entries.map((e) => e.operationKey)).toEqual([b.operationKey, c.operationKey]);
    await outbox.retryNow();
    expect(server.calls.map((x) => x.key)).toEqual([a.operationKey, b.operationKey, b.operationKey, c.operationKey]);
    expect(server.movementCount()).toBe(3);
  });

  it("una rifiutata blocca solo le voci dello stesso rapportino, non le altre", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    server.mode = "offline";
    const submit = await outbox.enqueue(reportSubmit("report-1")); // il rapportino non esiste sul server → EC_DATI
    const blocked = await outbox.enqueue(reportSave("report-1"));
    const other = await outbox.enqueue(consumo());
    server.mode = "online";
    await outbox.retryNow();
    const st = outbox.getState();
    expect(st.entries.find((e) => e.operationKey === submit.operationKey)?.status).toBe("rifiutata");
    expect(st.entries.find((e) => e.operationKey === blocked.operationKey)?.status).toBe("in_attesa");
    expect(server.calls.some((x) => x.key === blocked.operationKey || x.key === "report-1" && x.name === "save_daily_report")).toBe(false);
    expect(st.entries.some((e) => e.operationKey === other.operationKey)).toBe(false);
    expect(server.movementCount()).toBe(1);
  });

  it("errore sconosciuto: resta in coda; dopo 5 tentativi «richiede attenzione», mai scartata, e passa quando il server risponde", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage());
    server.mode = "unknown";
    const entry = await outbox.enqueue(consumo());
    for (let i = 1; i < ATTENTION_AFTER; i++) {
      await outbox.retryNow();
      expect(outbox.getState().entries[0].status).toBe("in_attesa");
    }
    await outbox.retryNow();
    const e = outbox.getState().entries[0];
    expect(e).toMatchObject({ status: "attenzione", unknownFailures: ATTENTION_AFTER });
    expect(e.lastError).toMatch(/Could not find the function/);
    expect(outbox.getState()).toMatchObject({ pending: 1, attention: 1, rejected: 0 });
    // Altri tentativi: resta in coda (non viene scartata).
    await outbox.retryNow();
    await outbox.retryNow();
    expect(outbox.getState().entries).toHaveLength(1);
    server.mode = "online";
    await outbox.retryNow();
    expect(outbox.getState().entries).toHaveLength(0);
    expect(server.movements.has(`consumo:${entry.operationKey}`)).toBe(true);
  });

  it("archiviazione persistente negata: segnalata", async () => {
    const server = new FakeServer();
    const outbox = makeOutbox(server, freshIndexedDb().storage(), { persist: async () => false });
    await outbox.enqueue(consumo());
    await vi.waitFor(() => expect(outbox.getState().persistDenied).toBe(true));
  });
});

describe("Coda offline: schede e utenti", () => {
  it("due schede sullo stesso archivio: ogni voce inviata una sola volta, mai due invii insieme", async () => {
    const server = new FakeServer();
    server.delayMs = 5;
    const idb = freshIndexedDb();
    const locks = sharedLocks();
    const tab1 = makeOutbox(server, idb.storage(), { locks });
    const tab2 = makeOutbox(server, idb.storage(), { locks });
    server.mode = "offline";
    for (let i = 0; i < 4; i++) await (i % 2 ? tab1 : tab2).enqueue(consumo());
    server.calls.length = 0;
    server.mode = "online";
    await Promise.all([tab1.retryNow(), tab2.retryNow(), tab1.flush(), tab2.flush()]);
    expect(server.calls).toHaveLength(4);
    expect(new Set(server.calls.map((c) => c.key)).size).toBe(4);
    expect(server.movementCount()).toBe(4);
    expect(locks.maxConcurrent).toBe(1);
    await tab1.reload();
    await tab2.reload();
    expect(tab1.getState().entries).toHaveLength(0);
    expect(tab2.getState().entries).toHaveLength(0);
  });

  it("la coda di un utente la invia solo la sua sessione; uscire non la cancella", async () => {
    const server = new FakeServer();
    const idb = freshIndexedDb();
    const a = makeOutbox(server, idb.storage(), { userId: "user-a" });
    server.mode = "offline";
    await a.enqueue(consumo({ userId: "user-a" }));
    a.stop(); // uscita dall'account
    server.mode = "online";
    const b = makeOutbox(server, idb.storage(), { userId: "user-b" });
    await b.start();
    expect(server.movementCount()).toBe(0);
    expect(b.getState().entries).toHaveLength(0);
    await expect(b.enqueue(consumo({ userId: "user-a" }))).rejects.toThrow();
    const a2 = makeOutbox(server, idb.storage(), { userId: "user-a" });
    await a2.start(); // nuovo accesso dello stesso utente: la coda parte
    expect(server.movementCount()).toBe(1);
    expect(a2.getState().entries).toHaveLength(0);
  });
});

describe("Consumo offline (prova richiesta)", () => {
  it("registrato senza campo, riconnessione: un solo movimento, anche con reinvio doppio, con l'ora del telefono", async () => {
    const server = new FakeServer();
    const idb = freshIndexedDb();
    const recordedAt = "2026-12-10T06:45:00.000Z";
    // Telefono in modalità aereo: si registra il consumo.
    const phone = makeOutbox(server, idb.storage());
    server.mode = "offline";
    const entry = await phone.enqueue(consumo({ at: recordedAt }));
    expect((await phone.sendNow(entry.operationKey)).status).toBe("queued");
    // L'app si chiude e si riapre: la coda è ancora lì.
    phone.stop();
    const reopened = makeOutbox(server, idb.storage());
    // Rete di nuovo presente, ma la prima risposta si perde: il server registra, il telefono non lo sa.
    server.mode = "online";
    server.next("lost-response");
    await reopened.start();
    expect(reopened.getState().pending).toBe(1);
    expect(server.movementCount()).toBe(1);
    // Reinvio (evento online) e un secondo reinvio simultaneo: «duplicato», nessun altro movimento.
    await Promise.all([reopened.retryNow(), reopened.flush()]);
    expect(reopened.getState().entries).toHaveLength(0);
    expect(server.movementCount()).toBe(1);
    const mov = server.movements.get(`consumo:${entry.operationKey}`)!;
    expect(mov.client_recorded_at).toBe(recordedAt);
    expect(server.calls.filter((c) => c.key === entry.operationKey).length).toBeGreaterThanOrEqual(2);
  });
});
