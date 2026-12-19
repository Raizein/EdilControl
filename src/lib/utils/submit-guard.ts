/**
 * Blocco dei reinvii di un modulo (doppio clic, Invio ripetuto).
 *
 * `react-hook-form` non impedisce un secondo invio e nella demo l'azione è sincrona: il primo invio finisce prima
 * che arrivi il secondo clic, ma la pagina non è ancora cambiata, quindi il secondo clic registrerebbe tutto di
 * nuovo (due richieste, due ordini…). Il blocco:
 * - lascia passare un invio alla volta;
 * - dopo `done()` (esito positivo, il modulo sta per chiudersi o cambiare pagina) ignora ogni altro clic;
 * - dopo un errore si riapre, così si può correggere e reinviare.
 */
export interface SubmitGuard {
  wrap<A extends unknown[]>(handler: (...args: A) => Promise<unknown> | unknown): (...args: A) => Promise<void>;
  done(): void;
  reset(): void;
}

export function createSubmitGuard(): SubmitGuard {
  let state: "idle" | "busy" | "done" = "idle";
  return {
    wrap(handler) {
      return async (...args) => {
        if (state !== "idle") {
          const event = args[0] as { preventDefault?: () => void } | undefined;
          event?.preventDefault?.();
          return;
        }
        state = "busy";
        try {
          await handler(...args);
        } finally {
          if (state === "busy") state = "idle";
        }
      };
    },
    done() {
      state = "done";
    },
    reset() {
      state = "idle";
    },
  };
}
