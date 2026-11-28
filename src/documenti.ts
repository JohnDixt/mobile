// Text extraction from documents, entirely on the device (nothing is uploaded):
// .txt, .docx (mammoth), .pdf (pdf.js), legacy .doc (Word 97-2003 binary, parsed here).
// Parsers are loaded only when a file of that type is opened.

export const ESTENSIONI = ".txt,.text,.md,.doc,.docx,.pdf,text/plain,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class ErroreDocumento extends Error {}

export async function estraiTesto(file: File): Promise<string> {
  const nome = file.name.toLowerCase();
  const ext = nome.includes(".") ? nome.slice(nome.lastIndexOf(".") + 1) : "";
  let testo: string;
  try {
    if (ext === "docx") testo = await testoDocx(await file.arrayBuffer());
    else if (ext === "pdf") testo = await testoPdf(await file.arrayBuffer());
    else if (ext === "doc") testo = await testoDoc(await file.arrayBuffer());
    else if (ext === "txt" || ext === "text" || ext === "md" || file.type.startsWith("text/")) testo = await testoTxt(file);
    else throw new ErroreDocumento("Formato non supportato. Usa un file .txt, .doc, .docx o .pdf.");
  } catch (e) {
    if (e instanceof ErroreDocumento) throw e;
    throw new ErroreDocumento(`Non riesco a leggere il file (${(e as Error).message}).`);
  }
  testo = normalizza(testo);
  if (!testo) {
    throw new ErroreDocumento(
      ext === "pdf"
        ? "Il PDF non contiene testo selezionabile (forse è una scansione). Esportalo come testo o Word."
        : "Il file sembra vuoto."
    );
  }
  return testo;
}

function normalizza(t: string): string {
  return t
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function testoTxt(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  // UTF-8 first; old Windows notes are often in windows-1252.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

async function testoDocx(buf: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const r = await mammoth.extractRawText({ arrayBuffer: buf });
  // mammoth ends every paragraph with a blank line; keep paragraphs on single lines so an
  // empty paragraph (the usual gap between two jokes) stays a blank line.
  return r.value.replace(/\n\n/g, "\n");
}

async function testoPdf(buf: ArrayBuffer): Promise<string> {
  // Legacy build: works on older iOS/Android browsers too.
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.min.mjs")) as typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(buf) });
  const doc = await task.promise;
  const righe: { testo: string; y: number; pagina: number }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    let cur = "";
    let yCur: number | null = null;
    const chiudi = () => {
      if (cur.trim() && yCur !== null) righe.push({ testo: cur.trim(), y: yCur, pagina: n });
      cur = "";
      yCur = null;
    };
    for (const it of tc.items as { str?: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (typeof it.str !== "string") continue;
      const y = it.transform?.[5] ?? 0;
      if (yCur !== null && Math.abs(y - yCur) > 2 && it.str.trim()) chiudi();
      if (it.str.trim() && yCur === null) yCur = y;
      cur += it.str;
      if (it.hasEOL) chiudi();
    }
    chiudi();
  }
  // Gaps between consecutive lines on the same page; the most common one is "a new line".
  const salti = righe.slice(1).map((r, k) => (r.pagina === righe[k].pagina ? righe[k].y - r.y : 0)).filter((g) => g > 0);
  const tipico = salti.length ? salti.slice().sort((a, b) => a - b)[Math.floor(salti.length / 2)] : 0;
  let out = "";
  righe.forEach((r, k) => {
    if (k > 0) {
      const prec = righe[k - 1];
      const salto = r.pagina === prec.pagina ? prec.y - r.y : 0;
      out += tipico && salto > tipico * 1.5 ? "\n\n" : "\n";
    }
    out += r.testo;
  });
  await task.destroy();
  return out;
}

/**
 * Word 97-2003 .doc: read the piece table (CLX) from the table stream and pull each text
 * piece from the WordDocument stream, either 8-bit (windows-1252) or UTF-16LE.
 */
async function testoDoc(buf: ArrayBuffer): Promise<string> {
  const CFB = await import("cfb");
  const cont = CFB.read(new Uint8Array(buf), { type: "array" });
  const flusso = (nome: string) => {
    const e = CFB.find(cont, nome);
    return e?.content ? Uint8Array.from(e.content as ArrayLike<number>) : null;
  };
  const wd = flusso("WordDocument");
  if (!wd) throw new ErroreDocumento("Non è un documento Word valido. Prova a salvarlo come .docx.");
  const vw = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
  if (vw.getUint16(0, true) !== 0xa5ec) throw new ErroreDocumento("Formato Word troppo vecchio. Salvalo come .docx.");
  const flags = vw.getUint16(0x0a, true);
  if (flags & 0x0100) throw new ErroreDocumento("Il documento è protetto da password.");
  const tbl = flusso(flags & 0x0200 ? "1Table" : "0Table");
  if (!tbl) throw new ErroreDocumento("Documento Word incompleto. Prova a salvarlo come .docx.");
  const vt = new DataView(tbl.buffer, tbl.byteOffset, tbl.byteLength);
  const fcClx = vw.getUint32(0x01a2, true);
  const lcbClx = vw.getUint32(0x01a6, true);
  if (!lcbClx || fcClx + lcbClx > tbl.length) throw new ErroreDocumento("Struttura del documento non riconosciuta. Salvalo come .docx.");

  let pos = fcClx;
  while (tbl[pos] === 0x01) pos += 3 + vt.getUint16(pos + 1, true); // skip Prc entries
  if (tbl[pos] !== 0x02) throw new ErroreDocumento("Struttura del documento non riconosciuta. Salvalo come .docx.");
  const lcb = vt.getUint32(pos + 1, true);
  pos += 5;
  const n = (lcb - 4) / 12;
  const cp = (i: number) => vt.getUint32(pos + i * 4, true);
  const pcd = pos + (n + 1) * 4;

  const cp1252 = new TextDecoder("windows-1252");
  const utf16 = new TextDecoder("utf-16le");
  let testo = "";
  for (let i = 0; i < n; i++) {
    const len = cp(i + 1) - cp(i);
    const fc = vt.getUint32(pcd + i * 8 + 2, true);
    if (fc & 0x40000000) {
      const off = (fc & 0x3fffffff) / 2;
      testo += cp1252.decode(wd.subarray(off, off + len));
    } else {
      testo += utf16.decode(wd.subarray(fc, fc + len * 2));
    }
  }
  return pulisciDoc(testo);
}

/** Drop Word field codes and control characters, keep paragraph breaks. */
function pulisciDoc(t: string): string {
  let out = "";
  let campo = 0; // nesting of field codes being skipped
  const mostra: boolean[] = [];
  for (const ch of t) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) {
      mostra.push(false);
      campo++;
      continue;
    }
    if (c === 0x14) {
      if (mostra.length) mostra[mostra.length - 1] = true; // field result follows: show it
      continue;
    }
    if (c === 0x15) {
      mostra.pop();
      campo = Math.max(0, campo - 1);
      continue;
    }
    if (campo && mostra.length && !mostra[mostra.length - 1]) continue;
    if (c === 0x0d || c === 0x0b || c === 0x0c) out += "\n";
    else if (c === 0x07 || c === 0x09) out += "\t";
    else if (c >= 0x20 || c === 0x0a) out += ch;
  }
  // One line per paragraph; an empty paragraph is a blank line, as for .docx.
  return out;
}

// ---------- splitting without Claude ----------

export interface Pezzo {
  titolo?: string;
  testo: string;
}

const SEPARATORE = /^\s*([-*_=~#•·]\s*){3,}\s*$/;
const NUMERATA = /^\s*(\d{1,3})\s*[.)\-–]\s+/;

/**
 * Free, offline split: explicit separators (---, ***), else numbered items (1. 2. 3.),
 * else paragraphs. A short line without final punctuation right before a paragraph
 * is taken as that joke's title.
 */
export function dividiSemplice(testo: string): Pezzo[] {
  const righe = testo.split("\n");
  let gruppi: string[];

  if (righe.some((r) => SEPARATORE.test(r))) {
    gruppi = [];
    let cur: string[] = [];
    for (const r of righe) {
      if (SEPARATORE.test(r)) {
        gruppi.push(cur.join("\n"));
        cur = [];
      } else cur.push(r);
    }
    gruppi.push(cur.join("\n"));
  } else if (righe.filter((r) => NUMERATA.test(r)).length >= 3) {
    gruppi = [];
    let cur: string[] = [];
    for (const r of righe) {
      if (NUMERATA.test(r)) {
        if (cur.join("").trim()) gruppi.push(cur.join("\n"));
        cur = [r.replace(NUMERATA, "")];
      } else cur.push(r);
    }
    gruppi.push(cur.join("\n"));
  } else if (/\n\s*\n/.test(testo)) {
    gruppi = testo.split(/\n\s*\n/);
  } else {
    // No blank lines at all: one joke per line (paragraph-per-joke documents, lists).
    gruppi = righe;
  }

  const pezzi: Pezzo[] = [];
  let titoloInAttesa: string | undefined;
  for (const g of gruppi.map((x) => x.trim()).filter(Boolean)) {
    let linee = g.split("\n");
    // Section/document heading directly above a joke's own title: drop the heading.
    while (linee.length > 2 && sembraTitolo(linee[0]) && sembraTitolo(linee[1])) linee = linee.slice(1);
    const gr = linee.join("\n");
    // Title as its own paragraph (blank-line mode) or as the first line of a group.
    if (linee.length === 1 && sembraTitolo(gr)) {
      titoloInAttesa = gr.replace(/[:\s]+$/, "");
      continue;
    }
    let titolo = titoloInAttesa;
    let corpo = gr;
    // A joke's own first-line title beats a heading standing alone before it (e.g. the document title).
    if (linee.length > 1 && sembraTitolo(linee[0])) {
      titolo = linee[0].replace(/[:\s]+$/, "");
      corpo = linee.slice(1).join("\n").trim();
    }
    titoloInAttesa = undefined;
    pezzi.push({ titolo, testo: corpo.replace(/\n{2,}/g, "\n") });
  }
  return pezzi;
}

function sembraTitolo(r: string): boolean {
  const t = r.trim();
  const parole = t.split(/\s+/).length;
  return parole <= 6 && t.length <= 50 && !/[.!?…"»”,;]$/.test(t);
}
