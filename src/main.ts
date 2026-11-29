import "./style.css";
import { analizzaBattuta, ErroreClaude, MODELLI, modelloVerifica, verificaOnline } from "./claude";
import { avviaControlloAggiornamenti, versioneLeggibile } from "./aggiornamento";
import { dimenticaImportazione, ultimaImportazione, viewImporta } from "./importa";
import { chiudiPalco, viewPalco } from "./palco";
import { bindInScaletta, sezioneInScaletta, viewScaletta, viewScalette } from "./scaletta";
import { EVENTO_DATI, EVENTO_STATO, accedi, avviaSync, caricaTutto, esci, infoSync, recuperaPassword, registrati, syncConfigurata } from "./sync";
import { avviaDettatura, speechSupported, type Dettatura } from "./speech";
import {
  BERSAGLI,
  TIPOLOGIE,
  type VerdettoOnline,
  ricercheBattuta,
  type Battuta,
  type Impostazioni,
  deleteBattuta,
  durataBattuta,
  durataDaTesto,
  fasciaDurata,
  formatDurata,
  getBattute,
  getImpostazioni,
  getScalette,
  type Scaletta,
  saveScalette,
  nuovoId,
  saveBattute,
  saveImpostazioni,
  upsertBattuta,
} from "./store";

import {
  app,
  $,
  ic,
  esc,
  toast,
  MIC_SVG,
  STOP_SVG,
  meter,
  meterBH,
  meterSc,
  metriCompatti,
  badgeOriginalita,
  clsVerdetto,
  badgeOnline,
  MOTORI,
  linkEsterno,
  esportaTesto,
  battutaComeTesto,
  nomeFile,
  shell,
} from "./ui";

let dettaturaAttiva: Dettatura | null = null;

function router() {
  if (dettaturaAttiva) {
    dettaturaAttiva.stop();
    dettaturaAttiva = null;
  }
  chiudiPalco();
  const h = location.hash.replace(/^#/, "") || "/";
  if (h.startsWith("/palco/")) return viewPalco(decodeURIComponent(h.slice(7)));
  if (h.startsWith("/battuta/")) return viewDettaglio(decodeURIComponent(h.slice(9)));
  if (h === "/repertorio") return viewRepertorio();
  if (h === "/importa") return viewImporta(dopoImport);
  if (h === "/scalette") return viewScalette();
  if (h.startsWith("/scaletta/")) return viewScaletta(decodeURIComponent(h.slice(10)));
  if (h === "/impostazioni") return viewImpostazioni();
  return viewRegistra();
}

window.addEventListener("hashchange", router);

// ---------- Registra ----------

function viewRegistra() {
  const supportato = speechSupported();
  const senzaKey = !getImpostazioni().apiKey;
  shell(
    "rec",
    `
    <header class="top brand"><img src="./icon.svg" alt="" class="logo" /><div><h1>Sacrilegon</h1><p class="sub">Laboratorio comico</p></div></header>
    ${senzaKey ? `<a class="banner" href="#/impostazioni">Inserisci la tua API key di Claude per correzioni e suggerimenti →</a>` : ""}
    <section class="stage">
      ${
        supportato
          ? `<div class="rec-zona">
               <button id="rec" class="rec" aria-label="Registra">${MIC_SVG}</button>
               <button id="dacapo" class="da-capo nascosto" aria-label="Ricomincia da capo" title="Ricomincia da capo">${ic("ricarica")}</button>
             </div>
             <div id="stato" class="stato">Premi e racconta la battuta</div>
             <div id="timer" class="timer"></div>`
          : `<p class="avviso">Il riconoscimento vocale non è disponibile in questo browser. Usa Chrome su Android o Safari su iPhone, oppure scrivi la battuta qui sotto (puoi usare anche il microfono della tastiera).</p>`
      }
    </section>
    <section id="editor" class="${supportato ? "hidden" : ""}">
      <label class="lbl" for="testo">Trascrizione</label>
      <textarea id="testo" rows="6" placeholder="La tua battuta…"></textarea>
      <p id="live" class="live"></p>
      <div class="row">
        <button id="analizza" class="btn primary">${ic("magia")} Correggi e analizza</button>
        <button id="salva" class="btn">${ic("salva")} Salva così</button>
      </div>
    </section>
    <a href="#/importa" class="btn block importa-link">${ic("file")} Importa battute da file<span class="btn-sub">txt · doc · docx · pdf</span></a>`
  );

  const ta = $("#testo") as HTMLTextAreaElement;
  const editor = $("#editor");
  let durata: number | undefined;

  if (supportato) {
    const btn = $("#rec");
    const stato = $("#stato");
    const timer = $("#timer");
    const live = $("#live");
    let t0 = 0;
    let tick: number | undefined;

    const daCapo = $("#dacapo");
    let scartato = ""; // text dropped by "Da capo", recoverable until the next restart
    const aggiornaDaCapo = () => daCapo.classList.toggle("nascosto", !dettaturaAttiva && !ta.value.trim());
    ta.addEventListener("input", aggiornaDaCapo);

    // The "recover previous take" link stays until the next restart or until it's used.
    const pulisciRiga = () => {
      if (!live.querySelector("#recupera")) live.textContent = "";
    };

    const fermaUI = () => {
      clearInterval(tick);
      pulisciRiga();
      btn.classList.remove("on");
      btn.innerHTML = MIC_SVG;
      stato.textContent = ta.value ? "Rileggi, correggi se serve, poi analizza. Premi il microfono per aggiungere." : "Premi e racconta la battuta";
      aggiornaDaCapo();
    };

    const avvia = (prima: string) => {
      editor.classList.remove("hidden");
      btn.classList.add("on");
      btn.innerHTML = STOP_SVG;
      stato.textContent = "Ti ascolto… premi per fermare";
      t0 = Date.now();
      clearInterval(tick);
      timer.textContent = "0s";
      tick = window.setInterval(() => (timer.textContent = formatDurata(Math.round((Date.now() - t0) / 1000))), 500);

      dettaturaAttiva = avviaDettatura({
        onText(testo) {
          ta.value = [prima, testo].filter(Boolean).join(" ");
          pulisciRiga();
          ta.scrollTop = ta.scrollHeight;
        },
        onRiavvio() {
          if (!live.querySelector("#recupera")) live.textContent = "Pausa: continuo ad ascoltare…";
        },
        onEnd(fin) {
          clearInterval(tick);
          dettaturaAttiva = null;
          durata = (durata ?? 0) + Math.round((Date.now() - t0) / 1000);
          ta.value = [prima, fin].filter(Boolean).join(" ");
          fermaUI();
          if (!ta.value) stato.textContent = "Non ho sentito nulla. Riprova.";
        },
        onError(msg) {
          toast(msg, true);
        },
      });
      aggiornaDaCapo();
    };

    btn.addEventListener("click", () => {
      if (dettaturaAttiva) {
        dettaturaAttiva.stop();
        return;
      }
      avvia(ta.value.trim());
    });

    // Start over: drop the current take (keeping it recoverable) and record again from scratch.
    daCapo.addEventListener("click", () => {
      const precedente = ta.value.trim();
      if (dettaturaAttiva) {
        dettaturaAttiva.annulla();
        dettaturaAttiva = null;
      }
      if (precedente) scartato = precedente;
      ta.value = "";
      durata = undefined;
      // Give the browser a moment to release the microphone before listening again.
      setTimeout(() => {
        avvia("");
        if (scartato) {
          live.innerHTML = `Ricominciato da capo · <button class="link" id="recupera">recupera il testo di prima</button>`;
          app.querySelector("#recupera")?.addEventListener("click", () => {
            // Keep whatever the new take already caught, after the recovered text.
            const nuovo = ta.value.trim();
            if (dettaturaAttiva) {
              dettaturaAttiva.annulla();
              dettaturaAttiva = null;
              durata = (durata ?? 0) + Math.round((Date.now() - t0) / 1000);
            }
            ta.value = [scartato, nuovo].filter(Boolean).join(" ");
            scartato = "";
            live.textContent = "";
            fermaUI();
          });
        }
      }, 300);
    });
  }

  const nuova = (): Battuta | null => {
    const testo = ta.value.trim();
    if (!testo) {
      toast("Non c'è nessun testo da salvare.", true);
      return null;
    }
    if (dettaturaAttiva) dettaturaAttiva.stop();
    const now = Date.now();
    return { id: nuovoId(), creata: now, aggiornata: now, trascrizione: testo, testo, durataRegistrazione: durata };
  };

  $("#salva").addEventListener("click", () => {
    const b = nuova();
    if (!b) return;
    upsertBattuta(b);
    toast("Battuta salvata");
    location.hash = `#/battuta/${b.id}`;
  });

  $("#analizza").addEventListener("click", async () => {
    const b = nuova();
    if (!b) return;
    upsertBattuta(b); // never lose the take, even if the analysis fails
    location.hash = `#/battuta/${b.id}`;
    await analizza(b.id);
  });
}

// ---------- analysis ----------

const inAnalisi = new Set<string>();

async function analizza(id: string, silenzioso = false): Promise<string | null> {
  const b = getBattute().find((x) => x.id === id);
  if (!b || inAnalisi.has(id)) return null;
  inAnalisi.add(id);
  if (location.hash === `#/battuta/${id}`) viewDettaglio(id);
  try {
    const a = await analizzaBattuta(b.testo, getImpostazioni());
    const cur = getBattute().find((x) => x.id === id);
    if (cur) {
      cur.analisi = a;
      cur.testo = a.testo_corretto;
      upsertBattuta(cur);
    }
    if (!silenzioso) toast("Analisi pronta");
    if (getImpostazioni().verificaAutomatica) void verifica(id);
    return null;
  } catch (e) {
    const msg = e instanceof ErroreClaude ? e.message : `Errore: ${(e as Error).message}`;
    if (!silenzioso) toast(msg, true);
    return msg;
  } finally {
    inAnalisi.delete(id);
    if (location.hash === `#/battuta/${id}`) viewDettaglio(id);
  }
}

// ---------- batch analysis (imported jokes, or all unanalysed ones) ----------

let blocco: { totale: number; fatte: number; errori: number; fermato: boolean } | null = null;

function barraBlocco() {
  let el = document.getElementById("barraBlocco");
  if (!blocco) {
    el?.remove();
    return;
  }
  if (!el) {
    // Outside #app so it survives navigation between screens.
    el = document.createElement("div");
    el.id = "barraBlocco";
    el.className = "barra-blocco";
    document.body.appendChild(el);
  }
  const { totale, fatte, errori, fermato } = blocco;
  el.innerHTML = `<div class="barra-blocco-testo">${fermato ? "Fermo dopo la battuta in corso…" : `Analisi ${Math.min(fatte + 1, totale)} di ${totale}`}${errori ? ` · ${errori} errori` : ""}</div>
    <div class="barra"><div style="width:${Math.round((fatte / totale) * 100)}%"></div></div>
    ${fermato ? "" : `<button class="btn small" id="fermaBlocco">${ic("stop")} Ferma</button>`}`;
  el.querySelector("#fermaBlocco")?.addEventListener("click", () => {
    if (blocco) blocco.fermato = true;
    barraBlocco();
  });
}

async function analizzaInBlocco(ids: string[]) {
  if (blocco) return toast("C'è già un'analisi in corso.", true);
  if (!getImpostazioni().apiKey) return toast("Inserisci la API key nelle Impostazioni.", true);
  blocco = { totale: ids.length, fatte: 0, errori: 0, fermato: false };
  barraBlocco();
  let ultimoErrore = "";
  for (const id of ids) {
    if (blocco.fermato) break;
    const err = await analizza(id, true);
    blocco.fatte++;
    if (err) {
      blocco.errori++;
      ultimoErrore = err;
      // Key, credit or connection problems would fail every remaining joke: stop here.
      if (/API key|credito|connessione|accesso/i.test(err)) break;
    }
    barraBlocco();
  }
  const { fatte, errori, totale } = blocco;
  blocco = null;
  barraBlocco();
  // The list was filtered on "to analyse" after an import: show everything again.
  if (filtri.tipologia === "__none") filtri.tipologia = "";
  toast(
    errori ? `Analizzate ${fatte - errori} di ${totale}. Ultimo errore: ${ultimoErrore}` : `Analizzate ${fatte} battute`,
    !!errori
  );
  if (location.hash === "#/repertorio") viewRepertorio();
}

function dopoImport(ids: string[], analizza: boolean) {
  filtri.tipologia = "__none";
  location.hash = "#/repertorio";
  if (analizza) void analizzaInBlocco(ids);
}

const inVerifica = new Set<string>();

async function verifica(id: string) {
  const b = getBattute().find((x) => x.id === id);
  if (!b || inVerifica.has(id)) return;
  inVerifica.add(id);
  if (location.hash === `#/battuta/${id}`) viewDettaglio(id);
  try {
    const v = await verificaOnline(b.testo, getImpostazioni());
    const cur = getBattute().find((x) => x.id === id);
    if (cur) {
      cur.verificaOnline = v;
      upsertBattuta(cur);
    }
    toast("Verifica online completata");
  } catch (e) {
    toast(e instanceof ErroreClaude ? e.message : `Errore: ${(e as Error).message}`, true);
  } finally {
    inVerifica.delete(id);
    if (location.hash === `#/battuta/${id}`) viewDettaglio(id);
  }
}

function sezioneRicercaGratis(b: Battuta): string {
  const m = b.verificaManuale;
  const scelte: VerdettoOnline[] = ["originale", "simile", "già esistente"];
  return `<article class="card">
    <h3>🔎 Esiste già? Cerca tu (gratis)</h3>
    <p class="nota">Ricerche già pronte: tocca un pulsante e guarda i risultati.</p>
    ${ricercheBattuta(b)
      .map(
        (q) => `<div class="query">
          <p class="query-testo">${esc(q)}</p>
          <div class="query-btn">${MOTORI.map((mo) => `<a class="btn small" href="${esc(mo.url(q))}" target="_blank" rel="noopener noreferrer">${ic(mo.icona)} ${mo.nome}</a>`).join("")}</div>
        </div>`
      )
      .join("")}
    <p class="lbl">Cosa hai trovato?</p>
    <div class="row wrap">${scelte
      .map((s) => `<button class="btn small verdetto ${m?.verdetto === s ? `sel chip-${clsVerdetto(s)}` : ""}" data-verdetto="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`)
      .join("")}</div>
  </article>`;
}

function sezioneVerifica(b: Battuta): string {
  const v = b.verificaOnline;
  if (inVerifica.has(b.id)) {
    return `<div class="card loading"><div class="spinner"></div><p>Claude sta cercando battute simili online…</p></div>`;
  }
  const imp = getImpostazioni();
  const notaModello =
    modelloVerifica(imp) !== imp.modello ? `<p class="nota">La ricerca web usa Claude Sonnet 5.5 (Haiku non la supporta).</p>` : "";
  if (!v) {
    return `<details class="card pagamento">
      <summary>🌐 Verifica automatica con Claude (a pagamento)</summary>
      <p class="nota">Claude cerca da solo sul web e ti dà un verdetto con le fonti. Costa qualche centesimo a verifica (fino a 5 ricerche più le pagine lette). Usala solo sulle battute su cui hai dubbi.</p>
      ${notaModello}
      <button id="verificaBtn" class="btn small">${ic("globo")} Avvia verifica a pagamento</button>
    </details>`;
  }
  const cls = v.verdetto === "originale" ? "ok" : v.verdetto === "già esistente" ? "bad" : "mid";
  return `<article class="card">
    <div class="row-between"><h3>🌐 Verifica online</h3><span class="chip chip-${cls}">${esc(v.verdetto)} · ${v.punteggio}/10</span></div>
    <p>${esc(v.sintesi)}</p>
    ${
      v.simili.length
        ? `<p><strong>Battute simili trovate:</strong></p><ul class="simili">${v.simili.map((s) => `<li>${linkEsterno(s.url, s.descrizione)}</li>`).join("")}</ul>`
        : `<p class="nota">Nessuna battuta simile trovata online.</p>`
    }
    ${
      v.fonti.length
        ? `<details><summary>Fonti consultate (${v.fonti.length})</summary><ul class="fonti">${v.fonti.map((f) => `<li>${linkEsterno(f.url, f.titolo)}</li>`).join("")}</ul></details>`
        : ""
    }
    <p class="nota">${v.ricerche} ricerche · ${new Date(v.data).toLocaleDateString("it-IT")}. Non trovare nulla non garantisce che la battuta sia inedita.</p>
    <button id="verificaBtn" class="btn small">${ic("ricarica")} Ripeti verifica</button>
  </article>`;
}

// ---------- Dettaglio ----------

function viewDettaglio(id: string) {
  const b = getBattute().find((x) => x.id === id);
  if (!b) {
    location.hash = "#/repertorio";
    return;
  }
  const a = b.analisi;
  const loading = inAnalisi.has(id);

  const variante = (k: "piu_veloce" | "piu_articolata" | "piu_divertente", label: string) =>
    a
      ? `<article class="card var">
          <h3>${label}</h3>
          <p class="battuta">${esc(a[k].testo)}</p>
          <p class="nota">${esc(a[k].spiegazione)}</p>
          <button class="btn small" data-usa="${k}">${ic("spunta")} Usa questa versione</button>
        </article>`
      : "";

  shell(
    "rep",
    `
    <header class="top row-between">
      <a href="#/repertorio" class="back">‹ Repertorio</a>
      <button id="pref" class="icon-btn" aria-label="Preferita">${b.preferita ? "★" : "☆"}</button>
    </header>
    <h2 class="titolo">${esc(a?.titolo ?? b.titolo ?? "Battuta senza titolo")}</h2>
    <div class="chips">
      ${a ? `<span class="chip">${esc(a.tipologia)}</span>` : ""}
      <span class="chip">⏱ ${formatDurata(durataBattuta(b))}</span>
      ${a ? `<span class="chip">Black humor ${meterBH(a.black_humor)}</span>` : ""}
      ${a?.scorrettezza !== undefined ? `<span class="chip">Scorrettezza ${meterSc(a.scorrettezza)}</span>` : ""}
      ${badgeOriginalita(b)}
      ${badgeOnline(b)}
    </div>

    <article class="card">
      <div class="row-between"><h3>Testo</h3><button id="modifica" class="btn ghost small">${ic("matita")} Modifica</button></div>
      <p id="testoView" class="battuta big">${esc(b.testo)}</p>
      <div id="testoEdit" class="hidden">
        <textarea id="testoTa" rows="6">${esc(b.testo)}</textarea>
        <div class="row"><button id="salvaTesto" class="btn primary small">${ic("spunta")} Salva</button><button id="annulla" class="btn ghost small">${ic("chiudi")} Annulla</button></div>
      </div>
      ${a && a.correzioni.length ? `<details><summary>Correzioni (${a.correzioni.length})</summary><ul>${a.correzioni.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>` : ""}
      ${b.trascrizione !== b.testo ? `<details><summary>${b.fonte ? "Testo originale" : "Trascrizione originale"}</summary><p class="nota">${esc(b.trascrizione)}</p></details>` : ""}
      ${b.fonte ? `<p class="nota">📄 Importata da ${esc(b.fonte)}</p>` : ""}
    </article>

    ${
      loading
        ? `<div class="card loading"><div class="spinner"></div><p>Claude sta leggendo la battuta…</p></div>`
        : a
          ? ""
          : `<button id="analizzaBtn" class="btn primary block">${ic("magia")} Correggi e analizza con Claude</button>`
    }

    ${
      a
        ? `
      <h3 class="sezione">Suggerimenti</h3>
      ${variante("piu_veloce", "⚡ Più veloce")}
      ${variante("piu_articolata", "🧩 Più articolata")}
      ${variante("piu_divertente", "😂 Più divertente")}

      <h3 class="sezione">Valutazione</h3>
      <article class="card">
        <p><strong>Originalità:</strong> ${esc(a.originalita_motivazione)}</p>
        ${a.battute_simili_note ? `<p class="nota"><strong>Ricorda:</strong> ${esc(a.battute_simili_note)}</p>` : ""}
        <p><strong>Black humor ${a.black_humor}/5:</strong> ${esc(a.black_humor_motivazione)}</p>
        ${
          a.scorrettezza !== undefined
            ? `<p><strong>Scorrettezza ${a.scorrettezza}/5:</strong> ${esc(a.scorrettezza_motivazione ?? "")}</p>
               ${a.scorrettezza_bersagli?.length ? `<p class="nota"><strong>Bersagli:</strong> ${a.scorrettezza_bersagli.map(esc).join(", ")}</p>` : ""}`
            : `<p class="nota">Scorrettezza non ancora valutata: premi <strong>Rianalizza</strong>.</p>`
        }
        <p><strong>Temi:</strong> ${a.tag.map(esc).join(", ")}</p>
        ${b.durataRegistrazione ? `<p class="nota">Durata registrazione: ${formatDurata(b.durataRegistrazione)}</p>` : ""}
        <p class="nota">Questo giudizio di originalità si basa sulla conoscenza di Claude; la verifica online qui sotto cerca sul web.</p>
      </article>`
        : ""
    }

    ${sezioneInScaletta(b)}
    ${sezioneRicercaGratis(b)}
    ${a || b.verificaOnline ? sezioneVerifica(b) : ""}

    <div class="row wrap actions">
      ${a && !loading ? `<button id="rianalizza" class="btn small">${ic("ricarica")} Rianalizza</button>` : ""}
      <button id="esporta" class="btn small">${ic("esporta")} Esporta .txt</button>
      <button id="elimina" class="btn danger small">${ic("cestino")} Elimina</button>
    </div>`
  );

  const ricarica = () => viewDettaglio(id);

  $("#pref").addEventListener("click", () => {
    b.preferita = !b.preferita;
    upsertBattuta(b);
    ricarica();
  });
  $("#modifica").addEventListener("click", () => {
    $("#testoView").classList.add("hidden");
    $("#testoEdit").classList.remove("hidden");
  });
  $("#annulla").addEventListener("click", ricarica);
  $("#salvaTesto").addEventListener("click", () => {
    const v = ($("#testoTa") as HTMLTextAreaElement).value.trim();
    if (!v) return;
    b.testo = v;
    if (b.analisi) b.analisi.durata_stimata_secondi = durataDaTesto(v);
    upsertBattuta(b);
    toast("Testo aggiornato");
    ricarica();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-usa]").forEach((el) =>
    el.addEventListener("click", () => {
      const k = el.dataset.usa as "piu_veloce" | "piu_articolata" | "piu_divertente";
      if (!b.analisi) return;
      b.testo = b.analisi[k].testo;
      b.analisi.durata_stimata_secondi = durataDaTesto(b.testo);
      upsertBattuta(b);
      toast("Versione adottata. Premi Rianalizza per una nuova valutazione.");
      ricarica();
      window.scrollTo({ top: 0, behavior: "smooth" });
    })
  );
  app.querySelector("#analizzaBtn")?.addEventListener("click", () => analizza(id));
  app.querySelector("#rianalizza")?.addEventListener("click", () => analizza(id));
  app.querySelector("#verificaBtn")?.addEventListener("click", () => verifica(id));
  bindInScaletta(b, ricarica);
  app.querySelectorAll<HTMLButtonElement>("[data-verdetto]").forEach((el) =>
    el.addEventListener("click", () => {
      const v = el.dataset.verdetto as VerdettoOnline;
      // Tapping the selected verdict again clears it.
      b.verificaManuale = b.verificaManuale?.verdetto === v ? undefined : { verdetto: v, data: Date.now() };
      upsertBattuta(b);
      ricarica();
    })
  );
  $("#esporta").addEventListener("click", () => esportaTesto(`${nomeFile(a?.titolo ?? b.titolo ?? "battuta")}.txt`, battutaComeTesto(b)));
  $("#elimina").addEventListener("click", () => {
    if (!confirm("Eliminare definitivamente questa battuta?")) return;
    deleteBattuta(id);
    location.hash = "#/repertorio";
  });
}

// ---------- Repertorio ----------

type Raggruppa = "tipologia" | "intensita" | "scorrettezza" | "durata" | "nessuno";
type Ordina = "recenti" | "durata" | "intensita" | "scorrettezza" | "originalita";

const filtri = {
  cerca: "",
  tipologia: "",
  bh: "",
  sc: "",
  evita: "",
  durata: "",
  soloPreferite: false,
  scaletta: "" as "" | "dentro" | "fuori",
  raggruppa: "tipologia" as Raggruppa,
  ordina: "recenti" as Ordina,
};

function viewRepertorio() {
  const tutte = getBattute();
  shell(
    "rep",
    `
    <header class="top"><h1>Repertorio</h1><p class="sub">${tutte.length} battute</p></header>
    ${(() => {
      const u = ultimaImportazione();
      return u
        ? `<article class="card ultima-import">
            <div class="row-between"><strong>${ic("importa")} Ultima importazione</strong><button id="chiudiImport" class="icon-btn small" aria-label="Nascondi">${ic("chiudi")}</button></div>
            <p class="nota">${u.ids.length} ${u.ids.length === 1 ? "battuta" : "battute"} da ${esc(u.file)} · ${new Date(u.quando).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
            <button id="annullaImport" class="btn danger block">${ic("indietro")} Annulla importazione</button>
          </article>`
        : "";
    })()}
    <section class="filtri">
      <input id="cerca" type="search" placeholder="Cerca nel testo o nei temi" value="${esc(filtri.cerca)}" />
      <div class="grid2">
        <select id="tipologia"><option value="">Tutte le tipologie</option>${TIPOLOGIE.map((t) => `<option ${filtri.tipologia === t ? "selected" : ""}>${t}</option>`).join("")}<option value="__none" ${filtri.tipologia === "__none" ? "selected" : ""}>Da analizzare</option></select>
        <select id="bh">
          <option value="">Black humor: tutti</option>
          <option value="0-1" ${filtri.bh === "0-1" ? "selected" : ""}>Leggero (0–1)</option>
          <option value="2-3" ${filtri.bh === "2-3" ? "selected" : ""}>Medio (2–3)</option>
          <option value="4-5" ${filtri.bh === "4-5" ? "selected" : ""}>Pesante (4–5)</option>
        </select>
        <select id="sc">
          <option value="">Scorrettezza: tutte</option>
          <option value="0-1" ${filtri.sc === "0-1" ? "selected" : ""}>Pulita (0–1)</option>
          <option value="2-3" ${filtri.sc === "2-3" ? "selected" : ""}>Pepata (2–3)</option>
          <option value="4-5" ${filtri.sc === "4-5" ? "selected" : ""}>Molto scorretta (4–5)</option>
        </select>
        <select id="evita">
          <option value="">Bersagli: tutti</option>
          ${BERSAGLI.map((x) => `<option value="${x}" ${filtri.evita === x ? "selected" : ""}>Evita: ${x}</option>`).join("")}
        </select>
        <select id="durata">
          <option value="">Durata: tutte</option>
          <option value="breve" ${filtri.durata === "breve" ? "selected" : ""}>Brevi (≤15s)</option>
          <option value="media" ${filtri.durata === "media" ? "selected" : ""}>Medie (16–60s)</option>
          <option value="lunga" ${filtri.durata === "lunga" ? "selected" : ""}>Lunghe (&gt;60s)</option>
        </select>
        <select id="raggruppa">
          <option value="tipologia" ${filtri.raggruppa === "tipologia" ? "selected" : ""}>Raggruppa: tipologia</option>
          <option value="intensita" ${filtri.raggruppa === "intensita" ? "selected" : ""}>Raggruppa: black humor</option>
          <option value="scorrettezza" ${filtri.raggruppa === "scorrettezza" ? "selected" : ""}>Raggruppa: scorrettezza</option>
          <option value="durata" ${filtri.raggruppa === "durata" ? "selected" : ""}>Raggruppa: durata</option>
          <option value="nessuno" ${filtri.raggruppa === "nessuno" ? "selected" : ""}>Nessun gruppo</option>
        </select>
        <select id="ordina">
          <option value="recenti" ${filtri.ordina === "recenti" ? "selected" : ""}>Ordina: più recenti</option>
          <option value="durata" ${filtri.ordina === "durata" ? "selected" : ""}>Ordina: più brevi</option>
          <option value="intensita" ${filtri.ordina === "intensita" ? "selected" : ""}>Ordina: più nere</option>
          <option value="scorrettezza" ${filtri.ordina === "scorrettezza" ? "selected" : ""}>Ordina: più scorrette</option>
          <option value="originalita" ${filtri.ordina === "originalita" ? "selected" : ""}>Ordina: più originali</option>
        </select>
        <select id="filtroScaletta">
          <option value="">Scalette: tutte</option>
          <option value="dentro" ${filtri.scaletta === "dentro" ? "selected" : ""}>In una scaletta</option>
          <option value="fuori" ${filtri.scaletta === "fuori" ? "selected" : ""}>Non ancora in scaletta</option>
        </select>
        <label class="check"><input id="pref" type="checkbox" ${filtri.soloPreferite ? "checked" : ""}/> Solo ★</label>
      </div>
    </section>
    ${(() => {
      const n = tutte.filter((b) => !b.analisi).length;
      return n && getImpostazioni().apiKey
        ? `<button id="analizzaTutte" class="btn primary block" ${blocco ? "disabled" : ""}>${ic("magia")} ${n === 1 ? "Analizza 1 battuta" : `Analizza ${n} battute`}<span class="btn-sub btn-sub-chiaro">ancora da analizzare</span></button>`
        : "";
    })()}
    <div id="lista"></div>
    <button id="esportaTutto" class="btn small block">${ic("esporta")} Esporta le battute visibili (.txt)</button>`
  );

  const bind = (sel: string, key: keyof typeof filtri, ev = "change") =>
    $(sel).addEventListener(ev, (e) => {
      const el = e.target as HTMLInputElement;
      (filtri as Record<string, unknown>)[key] = el.type === "checkbox" ? el.checked : el.value;
      disegnaLista();
    });
  bind("#cerca", "cerca", "input");
  bind("#tipologia", "tipologia");
  bind("#bh", "bh");
  bind("#sc", "sc");
  bind("#evita", "evita");
  bind("#durata", "durata");
  bind("#raggruppa", "raggruppa");
  bind("#ordina", "ordina");
  bind("#pref", "soloPreferite");
  bind("#filtroScaletta", "scaletta");

  let visibili: Battuta[] = [];

  function disegnaLista() {
    const q = filtri.cerca.trim().toLowerCase();
    // Which setlists each joke is in, for the highlight and the filter.
    const scalettePer = new Map<string, string[]>();
    for (const sc of getScalette()) for (const id of sc.battute) scalettePer.set(id, [...(scalettePer.get(id) ?? []), sc.nome]);

    visibili = getBattute().filter((b) => {
      const a = b.analisi;
      if (filtri.soloPreferite && !b.preferita) return false;
      if (filtri.scaletta === "dentro" && !scalettePer.has(b.id)) return false;
      if (filtri.scaletta === "fuori" && scalettePer.has(b.id)) return false;
      if (filtri.tipologia === "__none" && a) return false;
      if (filtri.tipologia && filtri.tipologia !== "__none" && a?.tipologia !== filtri.tipologia) return false;
      if (filtri.bh) {
        if (!a) return false;
        const [lo, hi] = filtri.bh.split("-").map(Number);
        if (a.black_humor < lo || a.black_humor > hi) return false;
      }
      if (filtri.sc) {
        if (a?.scorrettezza === undefined) return false;
        const [lo, hi] = filtri.sc.split("-").map(Number);
        if (a.scorrettezza < lo || a.scorrettezza > hi) return false;
      }
      // "Evita" keeps jokes not yet rated for scorrettezza; their row shows no "scorretto" meter.
      if (filtri.evita && a?.scorrettezza_bersagli?.includes(filtri.evita as never)) return false;
      if (filtri.durata && fasciaDurata(durataBattuta(b)) !== filtri.durata) return false;
      if (q) {
        const hay = [b.testo, a?.titolo, a?.tag.join(" "), a?.tipologia].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorters: Record<Ordina, (x: Battuta, y: Battuta) => number> = {
      recenti: (x, y) => y.creata - x.creata,
      durata: (x, y) => durataBattuta(x) - durataBattuta(y),
      intensita: (x, y) => (y.analisi?.black_humor ?? -1) - (x.analisi?.black_humor ?? -1),
      scorrettezza: (x, y) => (y.analisi?.scorrettezza ?? -1) - (x.analisi?.scorrettezza ?? -1),
      originalita: (x, y) => (y.analisi?.originalita_punteggio ?? 0) - (x.analisi?.originalita_punteggio ?? 0),
    };
    visibili.sort(sorters[filtri.ordina]);

    const gruppoDi = (b: Battuta): string => {
      const a = b.analisi;
      switch (filtri.raggruppa) {
        case "tipologia":
          return a?.tipologia ?? "da analizzare";
        case "intensita":
          return a ? `Black humor ${a.black_humor}/5` : "da analizzare";
        case "scorrettezza":
          return !a ? "da analizzare" : a.scorrettezza === undefined ? "da rianalizzare" : `Scorrettezza ${a.scorrettezza}/5`;
        case "durata":
          return { breve: "Brevi (≤15s)", media: "Medie (16–60s)", lunga: "Lunghe (>60s)" }[fasciaDurata(durataBattuta(b))];
        default:
          return "";
      }
    };

    const gruppi = new Map<string, Battuta[]>();
    for (const b of visibili) {
      const g = gruppoDi(b);
      if (!gruppi.has(g)) gruppi.set(g, []);
      gruppi.get(g)!.push(b);
    }
    const chiavi = [...gruppi.keys()].sort((x, y) => {
      if (filtri.raggruppa === "tipologia") return TIPOLOGIE.indexOf(x as never) - TIPOLOGIE.indexOf(y as never);
      return x.localeCompare(y, "it", { numeric: true });
    });

    const totale = visibili.reduce((s, b) => s + durataBattuta(b), 0);
    const lista = $("#lista");
    if (!visibili.length) {
      lista.innerHTML = `<p class="vuoto">${getBattute().length ? "Nessuna battuta con questi filtri." : "Ancora nessuna battuta. Vai su Registra e premi il microfono."}</p>`;
      return;
    }
    lista.innerHTML =
      `<p class="totale">${visibili.length} battute · materiale per circa ${formatDurata(totale)}</p>` +
      chiavi
        .map((g) => {
          const items = gruppi.get(g)!;
          const dur = items.reduce((s, b) => s + durataBattuta(b), 0);
          return `${g ? `<h3 class="gruppo">${esc(g)} <span>${items.length} · ${formatDurata(dur)}</span></h3>` : ""}
            ${items
              .map(
                (b) => {
                  const sc = scalettePer.get(b.id);
                  return `<a class="item ${sc ? "in-scaletta" : ""}" href="#/battuta/${encodeURIComponent(b.id)}">
                  <div class="item-top"><strong>${b.preferita ? "★ " : ""}${esc((b.analisi?.titolo ?? b.titolo) ?? "Da analizzare")}</strong><span>${formatDurata(durataBattuta(b))}</span></div>
                  <p>${esc(b.testo.length > 140 ? b.testo.slice(0, 140) + "…" : b.testo)}</p>
                  ${sc ? `<div class="item-scalette">${ic("lista")}<span>${esc(sc.slice(0, 2).join(" · "))}${sc.length > 2 ? ` +${sc.length - 2}` : ""}</span></div>` : ""}
                  <div class="chips small">${metriCompatti(b)}${badgeOriginalita(b)}${badgeOnline(b)}</div>
                </a>`;
                }
              )
              .join("")}`;
        })
        .join("");
  }

  disegnaLista();

  app.querySelector("#annullaImport")?.addEventListener("click", () => {
    const u = ultimaImportazione();
    if (!u) return;
    if (!confirm(`Annullare l'importazione da ${u.file}? Le ${u.ids.length} battute importate verranno eliminate (anche se nel frattempo le hai analizzate o messe in scaletta).`)) return;
    if (blocco) blocco.fermato = true; // stop a batch analysis of these jokes
    for (const id of u.ids) deleteBattuta(id);
    dimenticaImportazione();
    if (filtri.tipologia === "__none") filtri.tipologia = "";
    toast(`Importazione annullata: eliminate ${u.ids.length} battute`);
    viewRepertorio();
  });
  app.querySelector("#chiudiImport")?.addEventListener("click", () => {
    dimenticaImportazione();
    app.querySelector(".ultima-import")?.remove();
  });

  app.querySelector("#analizzaTutte")?.addEventListener("click", () => {
    const ids = getBattute().filter((b) => !b.analisi).map((b) => b.id);
    if (!confirm(`Analizzare ${ids.length} battute con Claude, una dopo l'altra? Ogni analisi ha il suo costo (pochi centesimi l'una).`)) return;
    void analizzaInBlocco(ids);
  });

  $("#esportaTutto").addEventListener("click", () => {
    if (!visibili.length) return toast("Nessuna battuta da esportare.", true);
    const sep = "\n\n==============================\n\n";
    esportaTesto(`repertorio-${new Date().toISOString().slice(0, 10)}.txt`, visibili.map(battutaComeTesto).join(sep));
  });
}

// ---------- Impostazioni ----------

function viewImpostazioni() {
  const imp = getImpostazioni();
  shell(
    "imp",
    `
    <header class="top"><h1>Impostazioni</h1></header>
    <article class="card">
      <label class="lbl" for="key">API key di Anthropic</label>
      <input id="key" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(imp.apiKey)}" />
      <p class="nota">Creala su console.anthropic.com → API Keys. Resta salvata solo su questo telefono e viene inviata solo ad Anthropic.</p>

      <label class="lbl" for="modello">Modello</label>
      <select id="modello">${MODELLI.map((m) => `<option value="${m.id}" ${imp.modello === m.id ? "selected" : ""}>${m.nome}</option>`).join("")}</select>

      <label class="lbl" for="sforzo">Profondità di analisi</label>
      <select id="sforzo">
        <option value="low" ${imp.sforzo === "low" ? "selected" : ""}>Rapida</option>
        <option value="medium" ${imp.sforzo === "medium" ? "selected" : ""}>Normale</option>
        <option value="high" ${imp.sforzo === "high" ? "selected" : ""}>Approfondita (più lenta)</option>
      </select>

      <label class="lbl" for="stile">Il tuo stile comico (facoltativo)</label>
      <textarea id="stile" rows="4" placeholder="Es. stand-up autobiografica, ritmo lento, molto cinico, uso il dialetto romano, pubblico 25–45 anni…">${esc(imp.stileComico)}</textarea>
      <p class="nota">Claude lo usa per proporre riscritture che suonino come te.</p>

      <label class="check toggle"><input id="autoVerifica" type="checkbox" ${imp.verificaAutomatica ? "checked" : ""}/> Verifica automatica con Claude dopo ogni analisi (a pagamento)</label>
      <p class="nota">Se spenta (consigliato), in ogni battuta trovi le ricerche gratuite già pronte e puoi lanciare la verifica a pagamento solo quando serve.</p>

      <button id="salvaImp" class="btn primary block">${ic("spunta")} Salva</button>
    </article>

    <article class="card" id="cardSync">${cardSync()}</article>

    <article class="card">
      <h3>Backup</h3>
      <p class="nota">Esporta un backup ogni tanto: è la tua copia di sicurezza, anche con la sincronizzazione attiva.</p>
      <div class="row wrap">
        <button id="backup" class="btn small">${ic("esporta")} Esporta backup</button>
        <label class="btn small">${ic("importa")} Importa backup<input id="importa" type="file" accept=".json,application/json" hidden /></label>
      </div>
    </article>
    <p class="nota versione">Sacrilegon · versione del ${versioneLeggibile()}</p>`
  );

  bindSync();

  $("#salvaImp").addEventListener("click", () => {
    const nuove: Impostazioni = {
      apiKey: ($("#key") as HTMLInputElement).value.trim(),
      modello: ($("#modello") as HTMLSelectElement).value,
      sforzo: ($("#sforzo") as HTMLSelectElement).value as Impostazioni["sforzo"],
      stileComico: ($("#stile") as HTMLTextAreaElement).value,
      verificaAutomatica: ($("#autoVerifica") as HTMLInputElement).checked,
    };
    saveImpostazioni(nuove);
    toast("Impostazioni salvate");
  });

  $("#backup").addEventListener("click", async () => {
    const file = new File([JSON.stringify({ versione: 2, battute: getBattute(), scalette: getScalette() }, null, 2)], `sacrilegon-backup-${new Date().toISOString().slice(0, 10)}.json`, {
      type: "application/json",
    });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
  });

  $("#importa").addEventListener("change", async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const json = JSON.parse(await f.text()) as Battuta[] | { battute: Battuta[]; scalette?: Scaletta[] };
      // Older backups are a bare array of jokes.
      const dati = Array.isArray(json) ? json : json.battute;
      const scaletteImp = Array.isArray(json) ? [] : (json.scalette ?? []);
      if (!Array.isArray(dati) || dati.some((b) => typeof b.id !== "string" || typeof b.testo !== "string")) throw new Error();
      if (!Array.isArray(scaletteImp) || scaletteImp.some((x) => typeof x.id !== "string" || !Array.isArray(x.battute))) throw new Error();
      const esistenti = getBattute();
      const ids = new Set(esistenti.map((b) => b.id));
      const nuove = dati.filter((b) => !ids.has(b.id));
      saveBattute([...nuove, ...esistenti].sort((x, y) => y.creata - x.creata));
      const scEsistenti = getScalette();
      const scIds = new Set(scEsistenti.map((x) => x.id));
      const scNuove = scaletteImp.filter((x) => !scIds.has(x.id));
      saveScalette([...scNuove, ...scEsistenti]);
      caricaTutto();
      toast(`Importate ${nuove.length} battute${scNuove.length ? ` e ${scNuove.length} scalette` : ""}`);
    } catch {
      toast("File di backup non valido.", true);
    }
  });
}

// ---------- sync UI ----------

function cardSync(): string {
  if (!syncConfigurata()) {
    return `<h3>🔄 Sincronizzazione</h3>
      <p class="nota">Non ancora configurata: per ora battute e scalette restano solo su questo dispositivo.</p>`;
  }
  const s = infoSync();
  if (s.email) {
    const etichetta =
      s.stato === "sincronizzata"
        ? `✓ Sincronizzata${s.ultima ? ` · ${new Date(s.ultima).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : ""}`
        : s.stato === "connessione"
          ? "Sincronizzazione in corso…"
          : s.stato === "errore"
            ? `⚠ ${esc(s.messaggio)}`
            : "";
    return `<h3>🔄 Sincronizzazione</h3>
      <p>Connesso come <strong>${esc(s.email)}</strong></p>
      <p class="nota">${etichetta}</p>
      <p class="nota">Battute, scalette e impostazioni si aggiornano su tutti i dispositivi collegati a questo account, anche offline (si sincronizzano appena torna la rete). La API key di Claude resta su ogni dispositivo e va inserita su ciascuno.</p>
      <button id="syncEsci" class="btn small">${ic("esci")} Esci da questo dispositivo</button>`;
  }
  return `<h3>🔄 Sincronizzazione</h3>
    <p class="nota">Collega telefono e tablet allo stesso account per avere ovunque battute, scalette e impostazioni. Le battute già presenti su questo dispositivo vengono unite a quelle dell'account.</p>
    <label class="lbl" for="syncEmail">Email</label>
    <input id="syncEmail" type="email" autocomplete="username" inputmode="email" />
    <label class="lbl" for="syncPw">Password</label>
    <input id="syncPw" type="password" autocomplete="current-password" />
    <div class="row wrap" style="margin-top:12px">
      <button id="syncAccedi" class="btn primary small">${ic("entra")} Accedi</button>
      <button id="syncCrea" class="btn small">${ic("utente")} Crea account</button>
      <button id="syncReset" class="btn ghost small">${ic("chiave")} Password dimenticata</button>
    </div>
    ${s.stato === "errore" ? `<p class="nota">⚠ ${esc(s.messaggio)}</p>` : ""}`;
}

function bindSync() {
  const valori = () => ({
    email: (app.querySelector("#syncEmail") as HTMLInputElement | null)?.value ?? "",
    pw: (app.querySelector("#syncPw") as HTMLInputElement | null)?.value ?? "",
  });
  const esegui = async (btn: Element | null, fn: () => Promise<void>, ok: string) => {
    if (!btn) return;
    btn.addEventListener("click", async () => {
      (btn as HTMLButtonElement).disabled = true;
      try {
        await fn();
        toast(ok);
      } catch (e) {
        toast((e as Error).message, true);
      } finally {
        (btn as HTMLButtonElement).disabled = false;
      }
    });
  };
  void esegui(app.querySelector("#syncAccedi"), () => accedi(valori().email, valori().pw), "Accesso effettuato: sincronizzazione avviata");
  void esegui(app.querySelector("#syncCrea"), () => registrati(valori().email, valori().pw), "Account creato: sincronizzazione avviata");
  void esegui(
    app.querySelector("#syncReset"),
    async () => {
      if (!valori().email) throw new Error("Scrivi prima la tua email.");
      await recuperaPassword(valori().email);
    },
    "Ti ho inviato un'email per reimpostare la password"
  );
  void esegui(app.querySelector("#syncEsci"), () => esci(), "Disconnesso. I dati restano su questo dispositivo.");
}

// Sync status changes: refresh the card if Settings is open.
window.addEventListener(EVENTO_STATO, () => {
  const card = app.querySelector("#cardSync");
  if (!card || card.contains(document.activeElement)) return;
  card.innerHTML = cardSync();
  bindSync();
});

// Data arrived from another device: redraw, unless the user is busy here.
window.addEventListener(EVENTO_DATI, () => {
  const h = location.hash || "#/";
  const occupato =
    !!dettaturaAttiva ||
    h.startsWith("#/palco/") ||
    h === "#/" ||
    document.activeElement instanceof HTMLInputElement ||
    document.activeElement instanceof HTMLTextAreaElement ||
    !!app.querySelector(".picker:not(.hidden)") ||
    !!app.querySelector("#testoEdit:not(.hidden)");
  if (!occupato) router();
});

// ---------- boot ----------

router();
void avviaSync();

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  // updateViaCache "none": the browser always re-downloads sw.js to look for a new version.
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {});
}
if (import.meta.env.PROD) avviaControlloAggiornamenti();
