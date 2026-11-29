// Import jokes from a document: read the file on the device, split it into jokes
// (free rules or Claude), let the comedian review, then save as jokes to analyse later.
import { dividiConClaude, ErroreClaude } from "./claude";
import { ESTENSIONI, ErroreDocumento, dividiSemplice, estraiTesto, type Pezzo } from "./documenti";
import { type Battuta, durataDaTesto, formatDurata, getBattute, getImpostazioni, nuovoId, upsertBattuta } from "./store";
import { $, app, esc, ic, shell, toast } from "./ui";

interface Voce extends Pezzo {
  scelta: boolean;
  doppione: boolean;
  parti?: Pezzo[]; // original pieces of a merged item, so it can be split back
}

interface StatoImport {
  file: string;
  testo: string;
  voci: Voce[];
  metodo: "semplice" | "claude";
  inCorso: string | null; // progress message while reading/splitting
  storia: Passo[]; // undo stack, most recent last
}

interface Passo {
  etichetta: string;
  voci: Voce[];
  metodo: StatoImport["metodo"];
}

const MAX_STORIA = 50;

/** Snapshot before a change, so "Annulla" can bring it back. */
function ricorda(s: StatoImport, etichetta: string) {
  s.storia.push({ etichetta, voci: structuredClone(s.voci), metodo: s.metodo });
  if (s.storia.length > MAX_STORIA) s.storia.shift();
}

// Kept in memory so leaving and coming back to the screen doesn't lose the review.
let st: StatoImport | null = null;

export type DopoImport = (ids: string[], analizza: boolean) => void;

// ---------- last import, so it can be undone from the Repertorio ----------

export interface UltimaImportazione {
  ids: string[];
  file: string;
  quando: number;
}

const K_ULTIMA = "sacrilegon.ultimaImportazione";

function ricordaImportazione(u: UltimaImportazione) {
  try {
    localStorage.setItem(K_ULTIMA, JSON.stringify(u));
  } catch {
    /* the undo banner just won't appear */
  }
}

/** The last import, limited to jokes that still exist; null when there is nothing to undo. */
export function ultimaImportazione(): UltimaImportazione | null {
  try {
    const u = JSON.parse(localStorage.getItem(K_ULTIMA) ?? "null") as UltimaImportazione | null;
    if (!u) return null;
    const esistono = new Set(getBattute().map((b) => b.id));
    const ids = u.ids.filter((id) => esistono.has(id));
    return ids.length ? { ...u, ids } : null;
  } catch {
    return null;
  }
}

export function dimenticaImportazione() {
  try {
    localStorage.removeItem(K_ULTIMA);
  } catch {
    /* ignore */
  }
}

function normalizzaPerConfronto(t: string) {
  return t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function preparaVoci(pezzi: Pezzo[]): Voce[] {
  const esistenti = new Set(getBattute().flatMap((b) => [normalizzaPerConfronto(b.testo), normalizzaPerConfronto(b.trascrizione)]));
  return pezzi.map((p) => {
    const doppione = esistenti.has(normalizzaPerConfronto(p.testo));
    return { ...p, scelta: !doppione, doppione };
  });
}

export function viewImporta(dopo: DopoImport) {
  const conKey = !!getImpostazioni().apiKey;

  if (!st) {
    shell(
      "rec",
      `
      <header class="top row-between"><a href="#/" class="back">‹ Registra</a></header>
      <h2 class="titolo">Importa battute da file</h2>
      <article class="card">
        <p>Carica un file con le tue battute: l'app legge il testo e lo divide in battute singole. Prima di salvarle puoi controllarle una per una.</p>
        <p class="nota">Formati: .txt, .doc, .docx, .pdf. Il file viene letto sul telefono e non viene caricato da nessuna parte${conKey ? " (tranne il testo, se scegli di farlo dividere a Claude)" : ""}.</p>
        <label class="btn primary block big">${ic("file")} Scegli il file<input id="file" type="file" accept="${ESTENSIONI}" hidden /></label>
      </article>`
    );
    $("#file").addEventListener("change", async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      app.querySelector(".card")!.innerHTML = `<div class="loading"><div class="spinner"></div><p>Leggo ${esc(f.name)}…</p></div>`;
      try {
        const testo = await estraiTesto(f);
        st = { file: f.name, testo, voci: preparaVoci(dividiSemplice(testo)), metodo: "semplice", inCorso: null, storia: [] };
      } catch (err) {
        toast(err instanceof ErroreDocumento ? err.message : `Errore: ${(err as Error).message}`, true);
        st = null;
      }
      viewImporta(dopo);
    });
    return;
  }

  const s = st;
  const scelte = s.voci.filter((v) => v.scelta);
  const durata = scelte.reduce((t, v) => t + durataDaTesto(v.testo), 0);
  const doppioni = s.voci.filter((v) => v.doppione).length;

  shell(
    "rec",
    `
    <header class="top row-between">
      <a href="#/" class="back">‹ Registra</a>
      <button id="altroFile" class="btn ghost small">${ic("file")} Altro file</button>
    </header>
    <h2 class="titolo">${esc(s.file)}</h2>
    <article class="card">
      <p class="nota">${s.testo.length.toLocaleString("it-IT")} caratteri letti · divisione ${s.metodo === "claude" ? "fatta da Claude" : "automatica (righe vuote, separatori, numerazione)"}</p>
      <div class="row wrap">
        ${
          conKey
            ? `<button id="dividiClaude" class="btn ${s.metodo === "claude" ? "" : "primary"} small" ${s.inCorso ? "disabled" : ""}>${ic("magia")} ${s.metodo === "claude" ? "Ridividi con Claude" : "Dividi meglio con Claude"}</button>`
            : `<a class="btn small" href="#/impostazioni">${ic("chiave")} Inserisci la API key per dividere con Claude</a>`
        }
        ${s.metodo === "claude" ? `<button id="dividiSemplice" class="btn small" ${s.inCorso ? "disabled" : ""}>${ic("forbici")} Dividi senza Claude</button>` : ""}
      </div>
      ${conKey && s.metodo !== "claude" ? `<p class="nota">Claude riconosce dove inizia e finisce ogni pezzo e copia il testo senza riscriverlo (costo: pochi centesimi).</p>` : ""}
      ${s.inCorso ? `<div class="loading"><div class="spinner"></div><p>${esc(s.inCorso)}</p></div>` : ""}
    </article>

    <div class="row-between import-riepilogo">
      <strong>${s.voci.length} battute trovate</strong>
      <span class="nota">${scelte.length} selezionate · ${formatDurata(durata)}</span>
    </div>
    ${doppioni ? `<p class="nota">${doppioni} ${doppioni === 1 ? "è già" : "sono già"} nel repertorio: deselezionate.</p>` : ""}
    <div class="row wrap">
      <button id="tutte" class="btn ghost small">${ic("tutte")} Tutte</button>
      <button id="nessuna" class="btn ghost small">${ic("nessuna")} Nessuna</button>
      <button id="indietro" class="btn ghost small" ${s.storia.length && !s.inCorso ? "" : "disabled"}>${ic("indietro")} Indietro${s.storia.length ? `<span class="annulla-cosa">${esc(s.storia.at(-1)!.etichetta)}</span>` : ""}</button>
    </div>

    <div id="voci">
      ${s.voci
        .map(
          (v, i) => `<article class="card voce ${v.scelta ? "" : "spenta"}" data-i="${i}">
            <div class="row-between">
              <label class="check"><input type="checkbox" data-scelta="${i}" ${v.scelta ? "checked" : ""}/> ${i + 1}</label>
              <span class="nota">${v.doppione ? "già presente · " : ""}${formatDurata(durataDaTesto(v.testo))}</span>
            </div>
            <input type="text" class="voce-titolo" data-titolo="${i}" placeholder="Titolo (facoltativo)" value="${esc(v.titolo ?? "")}" />
            <textarea data-testo="${i}" rows="${Math.min(10, Math.max(2, Math.ceil(v.testo.length / 38)))}">${esc(v.testo)}</textarea>
            <div class="row wrap voce-azioni">
              ${i < s.voci.length - 1 ? `<button class="btn ghost small" data-unisci="${i}">${ic("unisci")} Unisci con la successiva</button>` : ""}
              ${v.parti ? `<button class="btn ghost small" data-separa="${i}">${ic("forbici")} Separa (${v.parti.length})</button>` : ""}
            </div>
          </article>`
        )
        .join("")}
    </div>

    <div class="import-piede">
      ${conKey ? `<label class="check toggle"><input id="analizzaSubito" type="checkbox" /> Analizzale subito con Claude, una dopo l'altra</label>` : ""}
      <div class="row">
        <button id="annulla" class="btn danger annulla">${ic("chiudi")} Annulla</button>
        <button id="importa" class="btn primary" ${scelte.length && !s.inCorso ? "" : "disabled"}>${ic("importa")} Importa ${scelte.length} ${scelte.length === 1 ? "battuta" : "battute"}</button>
      </div>
    </div>
    <p class="nota">Le battute importate finiscono nel Repertorio come "da analizzare": puoi analizzarle quando vuoi, come quelle registrate col microfono.</p>`
  );

  const ridisegna = () => viewImporta(dopo);

  $("#altroFile").addEventListener("click", () => {
    if (s.voci.length && !confirm("Abbandonare questo file? Le modifiche non salvate andranno perse.")) return;
    st = null;
    ridisegna();
  });

  app.querySelector("#dividiClaude")?.addEventListener("click", async () => {
    s.inCorso = "Claude sta dividendo il testo…";
    ridisegna();
    try {
      const pezzi = await dividiConClaude(s.testo, getImpostazioni(), (fatto, tot) => {
        if (tot > 1 && st === s) {
          s.inCorso = `Claude sta dividendo il testo… parte ${Math.min(fatto + 1, tot)} di ${tot}`;
          const box = app.querySelector(".card .loading p");
          if (box) box.textContent = s.inCorso;
        }
      });
      if (st !== s) return;
      ricorda(s, "divisione con Claude");
      s.voci = preparaVoci(pezzi.map((p) => ({ titolo: p.titolo || undefined, testo: p.testo.trim() })));
      s.metodo = "claude";
      toast(`Claude ha trovato ${pezzi.length} battute`);
    } catch (e) {
      toast(e instanceof ErroreClaude ? e.message : `Errore: ${(e as Error).message}`, true);
    } finally {
      s.inCorso = null;
      if (st === s && location.hash === "#/importa") ridisegna();
    }
  });

  app.querySelector("#dividiSemplice")?.addEventListener("click", () => {
    ricorda(s, "divisione senza Claude");
    s.voci = preparaVoci(dividiSemplice(s.testo));
    s.metodo = "semplice";
    ridisegna();
  });

  $("#tutte").addEventListener("click", () => {
    ricorda(s, "seleziona tutte");
    s.voci.forEach((v) => (v.scelta = true));
    ridisegna();
  });
  $("#nessuna").addEventListener("click", () => {
    ricorda(s, "deseleziona tutte");
    s.voci.forEach((v) => (v.scelta = false));
    ridisegna();
  });

  // Edits are stored as typed; checkbox and merge redraw.
  app.querySelectorAll<HTMLInputElement>("[data-scelta]").forEach((el) =>
    el.addEventListener("change", () => {
      ricorda(s, el.checked ? `selezione n. ${Number(el.dataset.scelta) + 1}` : `deselezione n. ${Number(el.dataset.scelta) + 1}`);
      s.voci[Number(el.dataset.scelta)].scelta = el.checked;
      ridisegna();
    })
  );
  app.querySelectorAll<HTMLInputElement>("[data-titolo]").forEach((el) =>
    el.addEventListener("input", () => {
      s.voci[Number(el.dataset.titolo)].titolo = el.value.trim() || undefined;
    })
  );
  app.querySelectorAll<HTMLTextAreaElement>("[data-testo]").forEach((el) =>
    el.addEventListener("input", () => {
      s.voci[Number(el.dataset.testo)].testo = el.value;
    })
  );
  app.querySelectorAll<HTMLButtonElement>("[data-unisci]").forEach((el) =>
    el.addEventListener("click", () => {
      const i = Number(el.dataset.unisci);
      ricorda(s, `unione ${i + 1}+${i + 2}`);
      const a = s.voci[i];
      const b = s.voci[i + 1];
      a.parti = [...(a.parti ?? [{ titolo: a.titolo, testo: a.testo.trim() }]), ...(b.parti ?? [{ titolo: b.titolo, testo: b.testo.trim() }])];
      a.testo = `${a.testo.trim()}\n${b.testo.trim()}`;
      a.titolo = a.titolo ?? b.titolo;
      a.scelta = a.scelta || b.scelta;
      a.doppione = false;
      s.voci.splice(i + 1, 1);
      ridisegna();
    })
  );

  app.querySelectorAll<HTMLButtonElement>("[data-separa]").forEach((el) =>
    el.addEventListener("click", () => {
      const i = Number(el.dataset.separa);
      const v = s.voci[i];
      if (!v.parti) return;
      const unito = v.parti.map((p) => p.testo).join("\n");
      if (v.testo.trim() !== unito && !confirm("Hai modificato il testo dopo l'unione: separando torni ai pezzi originali. Continuare?")) return;
      ricorda(s, `separazione n. ${i + 1}`);
      s.voci.splice(i, 1, ...v.parti.map((p) => ({ ...p, scelta: v.scelta, doppione: false })));
      ridisegna();
    })
  );

  // Cancel the whole import: nothing is saved, back to Registra.
  $("#annulla").addEventListener("click", () => {
    if (!confirm("Annullare l'importazione? Nessuna battuta verrà salvata.")) return;
    st = null;
    toast("Importazione annullata");
    location.hash = "#/";
  });

  // One step back (merge, split, selection, re-split).
  $("#indietro").addEventListener("click", () => {
    const passo = s.storia.pop();
    if (!passo) return;
    s.voci = passo.voci;
    s.metodo = passo.metodo;
    toast(`Tornato indietro: ${passo.etichetta}`);
    ridisegna();
  });

  $("#importa").addEventListener("click", () => {
    const daSalvare = s.voci.filter((v) => v.scelta && v.testo.trim());
    if (!daSalvare.length) return;
    const base = Date.now();
    const ids: string[] = [];
    daSalvare.forEach((v, i) => {
      const testo = v.testo.trim();
      // Document order is kept in "most recent first" lists: the first joke gets the latest time.
      const b: Battuta = {
        id: nuovoId(),
        creata: base - i,
        aggiornata: base,
        trascrizione: testo,
        testo,
        titolo: v.titolo,
        fonte: s.file,
      };
      upsertBattuta(b);
      ids.push(b.id);
    });
    const analizza = !!(app.querySelector("#analizzaSubito") as HTMLInputElement | null)?.checked;
    ricordaImportazione({ ids, file: s.file, quando: Date.now() });
    st = null;
    toast(`Importate ${ids.length} battute`);
    dopo(ids, analizza);
  });
}
