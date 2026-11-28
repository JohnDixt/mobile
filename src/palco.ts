// Stage mode: full-screen, big type, screen kept awake, show timer.
// State is persisted so a reload or a locked phone resumes the show where it was.
import { type Battuta, durataBattuta, getBattute, getScaletta } from "./store";
import { $, app, esc } from "./ui";

interface StatoPalco {
  scalettaId: string;
  indice: number;
  avviato: number | null; // timestamp of timer start, null = not started
  pausaDal: number | null; // timestamp pause began
  pausaTot: number; // ms spent paused
  inizioBattuta: number; // show-elapsed ms when the current joke started
  ritardo: number | null; // ms ahead(-)/behind(+) plan when the current joke started
}

interface Preferenze {
  dimensione: number; // font scale
  soloTitoli: boolean;
}

const K_STATO = "battute.palco.stato.v1";
const K_PREF = "battute.palco.pref.v1";

function leggi<T>(k: string, fallback: T): T {
  try {
    const r = localStorage.getItem(k);
    return r ? { ...fallback, ...(JSON.parse(r) as T) } : fallback;
  } catch {
    return fallback;
  }
}
function scrivi(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* stage mode keeps working without persistence */
  }
}

let tick: number | undefined;
let wakeLock: WakeLockSentinel | null = null;
let attivo = false;

function mmss(ms: number): string {
  const neg = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  return `${neg ? "-" : ""}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function trascorso(st: StatoPalco, ora = Date.now()): number {
  if (!st.avviato) return 0;
  const fine = st.pausaDal ?? ora;
  return Math.max(0, fine - st.avviato - st.pausaTot);
}

async function tieniAcceso() {
  try {
    if ("wakeLock" in navigator && document.visibilityState === "visible") {
      wakeLock = await navigator.wakeLock.request("screen");
    }
  } catch {
    wakeLock = null;
  }
}

function suVisibilita() {
  // The OS drops the wake lock when the app is hidden; take it back on return.
  if (attivo && document.visibilityState === "visible") void tieniAcceso();
}

/** Called by the router on every navigation away from stage mode. */
export function chiudiPalco() {
  if (!attivo) return;
  attivo = false;
  clearInterval(tick);
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
  document.removeEventListener("visibilitychange", suVisibilita);
  document.body.classList.remove("palco-on");
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

export function viewPalco(id: string) {
  const sc = getScaletta(id);
  const per = new Map(getBattute().map((b) => [b.id, b]));
  const bs: Battuta[] = sc ? sc.battute.flatMap((x) => (per.has(x) ? [per.get(x)!] : [])) : [];
  if (!sc || !bs.length) {
    location.hash = sc ? `#/scaletta/${id}` : "#/scalette";
    return;
  }

  let st = leggi<StatoPalco | null>(K_STATO, null);
  if (!st || st.scalettaId !== id) {
    st = { scalettaId: id, indice: 0, avviato: null, pausaDal: null, pausaTot: 0, inizioBattuta: 0, ritardo: null };
  }
  st.indice = Math.min(st.indice, bs.length - 1);
  const pref = leggi<Preferenze>(K_PREF, { dimensione: 1, soloTitoli: false });

  attivo = true;
  document.body.classList.add("palco-on");
  document.addEventListener("visibilitychange", suVisibilita);
  void tieniAcceso();

  const inizioPianificato = (i: number) => bs.slice(0, i).reduce((s, b) => s + durataBattuta(b) * 1000, 0);
  const totalePianificato = inizioPianificato(bs.length);
  const obiettivoMs = sc.obiettivoMinuti ? sc.obiettivoMinuti * 60_000 : totalePianificato;

  app.innerHTML = `
    <div class="palco" style="--scala:${pref.dimensione}">
      <header class="palco-testa">
        <button id="esci" class="palco-btn" aria-label="Esci">✕</button>
        <div class="palco-tempo">
          <div id="tempo" class="tempo">0:00</div>
          <div id="tempoInfo" class="tempo-info"></div>
        </div>
        <button id="play" class="palco-btn play" aria-label="Avvia timer">▶</button>
      </header>
      <div class="palco-barra"><div id="barra"></div></div>
      <p id="avvisoSchermo" class="palco-avviso hidden">Questo browser non può tenere lo schermo acceso: disattiva il blocco automatico del telefono prima di salire.</p>
      <main id="scena" class="scena"></main>
      <div id="elenco" class="palco-elenco hidden"></div>
      <footer class="palco-piede">
        <div class="palco-strumenti">
          <button id="meno" class="palco-btn small" aria-label="Testo più piccolo">A−</button>
          <button id="piu" class="palco-btn small" aria-label="Testo più grande">A+</button>
          <button id="modo" class="palco-btn small">${pref.soloTitoli ? "Testo" : "Solo titoli"}</button>
          <button id="lista" class="palco-btn small">Elenco</button>
        </div>
        <div class="palco-nav">
          <button id="prec" class="palco-nav-btn">‹ Indietro</button>
          <button id="succ" class="palco-nav-btn avanti">Avanti ›</button>
        </div>
      </footer>
    </div>`;

  const salva = () => scrivi(K_STATO, st);

  const disegnaScena = () => {
    const b = bs[st!.indice];
    const dopo = bs[st!.indice + 1];
    const titolo = (b.analisi?.titolo ?? b.titolo) ?? `Battuta ${st!.indice + 1}`;
    $("#scena").innerHTML = `
      <div class="scena-num">${st!.indice + 1} / ${bs.length} · ${mmssSec(durataBattuta(b))}</div>
      <h1 class="scena-titolo">${esc(titolo)}</h1>
      ${pref.soloTitoli ? "" : `<p class="scena-testo">${esc(b.testo)}</p>`}
      <div class="scena-dopo">${dopo ? `Dopo: <strong>${esc((dopo.analisi?.titolo ?? dopo.titolo) ?? dopo.testo.slice(0, 40))}</strong>` : "Ultima battuta: chiudi forte!"}</div>`;
    ($("#prec") as HTMLButtonElement).disabled = st!.indice === 0;
    ($("#succ") as HTMLButtonElement).textContent = dopo ? "Avanti ›" : "Fine ✓";
    $("#scena").scrollTop = 0;
  };

  const aggiornaTempo = () => {
    const t = trascorso(st!);
    const tBattuta = t - st!.inizioBattuta;
    const durMs = durataBattuta(bs[st!.indice]) * 1000;
    const tempo = $("#tempo");
    tempo.textContent = mmss(t);
    tempo.className = "tempo" + (t > obiettivoMs ? " oltre" : t > obiettivoMs * 0.9 ? " quasi" : "") + (st!.pausaDal ? " pausa" : "");

    const parti: string[] = [];
    const resta = obiettivoMs - t;
    parti.push(resta >= 0 ? `resta ${mmss(resta)}${sc.obiettivoMinuti ? "" : " (stimato)"}` : `oltre di ${mmss(-resta)}`);
    if (st!.avviato) {
      parti.push(`battuta ${mmss(tBattuta)}${tBattuta > durMs * 1.5 && durMs > 0 ? " ⚠" : ""}`);
      if (st!.ritardo !== null && Math.abs(st!.ritardo) >= 15_000) {
        parti.push(st!.ritardo > 0 ? `ritardo ${mmss(st!.ritardo)}` : `anticipo ${mmss(-st!.ritardo)}`);
      }
    } else {
      parti.push("premi ▶ quando sali sul palco");
    }
    if (st!.pausaDal) parti.unshift("IN PAUSA");
    $("#tempoInfo").textContent = parti.join(" · ");
    ($("#barra") as HTMLElement).style.width = `${Math.min(100, (t / obiettivoMs) * 100)}%`;
    $("#barra").className = t > obiettivoMs ? "oltre" : "";
    const play = $("#play");
    play.textContent = !st!.avviato || st!.pausaDal ? "▶" : "❚❚";
    play.setAttribute("aria-label", !st!.avviato || st!.pausaDal ? "Avvia timer" : "Pausa");
  };

  const vai = (nuovo: number) => {
    if (nuovo < 0 || nuovo >= bs.length) return;
    st!.indice = nuovo;
    const t = trascorso(st!);
    st!.inizioBattuta = t;
    st!.ritardo = st!.avviato ? t - inizioPianificato(nuovo) : null;
    salva();
    disegnaScena();
    aggiornaTempo();
  };

  $("#play").addEventListener("click", () => {
    const ora = Date.now();
    if (!st!.avviato) {
      st!.avviato = ora;
      st!.inizioBattuta = 0;
      st!.ritardo = -inizioPianificato(st!.indice);
      // Full screen where the browser allows it (Android); iOS ignores it, the PWA is already full screen.
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else if (st!.pausaDal) {
      st!.pausaTot += ora - st!.pausaDal;
      st!.pausaDal = null;
    } else {
      st!.pausaDal = ora;
    }
    salva();
    aggiornaTempo();
  });

  $("#prec").addEventListener("click", () => vai(st!.indice - 1));
  $("#succ").addEventListener("click", () => {
    if (st!.indice < bs.length - 1) return vai(st!.indice + 1);
    fine();
  });

  const fine = () => {
    const t = trascorso(st!);
    if (st!.avviato && !st!.pausaDal) st!.pausaDal = Date.now();
    salva();
    aggiornaTempo();
    if (confirm(`Fine scaletta${t ? ` in ${mmss(t)}` : ""}. Uscire dalla modalità palco?`)) esci(true);
  };

  const esci = (azzera: boolean) => {
    if (azzera) {
      try {
        localStorage.removeItem(K_STATO);
      } catch {
        /* ignore */
      }
    }
    location.hash = `#/scaletta/${id}`;
  };

  $("#esci").addEventListener("click", () => {
    if (!st!.avviato) return esci(true);
    // Keep the state on a plain exit so an accidental tap doesn't lose the running show.
    const azzera = confirm("Uscire e azzerare il timer?\n\nOK = azzera · Annulla = esci e riprendi più tardi");
    esci(azzera);
  });

  const scala = (d: number) => {
    pref.dimensione = Math.min(2, Math.max(0.7, Math.round((pref.dimensione + d) * 10) / 10));
    ($(".palco") as HTMLElement).style.setProperty("--scala", String(pref.dimensione));
    scrivi(K_PREF, pref);
  };
  $("#meno").addEventListener("click", () => scala(-0.1));
  $("#piu").addEventListener("click", () => scala(0.1));
  $("#modo").addEventListener("click", () => {
    pref.soloTitoli = !pref.soloTitoli;
    $("#modo").textContent = pref.soloTitoli ? "Testo" : "Solo titoli";
    scrivi(K_PREF, pref);
    disegnaScena();
  });

  $("#lista").addEventListener("click", () => {
    const el = $("#elenco");
    if (!el.classList.contains("hidden")) {
      el.classList.add("hidden");
      return;
    }
    let t0 = 0;
    el.innerHTML = bs
      .map((b, i) => {
        const r = `<button class="palco-voce ${i === st!.indice ? "corrente" : ""}" data-vai="${i}">
          <span>${i + 1}. ${esc((b.analisi?.titolo ?? b.titolo) ?? b.testo.slice(0, 40))}</span><span>${mmss(t0)}</span></button>`;
        t0 += durataBattuta(b) * 1000;
        return r;
      })
      .join("");
    el.classList.remove("hidden");
    el.querySelectorAll<HTMLButtonElement>("[data-vai]").forEach((btn) =>
      btn.addEventListener("click", () => {
        el.classList.add("hidden");
        vai(Number(btn.dataset.vai));
      })
    );
  });

  // Swipe left/right on the joke to move on/back.
  let x0: number | null = null;
  let y0 = 0;
  $("#scena").addEventListener("touchstart", (e) => {
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  $("#scena").addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) $("#succ").click();
      else vai(st!.indice - 1);
    }
  });

  disegnaScena();
  aggiornaTempo();
  clearInterval(tick);
  tick = window.setInterval(aggiornaTempo, 250);

  if (!("wakeLock" in navigator)) {
    $("#avvisoSchermo").classList.remove("hidden");
  }
}

function mmssSec(sec: number): string {
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m${sec % 60 ? ` ${sec % 60}s` : ""}`;
}

export function palcoInCorso(id: string): boolean {
  const st = leggi<StatoPalco | null>(K_STATO, null);
  return !!st && st.scalettaId === id && !!st.avviato;
}

