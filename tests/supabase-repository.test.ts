import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDemoDatabase } from "@/lib/seed/demo-seed";
import { FULL_TABLES, PAGE_SIZE, SupabaseDataRepository, SupabaseLoadError, SupabaseWriter } from "@/repositories/supabase/supabase-repository";
import { NETWORK_ERROR, RemoteWriteError } from "@/repositories/supabase/server-errors";
import type { CostRows, ReadRows } from "@/repositories/supabase/mappers";
import type { Database } from "@/types/database";
import { seedToReadRows } from "./helpers/supabase-rows";
import { employeeName, userName } from "@/lib/domain/core";

type Row = Record<string, unknown>;

interface Call {
  source: string;
  columns?: string;
  filters: string[];
  range?: [number, number];
}

/**
 * Client Supabase finto: tabelle e funzioni in memoria, con i soli metodi usati dal repository
 * (`select`, `gt`, `or`, `order`, `range`). Registra ogni lettura.
 */
function fakeClient(data: { tables: Record<string, Row[]>; rpc: Record<string, (args: Row) => Row[]>; failOn?: string; failCode?: string }) {
  const calls: Call[] = [];
  const builder = (source: string, rows: () => Row[], columns?: string) => {
    const call: Call = { source, columns, filters: [] };
    const preds: ((r: Row) => boolean)[] = [];
    const orders: string[] = [];
    const b = {
      gt(col: string, v: number) {
        call.filters.push(`${col}>${v}`);
        preds.push((r) => Number(r[col]) > v);
        return b;
      },
      or(filter: string) {
        call.filters.push(`or(${filter})`);
        const m = /^created_at\.gt\.("[^"]+"),and\(created_at\.eq\.("[^"]+"),id\.gt\.([^)]+)\)$/.exec(filter);
        if (!m) throw new Error(`filtro non supportato: ${filter}`);
        const at = Date.parse(JSON.parse(m[1]) as string);
        preds.push((r) => Date.parse(r.created_at as string) > at || (Date.parse(r.created_at as string) === at && String(r.id) > m[3]));
        return b;
      },
      order(col: string) {
        orders.push(col);
        return b;
      },
      range(from: number, to: number) {
        call.range = [from, to];
        calls.push(call);
        if (data.failOn === source) return Promise.resolve({ data: null, error: { message: "permission denied for table " + source, code: data.failCode } });
        let list = rows().filter((r) => preds.every((p) => p(r)));
        list = [...list].sort((a, z) => {
          for (const c of orders) {
            if (a[c] === z[c]) continue;
            return String(a[c]).localeCompare(String(z[c]), undefined, { numeric: true });
          }
          return 0;
        });
        return Promise.resolve({ data: list.slice(from, to + 1), error: null });
      },
    };
    return b;
  };
  const client = {
    from: (table: string) => ({ select: (columns: string) => builder(table, () => data.tables[table] ?? [], columns) }),
    rpc: (name: string, args: Row = {}) => builder(`rpc:${name}`, () => data.rpc[name]?.(args) ?? []),
  };
  return { client: client as unknown as SupabaseClient<Database>, calls };
}

function dataset() {
  const { rows, costs } = seedToReadRows(createDemoDatabase(new Date("2026-12-10T09:00:00.000Z")));
  const tables = rows as unknown as Record<string, Row[]>;
  const rpc = (c: CostRows) => ({
    stock_levels: () => [{ product_id: (tables.products[0].id as string), warehouse_id: tables.warehouses[0].id as string, quantity: 7 }],
    product_costs: () => c.products as unknown as Row[],
    employee_costs: () => c.employees as unknown as Row[],
    site_financials: () => c.sites as unknown as Row[],
    people_directory: () => [
      ...tables.profiles.map((p) => ({ profile_id: p.id, employee_id: p.employee_id, display_name: p.full_name, role: p.role })),
      ...tables.employees
        .filter((e) => !tables.profiles.some((p) => p.employee_id === e.id))
        .map((e) => ({ profile_id: null, employee_id: e.id, display_name: `${e.first_name} ${e.last_name}`, role: null })),
    ],
    equipment_costs: () => c.equipment as unknown as Row[],
    movement_costs: (args: Row) => c.movements.filter((m) => Number(m.seq) > Number(args.p_after_seq ?? 0)) as unknown as Row[],
  });
  return { rows: rows as ReadRows, tables, costs, rpc: rpc(costs) };
}

describe("SupabaseDataRepository: lettura", () => {
  it("legge oltre le 1000 righe con la paginazione (range) e solo con colonne esplicite", async () => {
    const d = dataset();
    const base = d.tables.stock_movements[0];
    d.tables.stock_movements = Array.from({ length: 2500 }, (_, i) => ({ ...base, id: `m-${i}`, seq: i + 1 }));
    const { client, calls } = fakeClient({ tables: d.tables, rpc: d.rpc });
    const res = await new SupabaseDataRepository(client, "capocantiere").load();
    if (res.status !== "ok") throw new Error("lettura non riuscita");
    expect(res.db.movements).toHaveLength(2500);
    expect(calls.filter((c) => c.source === "stock_movements").map((c) => c.range)).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, 2 * PAGE_SIZE - 1],
      [2 * PAGE_SIZE, 3 * PAGE_SIZE - 1],
    ]);
    for (const c of calls.filter((x) => x.columns !== undefined)) expect(c.columns).not.toContain("*");
    // Giacenze dal server; nessuna funzione dei costi per chi non è titolare.
    expect(res.db.stockLevels).toEqual([{ productId: d.tables.products[0].id, warehouseId: d.tables.warehouses[0].id, quantity: 7 }]);
    expect(calls.some((c) => c.source.endsWith("_costs") || c.source === "rpc:site_financials")).toBe(false);
    expect(res.db.products.every((p) => p.unitCost === null)).toBe(true);
    expect(res.db.sites.every((s) => s.budget === null && s.contractValue === null)).toBe(true);
    expect(res.db.equipment.every((e) => e.dailyCost === null)).toBe(true);
  });

  it("il titolare legge i costi con le funzioni riservate", async () => {
    const d = dataset();
    const { client } = fakeClient({ tables: d.tables, rpc: d.rpc });
    const res = await new SupabaseDataRepository(client, "admin").load();
    if (res.status !== "ok") throw new Error("lettura non riuscita");
    expect(res.db.products.every((p) => typeof p.unitCost === "number")).toBe(true);
    expect(res.db.movements.every((m) => typeof m.unitCost === "number")).toBe(true);
    expect(res.db.employees.every((e) => typeof e.hourlyCost === "number")).toBe(true);
    expect(res.db.sites.every((s) => typeof s.budget === "number")).toBe(true);
    expect(res.db.equipment.every((e) => typeof e.dailyCost === "number")).toBe(true);
  });

  it("titolare: dopo una modifica ai cantieri rilegge anche site_financials", async () => {
    const d = dataset();
    const fake = fakeClient({ tables: d.tables, rpc: d.rpc });
    const repo = new SupabaseDataRepository(fake.client, "admin");
    await repo.load();
    fake.calls.length = 0;
    d.costs.sites[0] = { ...d.costs.sites[0], budget: 123456 };
    const db = await repo.refresh("rapido", ["sites"]);
    expect(fake.calls.some((c) => c.source === "rpc:site_financials")).toBe(true);
    expect(fake.calls.some((c) => c.source === "rpc:equipment_costs")).toBe(false);
    expect(db.sites.find((s) => s.id === d.costs.sites[0].site_id)?.budget).toBe(123456);
  });

  it("0010: chi non è titolare legge solo il proprio profilo, i nomi degli altri arrivano da people_directory", async () => {
    const d = dataset();
    const own = d.tables.profiles.find((p) => p.role === "operaio")!;
    const all = d.tables.profiles;
    const tables = { ...d.tables, profiles: [own] };
    const { client, calls } = fakeClient({ tables, rpc: { ...d.rpc, people_directory: () => d.rpc.people_directory() } });
    const res = await new SupabaseDataRepository(client, "operaio").load();
    if (res.status !== "ok") throw new Error("lettura non riuscita");
    expect(calls.some((c) => c.source === "rpc:people_directory")).toBe(true);
    expect(res.db.users).toHaveLength(1);
    const admin = all.find((p) => p.role === "admin")!;
    expect(userName(res.db, admin.id as string)).toBe(admin.full_name);
    // Dipendente senza account e non leggibile da `employees` (qui tolto): nome dall'elenco.
    const noAccount = d.tables.employees.find((e) => !all.some((p) => p.employee_id === e.id))!;
    const db = { ...res.db, employees: [] };
    expect(employeeName(db, noAccount.id as string)).toBe(`${noAccount.first_name} ${noAccount.last_name}`);
    // Solo nomi e ruoli: nessuna email o telefono nell'elenco.
    for (const p of res.db.people ?? []) expect(Object.keys(p).sort()).toEqual(["displayName", "employeeId", "profileId", "role"]);
  });

  it("0010 non applicata (PGRST202): lettura riuscita senza elenco dei nomi e avviso in console", async () => {
    const d = dataset();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { client } = fakeClient({ tables: d.tables, rpc: d.rpc, failOn: "rpc:people_directory", failCode: "PGRST202" });
      const res = await new SupabaseDataRepository(client, "capocantiere").load();
      if (res.status !== "ok") throw new Error("lettura non riuscita");
      expect(res.db.people).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(/people_directory.*PGRST202/);
    } finally {
      warn.mockRestore();
    }
  });

  it("people_directory: un errore diverso da PGRST202 fa fallire la lettura", async () => {
    const d = dataset();
    const { client } = fakeClient({ tables: d.tables, rpc: d.rpc, failOn: "rpc:people_directory", failCode: "42501" });
    await expect(new SupabaseDataRepository(client, "capocantiere").load()).rejects.toBeInstanceOf(SupabaseLoadError);
  });

  it("un errore su una tabella fa fallire la lettura (mai dati parziali)", async () => {
    const d = dataset();
    const { client } = fakeClient({ tables: d.tables, rpc: d.rpc, failOn: "daily_reports" });
    await expect(new SupabaseDataRepository(client, "admin").load()).rejects.toBeInstanceOf(SupabaseLoadError);
  });
});

describe("SupabaseDataRepository: aggiornamento", () => {
  async function loaded() {
    const d = dataset();
    const fake = fakeClient({ tables: d.tables, rpc: d.rpc });
    const repo = new SupabaseDataRepository(fake.client, "admin");
    await repo.load();
    fake.calls.length = 0;
    return { d, repo, calls: fake.calls };
  }

  it("rapido: movimenti, audit e notifiche solo nuovi; giacenze; nessuna rilettura completa", async () => {
    const { d, repo, calls } = await loaded();
    const lastSeq = d.tables.stock_movements.length;
    const lastAudit = d.tables.audit_logs.length;
    d.tables.stock_movements.push({ ...d.tables.stock_movements[0], id: "nuovo-movimento", seq: lastSeq + 1 });
    d.tables.audit_logs.push({ ...d.tables.audit_logs[0], id: lastAudit + 1, summary: "nuova voce" });
    d.costs.movements.push({ movement_id: "nuovo-movimento", seq: lastSeq + 1, unit_cost: 4 });

    const db = await repo.refresh("rapido");

    expect(calls.find((c) => c.source === "stock_movements")?.filters).toEqual([`seq>${lastSeq}`]);
    expect(calls.find((c) => c.source === "rpc:movement_costs")).toBeDefined();
    expect(calls.some((c) => c.source === "rpc:stock_levels")).toBe(true);
    // Nessuna tabella "completa" riletta nel giro rapido.
    for (const t of FULL_TABLES) expect(calls.some((c) => c.source === t), t).toBe(false);
    expect(db.movements.find((m) => m.id === "nuovo-movimento")?.unitCost).toBe(4);
    expect(db.movements).toHaveLength(lastSeq + 1);
    expect(db.auditLogs).toHaveLength(lastAudit + 1);
  });

  it("dopo una scrittura: rapido più le sole tabelle del comando (e i costi degli articoli per il titolare)", async () => {
    const { d, repo, calls } = await loaded();
    d.tables.products[0] = { ...d.tables.products[0], name: "Nome aggiornato dal server" };
    const db = await repo.refresh("rapido", ["products", "stock_movements"]);
    expect(calls.filter((c) => c.source === "products")).toHaveLength(1);
    expect(calls.some((c) => c.source === "rpc:product_costs")).toBe(true);
    for (const t of FULL_TABLES.filter((x) => x !== "products")) expect(calls.some((c) => c.source === t), t).toBe(false);
    // Le tabelle incrementali restano incrementali anche se indicate.
    expect(calls.filter((c) => c.source === "stock_movements").every((c) => c.filters.length === 1)).toBe(true);
    expect(db.products.find((p) => p.id === d.tables.products[0].id)?.name).toBe("Nome aggiornato dal server");
  });

  it("il refresh non rilegge audit_logs per intero (né nel giro rapido né in quello completo)", async () => {
    const { d, repo, calls } = await loaded();
    const lastAudit = d.tables.audit_logs.length;
    await repo.refresh("rapido");
    await repo.refresh("completo");
    const audit = calls.filter((c) => c.source === "audit_logs");
    expect(audit.length).toBe(2);
    for (const c of audit) expect(c.filters).toEqual([`id>${lastAudit}`]);
    // Anche le notifiche: solo quelle successive all'ultima letta.
    const notif = calls.filter((c) => c.source === "notifications");
    expect(notif.length).toBe(2);
    for (const c of notif) expect(c.filters[0]).toMatch(/^or\(created_at\.gt\./);
  });

  it("completo: rilegge per intero anagrafiche e documenti; i movimenti restano incrementali", async () => {
    const { d, repo, calls } = await loaded();
    d.tables.sites[0] = { ...d.tables.sites[0], name: "Cantiere rinominato" };
    const db = await repo.refresh("completo");
    for (const t of FULL_TABLES) expect(calls.some((c) => c.source === t && c.filters.length === 0), t).toBe(true);
    expect(calls.filter((c) => c.source === "stock_movements").every((c) => c.filters.length === 1)).toBe(true);
    expect(db.sites.find((s) => s.id === d.tables.sites[0].id)?.name).toBe("Cantiere rinominato");
  });

  it("se cambiano i cantieri visibili, movimenti e notifiche si rileggono per intero", async () => {
    const { d, repo, calls } = await loaded();
    d.tables.sites = d.tables.sites.slice(1);
    await repo.refresh("completo");
    expect(calls.filter((c) => c.source === "stock_movements").every((c) => c.filters.length === 0)).toBe(true);
    expect(calls.filter((c) => c.source === "notifications").every((c) => c.filters.length === 0)).toBe(true);
    // L'audit resta incrementale anche in questo caso.
    expect(calls.filter((c) => c.source === "audit_logs").every((c) => c.filters.length === 1)).toBe(true);
  });

  it("un errore durante l'aggiornamento lascia valido lo stato precedente", async () => {
    const { d, repo } = await loaded();
    const before = d.tables.stock_movements.length;
    d.tables.stock_movements.push({ ...d.tables.stock_movements[0], id: "x", seq: before + 1 });
    // Il prossimo aggiornamento fallisce sulle giacenze.
    d.rpc.stock_levels = () => {
      throw new Error("rete assente");
    };
    await expect(repo.refresh("rapido")).rejects.toThrow();
    d.rpc.stock_levels = () => [];
    const db = await repo.refresh("rapido");
    expect(db.movements).toHaveLength(before + 1);
  });
});

describe("SupabaseWriter", () => {
  const fake = (result: () => Promise<{ data: unknown; error: { message: string; code?: string } | null }>) => {
    const calls: { kind: string; args: unknown[] }[] = [];
    const client = {
      // Le RPC di scrittura hanno un timeout (`abortSignal`): la richiesta parte da lì.
      rpc: (...args: unknown[]) => {
        calls.push({ kind: "rpc", args });
        return { abortSignal: (signal: unknown) => (calls.push({ kind: "abortSignal", args: [signal] }), result()) };
      },
      from: (table: string) => ({
        insert: (row: unknown) => {
          calls.push({ kind: "insert", args: [table, row] });
          return result();
        },
        update: (patch: unknown) => ({
          eq: (col: string, id: string) => {
            calls.push({ kind: "update", args: [table, patch, col, id] });
            return result();
          },
        }),
      }),
    };
    return { writer: new SupabaseWriter(client as unknown as SupabaseClient<Database>), calls };
  };

  it("errore EC_* del server: RemoteWriteError «server» con il messaggio in italiano", async () => {
    const { writer } = fake(async () => ({ data: null, error: { message: "EC_STATO: il rapportino è già stato inviato", code: "P0001" } }));
    const err = await writer.rpc("save_daily_report", { p: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RemoteWriteError);
    expect((err as RemoteWriteError).kind).toBe("server");
    expect((err as RemoteWriteError).message).toBe("Il rapportino è già stato inviato.");
  });

  it("richiesta senza risposta: RemoteWriteError «network»", async () => {
    const thrown = fake(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await thrown.writer.rpc("x", {}).catch((e: RemoteWriteError) => e.kind)).toBe("network");
    const reported = fake(async () => ({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } }));
    expect(await reported.writer.insert("products", { id: "p" }).catch((e: RemoteWriteError) => e.message)).toBe(NETWORK_ERROR);
  });

  it("update per id; insert senza chiedere la riga indietro", async () => {
    const { writer, calls } = fake(async () => ({ data: null, error: null }));
    await writer.insert("products", { id: "p1", sku: "X" });
    await writer.update("products", "p1", { active: false });
    expect(calls).toEqual([
      { kind: "insert", args: ["products", { id: "p1", sku: "X" }] },
      { kind: "update", args: ["products", { active: false }, "id", "p1"] },
    ]);
  });
});
