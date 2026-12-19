import { describe, expect, it } from "vitest";
import { createSubmitGuard } from "@/lib/utils/submit-guard";

/**
 * Doppio clic su «Invia richiesta», «Crea ordine in bozza», «Crea cantiere»…: il secondo clic arriva quando il
 * primo invio è già finito (l'azione demo è sincrona) ma prima che la pagina cambi. Il blocco deve ignorarlo.
 */
describe("createSubmitGuard", () => {
  it("esegue un solo invio con due clic ravvicinati", async () => {
    const guard = createSubmitGuard();
    let calls = 0;
    const submit = guard.wrap(async () => {
      calls += 1;
      await Promise.resolve();
    });
    await Promise.all([submit(), submit()]);
    expect(calls).toBe(1);
  });

  it("dopo un esito positivo ignora i clic successivi", async () => {
    const guard = createSubmitGuard();
    let calls = 0;
    const submit = guard.wrap(async () => {
      calls += 1;
      guard.done();
    });
    await submit();
    await submit();
    expect(calls).toBe(1);
  });

  it("dopo un errore permette di correggere e reinviare", async () => {
    const guard = createSubmitGuard();
    let calls = 0;
    const submit = guard.wrap(async () => {
      calls += 1;
    });
    await submit();
    await submit();
    expect(calls).toBe(2);
  });

  it("si sblocca anche se l'invio lancia un'eccezione", async () => {
    const guard = createSubmitGuard();
    let calls = 0;
    const submit = guard.wrap(async () => {
      calls += 1;
      throw new Error("rete");
    });
    await expect(submit()).rejects.toThrow("rete");
    await expect(submit()).rejects.toThrow("rete");
    expect(calls).toBe(2);
  });

  it("annulla l'invio nativo del modulo quando ignora il clic", async () => {
    const guard = createSubmitGuard();
    guard.done();
    let prevented = false;
    await guard.wrap(async (event: { preventDefault: () => void }) => void event)({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
  });
});
