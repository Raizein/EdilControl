/**
 * Testi del modale «Elimina ubicazione»: singolare e plurale, avviso sulle sotto-ubicazioni, pulsante finale.
 * Funzioni pure, così si provano senza schermo.
 */

/** «1 sotto-ubicazione» / «3 sotto-ubicazioni». */
export function subLocationsText(n: number): string {
  return n === 1 ? "1 sotto-ubicazione" : `${n} sotto-ubicazioni`;
}

/** «Elimina ubicazione» se N = 0, altrimenti «Elimina ubicazione e N sotto-ubicazioni» (singolare con 1). */
export function deleteButtonLabel(n: number): string {
  return n > 0 ? `Elimina ubicazione e ${subLocationsText(n)}` : "Elimina ubicazione";
}

/** Titolo e dettaglio dell'avviso (con i nomi se sono al massimo 3, altrimenti con il numero); `null` se N = 0. */
export function branchWarning(names: string[], selectedName: string): { title: string; detail: string } | null {
  const n = names.length;
  if (n === 0) return null;
  const detail = `L'eliminazione riguarda ${selectedName} e ${n === 1 ? "la sua sotto-ubicazione" : "tutte le sue sotto-ubicazioni"}.`;
  if (n <= 3) {
    const list = n === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names[n - 1]}`;
    return { title: n === 1 ? `Verrà eliminata anche la sotto-ubicazione ${list}.` : `Verranno eliminate anche le sotto-ubicazioni ${list}.`, detail };
  }
  return { title: `Verranno eliminate anche ${n} sotto-ubicazioni.`, detail };
}

/** «articolo collegato» / «articoli collegati». */
export function linkedArticlesLabel(n: number): string {
  return n === 1 ? "articolo collegato" : "articoli collegati";
}

/** «articolo con giacenza» / «articoli con giacenza». */
export function stockedArticlesLabel(n: number): string {
  return n === 1 ? "articolo con giacenza" : "articoli con giacenza";
}

/** «1 articolo» / «3 articoli». */
export function articlesText(n: number): string {
  return n === 1 ? "1 articolo" : `${n} articoli`;
}
