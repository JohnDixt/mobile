// Speech-to-text with the phone's built-in recognizer (Web Speech API).
// Works in Chrome on Android and Safari on iOS 14.5+. Italian by default.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = any;

export function speechSupported(): boolean {
  return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
}

export interface Dettatura {
  stop(): void;
}

export interface DettaturaHandlers {
  onText(finale: string, provvisorio: string): void;
  onEnd(finale: string): void;
  onError(msg: string): void;
}

const ERRORI: Record<string, string> = {
  "not-allowed": "Permesso microfono negato. Abilitalo nelle impostazioni del browser.",
  "service-not-allowed": "Riconoscimento vocale non consentito su questo dispositivo.",
  "audio-capture": "Nessun microfono disponibile.",
  network: "Il riconoscimento vocale richiede la connessione a internet.",
};

export function avviaDettatura(h: DettaturaHandlers, lang = "it-IT"): Dettatura {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let finale = "";
  let attiva = true;
  let rec: Rec;

  // Mobile recognizers stop by themselves after a pause: restart until the user presses stop,
  // so a long bit with pauses for timing is captured in one take.
  const start = () => {
    rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    let base = finale;

    rec.onresult = (ev: any) => {
      let fin = "";
      let prov = "";
      for (let i = 0; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) fin += r[0].transcript;
        else prov += r[0].transcript;
      }
      finale = unisci(base, fin);
      h.onText(finale, prov);
    };
    rec.onerror = (ev: any) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      attiva = false;
      h.onError(ERRORI[ev.error] ?? `Errore riconoscimento vocale: ${ev.error}`);
    };
    rec.onend = () => {
      if (attiva) {
        base = finale;
        try {
          start();
          return;
        } catch {
          /* fall through */
        }
      }
      h.onEnd(finale);
    };
    rec.start();
  };

  start();
  return {
    stop() {
      attiva = false;
      try {
        rec.stop();
      } catch {
        h.onEnd(finale);
      }
    },
  };
}

function unisci(a: string, b: string): string {
  a = a.trim();
  b = b.trim();
  if (!a) return b;
  if (!b) return a;
  return `${a} ${b}`;
}
