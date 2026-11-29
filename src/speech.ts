// Speech-to-text with the phone's built-in recognizer (Web Speech API).
// Works in Chrome on Android and Safari on iOS 14.5+. Italian by default.
//
// Mobile recognizers are fragile on long takes, and a comedy bit is full of pauses:
// - the session ends by itself after a pause or a time limit, often with the last words
//   still "interim" (never marked final, especially on iOS);
// - Safari can restart its result list from zero inside the same session;
// - restarting right after a session ends can fail.
// So every word heard is kept: interim text is committed when a session ends or resets,
// and restarts are retried before giving up.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = any;

export function speechSupported(): boolean {
  return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
}

export interface Dettatura {
  stop(): void;
  /** Stop immediately and drop the take: no more callbacks. */
  annulla(): void;
}

export interface DettaturaHandlers {
  /** testo = everything heard so far; provvisorio = the tail that may still change. */
  onText(testo: string, provvisorio: string): void;
  onEnd(testo: string): void;
  onError(msg: string): void;
  /** Recognizer restarted after a pause (for a discreet UI hint). */
  onRiavvio?(): void;
}

const ERRORI: Record<string, string> = {
  "not-allowed": "Permesso microfono negato. Abilitalo nelle impostazioni del browser.",
  "service-not-allowed": "Riconoscimento vocale non consentito su questo dispositivo.",
  "audio-capture": "Nessun microfono disponibile.",
  network: "Il riconoscimento vocale richiede la connessione a internet.",
};

const MAX_TENTATIVI = 6;

export function avviaDettatura(h: DettaturaHandlers, lang = "it-IT"): Dettatura {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  let salvato = ""; // text from ended or reset sessions: never lost
  let sess: string[] = []; // transcript of each result in the current session
  let sessFinale: boolean[] = [];
  let attiva = true;
  let finito = false;
  let rec: Rec = null;
  let tentativi = 0;

  const testoSessione = () => compatta(sess).join(" ");
  const salvaSessione = () => {
    salvato = unisci(salvato, testoSessione());
    sess = [];
    sessFinale = [];
  };
  const emetti = () => {
    // Only trailing interim results are "provisional"; collapse Android's cumulative repeats.
    const testi = compatta(sess);
    const nFinali = sessFinale.every(Boolean) ? testi.length : Math.min(testi.length, sessFinale.indexOf(false));
    const fin = testi.slice(0, nFinali).join(" ");
    const prov = testi.slice(nFinali).join(" ");
    h.onText(unisci(unisci(salvato, fin), prov), prov);
  };
  const concludi = () => {
    if (finito) return;
    finito = true;
    salvaSessione();
    h.onEnd(salvato);
  };

  const avvia = () => {
    const r: Rec = new Ctor();
    rec = r;
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    sess = [];
    sessFinale = [];

    r.onresult = (ev: any) => {
      if (r !== rec || finito) return; // late event from a previous session
      tentativi = 0;
      const n: number = ev.results.length;
      const da: number = ev.resultIndex ?? 0;

      // Detect Safari restarting its list inside the session: fewer results than before,
      // a final result being rewritten, or a long interim replaced by unrelated text.
      let reset = n < sess.length;
      for (let i = da; i < n && !reset; i++) {
        if (i >= sess.length) break;
        const nuovo = pulisci(ev.results[i][0].transcript);
        const vecchio = sess[i];
        if (sessFinale[i] && nuovo !== vecchio) reset = true;
        else if (!sessFinale[i] && sembraRicominciato(vecchio, nuovo)) reset = true;
      }
      if (reset) {
        salvaSessione();
        for (let i = 0; i < n; i++) {
          sess[i] = pulisci(ev.results[i][0].transcript);
          sessFinale[i] = !!ev.results[i].isFinal;
        }
      } else {
        for (let i = da; i < n; i++) {
          sess[i] = pulisci(ev.results[i][0].transcript);
          sessFinale[i] = !!ev.results[i].isFinal;
        }
      }
      emetti();
    };

    r.onerror = (ev: any) => {
      if (r !== rec || finito) return;
      if (ev.error === "no-speech" || ev.error === "aborted") return; // normal during pauses
      attiva = false;
      h.onError(ERRORI[ev.error] ?? `Errore riconoscimento vocale: ${ev.error}`);
    };

    r.onend = () => {
      if (r !== rec || finito) return; // finito: the take was dropped with annulla()
      // Whatever was heard, final or not, is kept.
      salvaSessione();
      emetti();
      if (attiva) riavvia();
      else concludi();
    };

    r.start();
  };

  const riavvia = () => {
    try {
      avvia();
      h.onRiavvio?.();
    } catch {
      // Some browsers refuse an immediate restart: retry shortly, then give up loudly.
      if (++tentativi > MAX_TENTATIVI) {
        attiva = false;
        h.onError("Il riconoscimento vocale si è interrotto. Il testo finora è salvato: premi di nuovo il microfono per continuare.");
        concludi();
        return;
      }
      setTimeout(() => (attiva ? riavvia() : concludi()), 150 * tentativi);
    }
  };

  avvia();

  return {
    stop() {
      attiva = false;
      try {
        rec?.stop();
      } catch {
        concludi();
        return;
      }
      // Safari sometimes never fires onend after stop(): don't leave the UI hanging.
      setTimeout(concludi, 1500);
    },
    annulla() {
      attiva = false;
      finito = true;
      try {
        rec?.abort();
      } catch {
        /* already stopped */
      }
    },
  };
}

/**
 * Chrome on Android sometimes returns each result as the cumulative text so far
 * ("mia", "mia nonna", "mia nonna dice"): keep only the longest of such a chain.
 */
function compatta(lista: string[]): string[] {
  const out: string[] = [];
  for (const t of lista) {
    if (!t) continue;
    const prec = out[out.length - 1];
    if (prec && t.toLowerCase().startsWith(prec.toLowerCase())) out[out.length - 1] = t;
    else if (prec && prec.toLowerCase().startsWith(t.toLowerCase())) continue;
    else out.push(t);
  }
  return out;
}

function pulisci(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function unisci(a: string, b: string): string {
  a = a.trim();
  b = b.trim();
  if (!a) return b;
  if (!b) return a;
  return `${a} ${b}`;
}

/** A long interim result replaced by something that is not a correction of it. */
function sembraRicominciato(vecchio: string, nuovo: string): boolean {
  if (!vecchio || !nuovo) return false;
  const v = vecchio.toLowerCase().split(" ");
  const n = nuovo.toLowerCase().split(" ");
  if (v.length < 4) return false;
  return n.length < v.length * 0.6 && v[0] !== n[0];
}
