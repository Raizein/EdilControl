"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccessDenied, NotFoundState } from "@/components/shared/misc";
import { jobRefText } from "./form-fields";
import { ddtList, formatDocDate, paginateLines, unitLabel } from "@/features/ddt/format";
import { fileUrl } from "@/features/ddt/files";
import { useAppState, useDb, usePermission } from "@/store/hooks";
import type { DdtDocument, DdtLine, Organization } from "@/types/domain";

/*
 * Stampa del DDT: riproduce il modello aziendale (Word, pagina singola A4).
 * Misure dal modello: margini 576 twip = 10,2 mm; Arial; blu #2B6CB0; testi #1A202C / #2D3748 / #4A5568 / #718096;
 * bordi #CBD5E0 0,5 pt; fondi #F7FAFC (riquadri) e #EBF8FF (numero e data); colonne della tabella
 * 14,8 % · 62,3 % · 12,1 % · 10,8 %. Corpi in pt come nel modello. Peso e luogo di destinazione non si stampano.
 */
const CSS = `
.ddtp-wrap { overflow-x: auto; }
.ddtp-page { width: 210mm; height: 297mm; padding: 10.2mm; box-sizing: border-box; background: #fff; color: #1A202C;
  font-family: Arial, "Liberation Sans", Helvetica, sans-serif; font-size: 8.5pt; line-height: 1.25; display: flex; flex-direction: column; gap: 3mm;
  margin: 0 auto 6mm; box-shadow: 0 1px 4px rgba(0,0,0,.15); position: relative; overflow: hidden; }
.ddtp-head { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; align-items: stretch; }
.ddtp-company { border: 0.5pt solid #CBD5E0; background: #F7FAFC; padding: 2.5mm 3mm; display: flex; gap: 3mm; align-items: center; justify-content: space-between; min-height: 36mm; }
.ddtp-company img { width: 34mm; height: 27mm; object-fit: contain; flex: none; }
.ddtp-company p { margin: 0; color: #4A5568; font-size: 8pt; }
.ddtp-company .ddtp-name { color: #1A202C; font-weight: 700; font-size: 9.5pt; margin-bottom: 1mm; }
.ddtp-title { text-align: right; display: flex; flex-direction: column; justify-content: space-between; }
.ddtp-title h1 { margin: 0; color: #2B6CB0; font-size: 18pt; font-weight: 700; letter-spacing: .5pt; }
.ddtp-title .ddtp-sub { margin: 0.5mm 0 2mm; color: #718096; font-size: 7.5pt; font-style: italic; line-height: 1.35; }
.ddtp-numbox { display: grid; grid-template-columns: 1fr 1fr; border: 0.5pt solid #CBD5E0; }
.ddtp-numbox > div { text-align: center; }
.ddtp-numbox > div + div { border-left: 0.5pt solid #CBD5E0; }
.ddtp-numbox .ddtp-lbl { background: #EBF8FF; border-bottom: 0.5pt solid #CBD5E0; color: #2B6CB0; font-size: 8pt; font-weight: 700; display: block; padding: 1.4mm 2mm; }
.ddtp-numbox .ddtp-num { font-size: 14pt; font-weight: 700; color: #1A202C; display: block; padding: 1.5mm 2mm 2.5mm; }
.ddtp-numbox .ddtp-date { font-size: 9.5pt; font-weight: 700; color: #1A202C; display: block; padding: 2mm 2mm 3mm; }
.ddtp-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
.ddtp-box { border: 0.5pt solid #CBD5E0; background: #F7FAFC; padding: 2mm 3mm; }
.ddtp-box h2 { margin: 0 0 1.2mm; color: #4A5568; font-size: 8.5pt; font-weight: 700; }
.ddtp-box { min-height: 22mm; }
.ddtp-box p { margin: 0 0 0.8mm; font-size: 8.5pt; color: #1A202C; font-weight: 700; }
.ddtp-box .ddtp-k { color: #718096; font-size: 8pt; font-weight: 400; }
.ddtp-notes { border: 0.5pt solid #CBD5E0; background: #F7FAFC; display: flex; flex-direction: column; }
.ddtp-notes .ddtp-text { white-space: pre-line; color: #4A5568; font-size: 8pt; font-weight: 700; padding: 2mm 3mm; min-height: 13mm; }
.ddtp-notes .ddtp-job { color: #4A5568; font-size: 8pt; font-weight: 700; padding: 1.6mm 3mm; border-top: 0.5pt solid #CBD5E0; }
.ddtp-notes .ddtp-job span { font-weight: 400; color: #2D3748; }
.ddtp-lines { width: 87.5%; margin: 0 auto; border-collapse: collapse; table-layout: fixed; }
.ddtp-lines th { background: #2B6CB0; color: #fff; font-size: 8.5pt; font-weight: 700; padding: 1.4mm 2mm; text-align: left; height: 5.8mm; border: 0.5pt solid #CBD5E0; }
.ddtp-lines th.ddtp-c, .ddtp-lines td.ddtp-c { text-align: center; }
.ddtp-lines td { border: 0.5pt solid #CBD5E0; padding: 0 2mm; height: 6.6mm; font-size: 8.5pt; color: #1A202C; text-align: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ddtp-transport { display: grid; grid-template-columns: 1fr 1fr; border: 0.5pt solid #CBD5E0; }
.ddtp-transport > div { padding: 1.4mm 3mm; min-height: 10mm; background: #F7FAFC; border-bottom: 0.5pt solid #CBD5E0; }
.ddtp-transport > div:nth-child(odd) { border-right: 0.5pt solid #CBD5E0; }
.ddtp-transport > div:nth-last-child(-n+2) { border-bottom: 0; }
.ddtp-transport .ddtp-lbl, .ddtp-foot .ddtp-lbl { display: block; color: #4A5568; font-size: 7.5pt; font-weight: 700; margin-bottom: 0.8mm; }
.ddtp-transport .ddtp-val { color: #2D3748; font-size: 8.5pt; }
.ddtp-foot { display: grid; grid-template-columns: 1fr 1fr 1fr; border: 0.5pt solid #CBD5E0; }
.ddtp-foot > div { padding: 1.6mm 3mm; min-height: 20mm; }
.ddtp-foot > div + div { border-left: 0.5pt solid #CBD5E0; }
.ddtp-foot .ddtp-dots { color: #718096; font-size: 8pt; margin-top: 7mm; letter-spacing: 0.5pt; overflow: hidden; white-space: nowrap; }
.ddtp-foot .ddtp-line { color: #4A5568; font-size: 7.5pt; font-weight: 700; margin-top: 2.2mm; }
.ddtp-foot .ddtp-line span { font-weight: 400; color: #2D3748; font-size: 8.5pt; }
.ddtp-cont { color: #718096; font-size: 7.5pt; font-style: italic; text-align: right; margin-top: auto; }
.ddtp-stamp { position: absolute; top: 120mm; left: 0; right: 0; text-align: center; transform: rotate(-24deg); font-size: 46pt; font-weight: 700;
  color: rgba(197, 48, 48, .16); pointer-events: none; letter-spacing: 4pt; }
@page { size: A4; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  .ddtp-wrap { overflow: visible; }
  .ddtp-page { margin: 0; box-shadow: none; break-after: page; page-break-after: always; }
  .ddtp-page:last-child { break-after: auto; page-break-after: auto; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

function CompanyBox({ org, logo }: { org: Organization; logo: string | null }) {
  const legal = org.legalAddress?.trim() || [org.address, org.city].filter(Boolean).join(", ");
  return (
    <div className="ddtp-company">
      <div>
        {!logo && <p className="ddtp-name">{org.legalName?.trim() || org.name}</p>}
        {legal && <p>Sede Legale: {legal}</p>}
        {org.operatingAddress?.trim() && <p>Sede Operativa: {org.operatingAddress}</p>}
        {org.phone && <p>tel. {org.phone}</p>}
        {org.email && <p>{org.email}</p>}
        {logo && org.vatNumber && <p>P.IVA {org.vatNumber}</p>}
      </div>
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element -- URL firmato a scadenza breve: niente ottimizzazione di Next.
        <img src={logo} alt="" />
      )}
    </div>
  );
}

function Header({ d, org, logo, page, pages }: { d: DdtDocument; org: Organization; logo: string | null; page: number; pages: number }) {
  return (
    <div className="ddtp-head">
      <CompanyBox org={org} logo={logo} />
      <div className="ddtp-title">
        <div>
          <h1>D.D.T.</h1>
          <p className="ddtp-sub">Documento di Trasporto<br />(D.P.R. 14 Agosto 1996, n. 472){pages > 1 ? <><br />Pag. {page} di {pages}</> : null}</p>
        </div>
        <div className="ddtp-numbox">
          <div>
            <span className="ddtp-lbl">Numero Documento</span>
            <span className="ddtp-num">{d.number ?? "—"}</span>
          </div>
          <div>
            <span className="ddtp-lbl">Data Emissione</span>
            <span className="ddtp-date">{formatDocDate(d.docDate)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function LinesTable({ lines, filler }: { lines: DdtLine[]; filler: number }) {
  return (
    <table className="ddtp-lines">
      <colgroup>
        <col style={{ width: "14.8%" }} />
        <col style={{ width: "62.3%" }} />
        <col style={{ width: "12.1%" }} />
        <col style={{ width: "10.8%" }} />
      </colgroup>
      <thead>
        <tr>
          <th>Cod. Articolo</th>
          <th>Descrizione dei Beni / Merci</th>
          <th className="ddtp-c">Quantità</th>
          <th className="ddtp-c">U.M.</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id}>
            <td>{l.code}</td>
            <td title={l.description}>{l.description}</td>
            <td className="ddtp-c">{String(l.quantity).replace(".", ",")}</td>
            <td className="ddtp-c">{unitLabel(l.unit)}</td>
          </tr>
        ))}
        {Array.from({ length: filler }, (_, i) => (
          <tr key={`vuota-${i}`} aria-hidden>
            <td />
            <td />
            <td />
            <td />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Pagine del DDT pronte per la stampa (usate anche dai test di resa). */
export function DdtSheet({ d, org, logo, job }: { d: DdtDocument; org: Organization; logo: string | null; job: string }) {
  const pages = paginateLines(d.lines);
  const stamp = d.status === "annullato" ? "ANNULLATO" : d.status === "bozza" ? "BOZZA" : null;
  return (
    <div className="ddtp-wrap">
      {pages.map((p, i) => (
        <section className="ddtp-page" key={i} aria-label={`Pagina ${i + 1} di ${pages.length}`}>
          <Header d={d} org={org} logo={logo} page={i + 1} pages={pages.length} />
          {i === 0 && (
            <>
              <div className="ddtp-parties">
                <div className="ddtp-box">
                  <h2>Mittente / Luogo di Carico</h2>
                  <p><span className="ddtp-k">Rag. Soc.: </span>{d.sender.name}</p>
                  <p><span className="ddtp-k">Indirizzo: </span>{d.sender.address}</p>
                  {d.sender.vat && <p><span className="ddtp-k">P.IVA / C.F.: </span>{d.sender.vat}</p>}
                  {d.sender.place && <p><span className="ddtp-k">Luogo di carico: </span>{d.sender.place}</p>}
                </div>
                <div className="ddtp-box">
                  <h2>Destinatario</h2>
                  <p><span className="ddtp-k">Rag. Soc.: </span>{d.recipient.name}</p>
                  <p><span className="ddtp-k">Indirizzo: </span>{d.recipient.address}</p>
                  {d.recipient.vat && <p><span className="ddtp-k">P.IVA / C.F.: </span>{d.recipient.vat}</p>}
                </div>
              </div>
              <div className="ddtp-notes">
                <div className="ddtp-text">{d.notes}</div>
                <div className="ddtp-job">Rif. Commessa: <span>{job}</span></div>
              </div>
            </>
          )}
          <LinesTable lines={p.lines} filler={p.filler} />
          {p.last ? (
            <>
              <div className="ddtp-transport">
                <div><span className="ddtp-lbl">Causale del Trasporto</span><span className="ddtp-val">{d.causale}</span></div>
                <div><span className="ddtp-lbl">Aspetto Esteriore dei Beni</span><span className="ddtp-val">{d.goodsAppearance}</span></div>
                <div><span className="ddtp-lbl">Numero Totale Colli</span><span className="ddtp-val">{d.packages ?? ""}</span></div>
                <div><span className="ddtp-lbl">Porto</span><span className="ddtp-val">{d.port}</span></div>
                <div><span className="ddtp-lbl">Trasporto a Cura di</span><span className="ddtp-val">{d.transportBy}</span></div>
                <div><span className="ddtp-lbl">Dati dell&apos;eventuale Vettore</span><span className="ddtp-val">{d.carrier}</span></div>
              </div>
              <div className="ddtp-foot">
                <div>
                  <span className="ddtp-lbl">Inizio Trasporto</span>
                  <p className="ddtp-line">Data: <span>{d.transportStartDate ? formatDocDate(d.transportStartDate) : ""}</span></p>
                  <p className="ddtp-line">Ora: <span>{d.transportStartTime ?? ""}</span></p>
                </div>
                <div>
                  <span className="ddtp-lbl">Firma del Conducente</span>
                  <p className="ddtp-dots">...................................................</p>
                </div>
                <div>
                  <span className="ddtp-lbl">Firma Destinatario (Ricevuta)</span>
                  <p className="ddtp-dots">...................................................</p>
                </div>
              </div>
            </>
          ) : (
            <p className="ddtp-cont">Segue a pagina {i + 2}</p>
          )}
          {stamp && <div className="ddtp-stamp" aria-hidden>{stamp}</div>}
        </section>
      ))}
    </div>
  );
}

/** Logo dell'azienda (URL a scadenza breve), solo se caricato. */
function useLogo(path: string | null | undefined): string | null {
  const { mode } = useAppState();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    let local: string | null = null;
    fileUrl(mode, path).then((u) => {
      if (!alive) {
        if (u && mode === "local") URL.revokeObjectURL(u);
        return;
      }
      if (mode === "local") local = u;
      setUrl(u);
    });
    return () => {
      alive = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [mode, path]);
  return path ? url : null;
}

export function DdtPrint({ id }: { id: string }) {
  const db = useDb();
  const can = usePermission();
  const d = ddtList(db).find((x) => x.id === id);
  const logo = useLogo(db.organization.logoPath);
  if (!can("ddt.manage")) return <AccessDenied />;
  if (!d || d.direction !== "uscita") return <NotFoundState what="DDT" gender="m" backHref="/ddt" backLabel="Torna ai DDT" />;
  // Bozza: si stampano le righe della bozza (con la scritta BOZZA), il numero arriva all'emissione.
  const doc: DdtDocument =
    d.status === "bozza" ? { ...d, lines: d.draftLines.map((l, i) => ({ id: `b-${i}`, position: i + 1, ...l, originalLineId: null, deliveryItemId: null })) } : d;
  return (
    <div className="text-black">
      <style>{CSS}</style>
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Button asChild variant="outline"><Link href={`/ddt/${d.id}`}><ArrowLeft /> Indietro</Link></Button>
        <Button onClick={() => window.print()}><Printer /> Stampa / Salva come PDF</Button>
        <p className="w-full text-xs text-muted-foreground">Nella finestra di stampa scegli «Salva come PDF», formato A4, margini «Nessuno» o «Predefiniti», scala 100%.</p>
      </div>
      <DdtSheet d={doc} org={db.organization} logo={logo} job={jobRefText(db, d.siteId, d.jobRef)} />
    </div>
  );
}
