// Setlists: pick jokes from the repertoire and order them by dragging.
import Sortable from "sortablejs";
import {
  BERSAGLI,
  type Battuta,
  type Scaletta,
  deleteScaletta,
  durataBattuta,
  formatDurata,
  getBattute,
  getScaletta,
  getScalette,
  nuovaScaletta,
  upsertScaletta,
} from "./store";
import { palcoInCorso } from "./palco";
import { $, app, esc, ic, esportaTesto, metriCompatti, nomeFile, shell, toast } from "./ui";

function orologio(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Jokes of a setlist in order, skipping ids whose joke no longer exists. */
function battuteDi(sc: Scaletta): Battuta[] {
  const per = new Map(getBattute().map((b) => [b.id, b]));
  return sc.battute.flatMap((id) => (per.has(id) ? [per.get(id)!] : []));
}

function chiediNome(predefinito = ""): string | null {
  const n = prompt("Nome della scaletta (es. Open mic Milano, Spettacolo 2027)", predefinito);
  return n && n.trim() ? n.trim().slice(0, 60) : null;
}

// ---------- elenco scalette ----------

export function viewScalette() {
  const scalette = getScalette();
  shell(
    "sca",
    `
    <header class="top"><h1>Scalette</h1><p class="sub">Ordina le battute per lo spettacolo</p></header>
    <button id="nuova" class="btn primary block">${ic("piu")} Nuova scaletta</button>
    <div class="lista-scalette">
      ${
        scalette.length
          ? scalette
              .map((sc) => {
                const bs = battuteDi(sc);
                const tot = bs.reduce((s, b) => s + durataBattuta(b), 0);
                return `<a class="item" href="#/scaletta/${encodeURIComponent(sc.id)}">
                  <div class="item-top"><strong>${esc(sc.nome)}</strong><span>${formatDurata(tot)}${sc.obiettivoMinuti ? ` / ${sc.obiettivoMinuti}m` : ""}</span></div>
                  <p>${bs.length} battute</p>
                </a>`;
              })
              .join("")
          : `<p class="vuoto">Nessuna scaletta. Creane una e aggiungi le battute dal repertorio.</p>`
      }
    </div>`
  );
  $("#nuova").addEventListener("click", () => {
    const nome = chiediNome();
    if (!nome) return;
    const sc = nuovaScaletta(nome);
    location.hash = `#/scaletta/${sc.id}`;
  });
}

// ---------- singola scaletta ----------

let sortable: Sortable | null = null;

export function viewScaletta(id: string) {
  const sc = getScaletta(id);
  if (!sc) {
    location.hash = "#/scalette";
    return;
  }
  shell(
    "sca",
    `
    <header class="top row-between">
      <a href="#/scalette" class="back">‹ Scalette</a>
      <button id="rinomina" class="btn ghost small">${ic("matita")} Rinomina</button>
    </header>
    <h2 class="titolo">${esc(sc.nome)}</h2>
    <div id="riepilogo"></div>
    <ol id="ordine" class="ordine"></ol>
    <button id="aggiungi" class="btn block">${ic("piu")} Aggiungi battute</button>
    ${sc.battute.length ? `<a class="btn primary block palco-entra big" href="#/palco/${encodeURIComponent(sc.id)}">${ic("microfono")} ${palcoInCorso(sc.id) ? "Riprendi modalità palco" : "Modalità palco"}</a>` : ""}
    <div class="row wrap actions">
      <label class="obiettivo">Obiettivo <input id="obiettivo" type="number" inputmode="numeric" min="1" max="240" value="${sc.obiettivoMinuti ?? ""}" placeholder="—" /> min</label>
      <button id="esporta" class="btn small">${ic("esporta")} Esporta .txt</button>
      <button id="elimina" class="btn danger small">${ic("cestino")} Elimina</button>
    </div>
    <div id="picker" class="picker hidden"></div>`
  );

  disegna(sc);

  $("#rinomina").addEventListener("click", () => {
    const nome = chiediNome(sc.nome);
    if (!nome) return;
    sc.nome = nome;
    upsertScaletta(sc);
    viewScaletta(id);
  });
  $("#obiettivo").addEventListener("change", (e) => {
    const v = parseInt((e.target as HTMLInputElement).value, 10);
    sc.obiettivoMinuti = Number.isFinite(v) && v > 0 ? Math.min(v, 240) : undefined;
    upsertScaletta(sc);
    disegna(sc);
  });
  $("#aggiungi").addEventListener("click", () => apriPicker(sc));
  $("#esporta").addEventListener("click", () => esportaTesto(`scaletta-${nomeFile(sc.nome)}.txt`, scalettaComeTesto(sc)));
  $("#elimina").addEventListener("click", () => {
    if (!confirm(`Eliminare la scaletta "${sc.nome}"? Le battute restano nel repertorio.`)) return;
    deleteScaletta(id);
    location.hash = "#/scalette";
  });
}

function disegna(sc: Scaletta) {
  const bs = battuteDi(sc);
  const tot = bs.reduce((s, b) => s + durataBattuta(b), 0);

  // Summary: running time vs target, plus the "temperature" of the set.
  const analizzate = bs.filter((b) => b.analisi);
  const conSc = analizzate.filter((b) => b.analisi!.scorrettezza !== undefined);
  const bhMedio = analizzate.length ? analizzate.reduce((s, b) => s + b.analisi!.black_humor, 0) / analizzate.length : 0;
  const scMax = conSc.length ? Math.max(...conSc.map((b) => b.analisi!.scorrettezza!)) : null;
  const bersagli = [...new Set(conSc.flatMap((b) => b.analisi!.scorrettezza_bersagli ?? []))];
  const obiettivo = sc.obiettivoMinuti ? sc.obiettivoMinuti * 60 : 0;
  const perc = obiettivo ? Math.min(100, Math.round((tot / obiettivo) * 100)) : 0;
  const diff = obiettivo ? tot - obiettivo : 0;

  $("#riepilogo").innerHTML = `
    <article class="card riepilogo">
      <div class="row-between"><strong>${bs.length} battute · ${formatDurata(tot)}</strong>${
        obiettivo ? `<span class="${diff > 0 ? "sopra" : ""}">${diff > 0 ? `+${formatDurata(diff)} oltre` : diff < 0 ? `mancano ${formatDurata(-diff)}` : "perfetto"}</span>` : ""
      }</div>
      ${obiettivo ? `<div class="barra"><div style="width:${perc}%" class="${diff > 0 ? "sopra" : ""}"></div></div>` : ""}
      ${
        analizzate.length
          ? `<p class="nota">Black humor medio ${bhMedio.toFixed(1)}/5${scMax !== null ? ` · scorrettezza max ${scMax}/5` : ""}${
              bersagli.length ? `<br>Bersagli: ${bersagli.map(esc).join(", ")}` : ""
            }</p>`
          : ""
      }
      ${bs.length - analizzate.length ? `<p class="nota">${bs.length - analizzate.length} battute non analizzate: durata stimata dal testo.</p>` : ""}
    </article>`;

  let t = 0;
  $("#ordine").innerHTML = bs.length
    ? bs
        .map((b, i) => {
          const inizio = t;
          t += durataBattuta(b);
          return `<li class="riga" data-id="${esc(b.id)}">
            <span class="maniglia" aria-label="Trascina per spostare">⠿</span>
            <div class="riga-corpo">
              <div class="item-top">
                <a href="#/battuta/${encodeURIComponent(b.id)}"><strong>${i + 1}. ${esc((b.analisi?.titolo ?? b.titolo) ?? b.testo.slice(0, 40))}</strong></a>
                <span>${orologio(inizio)} · ${formatDurata(durataBattuta(b))}</span>
              </div>
              <div class="chips small">${b.analisi ? `<span class="chip">${esc(b.analisi.tipologia)}</span>` : ""}${metriCompatti(b)}</div>
            </div>
            <button class="rimuovi" data-rimuovi="${esc(b.id)}" aria-label="Togli dalla scaletta">✕</button>
          </li>`;
        })
        .join("")
    : `<p class="vuoto">Scaletta vuota. Aggiungi le battute dal repertorio.</p>`;

  app.querySelectorAll<HTMLButtonElement>("[data-rimuovi]").forEach((el) =>
    el.addEventListener("click", () => {
      sc.battute = sc.battute.filter((x) => x !== el.dataset.rimuovi);
      upsertScaletta(sc);
      disegna(sc);
    })
  );

  sortable?.destroy();
  sortable = Sortable.create($("#ordine"), {
    handle: ".maniglia",
    animation: 150,
    delay: 0,
    ghostClass: "riga-fantasma",
    chosenClass: "riga-presa",
    forceFallback: true, // same touch behaviour on iOS and Android
    fallbackTolerance: 3,
    onEnd: () => {
      const ordine = [...$("#ordine").querySelectorAll<HTMLElement>("[data-id]")].map((el) => el.dataset.id!);
      // Keep ids of jokes missing from view (none normally) at the end rather than dropping them.
      sc.battute = [...ordine, ...sc.battute.filter((x) => !ordine.includes(x))];
      upsertScaletta(sc);
      disegna(sc); // refresh numbers and start times
    },
  });
}

// ---------- picker: add jokes from the repertoire ----------

function apriPicker(sc: Scaletta) {
  const picker = $("#picker");
  let cerca = "";
  let evita = "";
  let maxSc = 5;

  const render = () => {
    const presenti = new Set(sc.battute);
    const q = cerca.trim().toLowerCase();
    const candidate = getBattute().filter((b) => {
      if (presenti.has(b.id)) return false;
      const a = b.analisi;
      if (evita && a?.scorrettezza_bersagli?.includes(evita as never)) return false;
      // Not yet rated is not "clean": hide it when a ceiling is set.
      if (maxSc < 5 && (a?.scorrettezza === undefined || a.scorrettezza > maxSc)) return false;
      if (q && ![b.testo, a?.titolo, a?.tipologia, a?.tag.join(" ")].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
    $("#pickerLista").innerHTML = candidate.length
      ? candidate
          .map(
            (b) => `<div class="riga">
              <div class="riga-corpo">
                <div class="item-top"><strong>${esc((b.analisi?.titolo ?? b.titolo) ?? b.testo.slice(0, 40))}</strong><span>${formatDurata(durataBattuta(b))}</span></div>
                <div class="chips small">${b.analisi ? `<span class="chip">${esc(b.analisi.tipologia)}</span>` : ""}${metriCompatti(b)}</div>
              </div>
              <button class="btn small primary" data-add="${esc(b.id)}" aria-label="Aggiungi">${ic("piu")}</button>
            </div>`
          )
          .join("")
      : `<p class="vuoto">Nessuna battuta da aggiungere.</p>`;
    $("#pickerConta").textContent = `${sc.battute.length} in scaletta`;
    picker.querySelectorAll<HTMLButtonElement>("[data-add]").forEach((el) =>
      el.addEventListener("click", () => {
        sc.battute.push(el.dataset.add!);
        upsertScaletta(sc);
        render();
      })
    );
  };

  picker.innerHTML = `
    <div class="picker-testa row-between">
      <strong>Aggiungi battute</strong>
      <span id="pickerConta" class="nota"></span>
      <button id="pickerFine" class="btn primary small">${ic("spunta")} Fine</button>
    </div>
    <input id="pickerCerca" type="search" placeholder="Cerca" />
    <div class="grid2">
      <select id="pickerEvita"><option value="">Bersagli: tutti</option>${BERSAGLI.map((x) => `<option value="${x}">Evita: ${x}</option>`).join("")}</select>
      <select id="pickerSc">
        <option value="5">Scorrettezza: tutte</option>
        <option value="1">Max 1 (pulite)</option>
        <option value="3">Max 3</option>
      </select>
    </div>
    <div id="pickerLista" class="picker-lista"></div>`;
  picker.classList.remove("hidden");
  document.body.classList.add("no-scroll");

  $("#pickerCerca").addEventListener("input", (e) => {
    cerca = (e.target as HTMLInputElement).value;
    render();
  });
  $("#pickerEvita").addEventListener("change", (e) => {
    evita = (e.target as HTMLSelectElement).value;
    render();
  });
  $("#pickerSc").addEventListener("change", (e) => {
    maxSc = parseInt((e.target as HTMLSelectElement).value, 10);
    render();
  });
  $("#pickerFine").addEventListener("click", () => {
    picker.classList.add("hidden");
    document.body.classList.remove("no-scroll");
    disegna(sc);
  });
  render();
}

// ---------- export ----------

function scalettaComeTesto(sc: Scaletta): string {
  const bs = battuteDi(sc);
  const tot = bs.reduce((s, b) => s + durataBattuta(b), 0);
  const righe = [sc.nome, `${bs.length} battute · ${formatDurata(tot)}${sc.obiettivoMinuti ? ` (obiettivo ${sc.obiettivoMinuti} min)` : ""}`, ""];
  let t = 0;
  bs.forEach((b, i) => {
    righe.push(`${i + 1}. [${orologio(t)}] ${(b.analisi?.titolo ?? b.titolo) ?? "Battuta"} (${formatDurata(durataBattuta(b))})`, b.testo, "");
    t += durataBattuta(b);
  });
  return righe.join("\n");
}

// ---------- from a joke's page ----------

/** Card on the joke page: which setlists contain it, and quick add buttons. */
export function sezioneInScaletta(b: Battuta): string {
  const scalette = getScalette();
  const dentro = scalette.filter((s) => s.battute.includes(b.id));
  const fuori = scalette.filter((s) => !s.battute.includes(b.id));
  return `<article class="card">
    <h3>📋 Scalette</h3>
    ${dentro.length ? `<p class="nota">In: ${dentro.map((s) => `<a href="#/scaletta/${encodeURIComponent(s.id)}">${esc(s.nome)}</a>`).join(", ")}</p>` : ""}
    <div class="row wrap">
      ${fuori.map((s) => `<button class="btn small" data-in-scaletta="${esc(s.id)}">${ic("piu")} ${esc(s.nome)}</button>`).join("")}
      <button class="btn small ghost" data-in-scaletta="__nuova">${ic("lista")} Nuova scaletta</button>
    </div>
  </article>`;
}

export function bindInScaletta(b: Battuta, ricarica: () => void) {
  app.querySelectorAll<HTMLButtonElement>("[data-in-scaletta]").forEach((el) =>
    el.addEventListener("click", () => {
      let sc: Scaletta | undefined;
      if (el.dataset.inScaletta === "__nuova") {
        const nome = chiediNome();
        if (!nome) return;
        sc = nuovaScaletta(nome);
      } else {
        sc = getScaletta(el.dataset.inScaletta!);
      }
      if (!sc) return;
      if (!sc.battute.includes(b.id)) sc.battute.push(b.id);
      upsertScaletta(sc);
      toast(`Aggiunta a "${sc.nome}"`);
      ricarica();
    })
  );
}
