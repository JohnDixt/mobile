// Local persistence: everything stays on the phone (localStorage).
import type { VerificaOnline } from "./claude";

export const BERSAGLI = [
  "religione",
  "politica",
  "genere",
  "orientamento sessuale",
  "etnia e nazionalità",
  "disabilità",
  "malattia",
  "età",
  "aspetto fisico",
  "classe sociale",
  "sesso",
  "linguaggio esplicito",
  "morte e tragedie",
  "altro",
] as const;
export type Bersaglio = (typeof BERSAGLI)[number];

export const TIPOLOGIE = [
  "osservazionale",
  "one-liner",
  "autobiografica",
  "storytelling",
  "surreale",
  "gioco di parole",
  "satira politica",
  "satira sociale",
  "black humor",
  "cinica",
  "fisica / mimica",
  "crowd work",
  "altro",
] as const;
export type Tipologia = (typeof TIPOLOGIE)[number];

export interface Variante {
  testo: string;
  spiegazione: string;
}

export interface Analisi {
  titolo: string;
  testo_corretto: string;
  correzioni: string[];
  piu_veloce: Variante;
  piu_articolata: Variante;
  piu_divertente: Variante;
  tipologia: Tipologia;
  tag: string[];
  black_humor: number; // 0-5
  black_humor_motivazione: string;
  // Missing on jokes analysed before the scale existed: "Rianalizza" fills them in.
  scorrettezza?: number; // 0-5
  scorrettezza_bersagli?: Bersaglio[];
  scorrettezza_motivazione?: string;
  durata_stimata_secondi: number;
  originalita_punteggio: number; // 1-10
  originalita_giudizio: "originale" | "nella media" | "scontata";
  originalita_motivazione: string;
  battute_simili_note: string;
  ricerche_suggerite?: string[]; // missing on jokes analysed before this field existed
}

export type VerdettoOnline = "originale" | "simile" | "già esistente";

export interface VerificaManuale {
  verdetto: VerdettoOnline;
  data: number;
}

export interface Battuta {
  id: string;
  creata: number;
  aggiornata: number;
  trascrizione: string; // raw speech-to-text
  testo: string; // current working text (corrected or chosen variant)
  durataRegistrazione?: number; // seconds actually spoken while recording
  titolo?: string; // title given before analysis (e.g. from an imported document)
  fonte?: string; // file the joke was imported from
  analisi?: Analisi;
  verificaOnline?: VerificaOnline; // paid: Claude searched the web
  verificaManuale?: VerificaManuale; // free: the comedian searched and judged
  preferita?: boolean;
}

export interface Impostazioni {
  apiKey: string;
  modello: string;
  sforzo: "low" | "medium" | "high";
  stileComico: string; // free notes about the comedian's voice, used as context
  verificaAutomatica: boolean; // run the web originality check right after each analysis
  aggiornata?: number; // last change, for sync between devices
}

// ---------- sync hooks ----------
// The sync module registers here; store stays usable (and testable) without it.

export type Raccolta = "battute" | "scalette";

export interface Osservatore {
  salva(raccolta: Raccolta, doc: Battuta | Scaletta): void;
  elimina(raccolta: Raccolta, id: string, quando: number): void;
  impostazioni(i: Impostazioni): void;
}

let osservatore: Osservatore | null = null;
export function impostaOsservatore(o: Osservatore | null) {
  osservatore = o;
}

const K_BATTUTE = "battute.v1";
const K_IMPOSTAZIONI = "battute.impostazioni.v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    alert("Impossibile salvare sul dispositivo: " + (e as Error).message);
  }
}

export const DEFAULT_IMPOSTAZIONI: Impostazioni = {
  apiKey: "",
  modello: "claude-opus-5-5",
  sforzo: "medium",
  stileComico: "",
  verificaAutomatica: false,
};

export function getImpostazioni(): Impostazioni {
  return { ...DEFAULT_IMPOSTAZIONI, ...read<Partial<Impostazioni>>(K_IMPOSTAZIONI, {}) };
}

export function saveImpostazioni(i: Impostazioni, daRemoto = false) {
  if (!daRemoto) i.aggiornata = Date.now();
  write(K_IMPOSTAZIONI, i);
  if (!daRemoto) osservatore?.impostazioni(i);
}

export function getBattute(): Battuta[] {
  return read<Battuta[]>(K_BATTUTE, []);
}

export function saveBattute(list: Battuta[]) {
  write(K_BATTUTE, list);
}

export function upsertBattuta(b: Battuta) {
  const list = getBattute();
  const i = list.findIndex((x) => x.id === b.id);
  b.aggiornata = Date.now();
  if (i >= 0) list[i] = b;
  else list.unshift(b);
  saveBattute(list);
  osservatore?.salva("battute", b);
}

export function deleteBattuta(id: string) {
  saveBattute(getBattute().filter((b) => b.id !== id));
  osservatore?.elimina("battute", id, Date.now());
  // Keep setlists consistent: a deleted joke leaves every scaletta.
  for (const sc of getScalette()) {
    if (sc.battute.includes(id)) upsertScaletta({ ...sc, battute: sc.battute.filter((x) => x !== id) });
  }
}

// ---------- Scalette (setlists) ----------

export interface Scaletta {
  id: string;
  nome: string;
  creata: number;
  aggiornata: number;
  battute: string[]; // ordered joke ids
  obiettivoMinuti?: number;
}

const K_SCALETTE = "battute.scalette.v1";

export function getScalette(): Scaletta[] {
  return read<Scaletta[]>(K_SCALETTE, []);
}

export function saveScalette(list: Scaletta[]) {
  write(K_SCALETTE, list);
}

export function getScaletta(id: string): Scaletta | undefined {
  return getScalette().find((s) => s.id === id);
}

export function upsertScaletta(sc: Scaletta) {
  const list = getScalette();
  const i = list.findIndex((x) => x.id === sc.id);
  sc.aggiornata = Date.now();
  if (i >= 0) list[i] = sc;
  else list.unshift(sc);
  saveScalette(list);
  osservatore?.salva("scalette", sc);
}

export function deleteScaletta(id: string) {
  saveScalette(getScalette().filter((s) => s.id !== id));
  osservatore?.elimina("scalette", id, Date.now());
}

export function nuovaScaletta(nome: string): Scaletta {
  const now = Date.now();
  const sc: Scaletta = { id: nuovoId(), nome, creata: now, aggiornata: now, battute: [] };
  upsertScaletta(sc);
  return sc;
}

const STOPWORDS = new Set(
  ("il lo la i gli le un uno una di a da in con su per tra fra e ed o ma che chi cui non si mi ti ci vi ne " +
    "del dello della dei degli delle al allo alla ai agli alle dal dalla dai nel nello nella nei negli nelle " +
    "sul sulla sui col è sono era ho hai ha abbiamo hanno mio mia miei mie tuo tua suo sua questo questa quello " +
    "quella come quando dove perché poi più anche già molto tutto tutti così io tu lui lei noi voi loro me te").split(" ")
);

function paroleChiave(testo: string): string[] {
  const viste = new Set<string>();
  return testo
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/[\s']+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !viste.has(w) && viste.add(w));
}

/** Free search queries: Claude's suggestions when available, otherwise built from the text. */
export function ricercheBattuta(b: Battuta): string[] {
  const s = b.analisi?.ricerche_suggerite?.map((q) => q.trim()).filter(Boolean);
  if (s?.length) return s.slice(0, 4);
  const frasi = b.testo.split(/(?<=[.!?…])\s+/).map((f) => f.trim()).filter(Boolean);
  const punch = (frasi[frasi.length - 1] ?? b.testo).replace(/[.!?…"“”]+$/g, "").split(/\s+/).slice(-8).join(" ");
  const out = [`"${punch}"`];
  const chiave = paroleChiave(b.testo).slice(0, 6).join(" ");
  if (chiave) out.push(`${chiave} battuta`);
  if (b.analisi?.tag.length) out.push(`${b.analisi.tag.slice(0, 3).join(" ")} stand up comedy`);
  return out;
}

export function nuovoId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Spoken-delivery estimate when no analysis is available: ~2.4 words/second on stage, plus pauses. */
export function durataDaTesto(testo: string): number {
  const parole = testo.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(parole / 2.4));
}

export function durataBattuta(b: Battuta): number {
  return b.analisi?.durata_stimata_secondi ?? durataDaTesto(b.testo);
}

export function fasciaDurata(sec: number): "breve" | "media" | "lunga" {
  if (sec <= 15) return "breve";
  if (sec <= 60) return "media";
  return "lunga";
}

export function formatDurata(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}
