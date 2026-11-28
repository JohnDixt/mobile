// Local persistence: everything stays on the phone (localStorage).
import type { VerificaOnline } from "./claude";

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
  durata_stimata_secondi: number;
  originalita_punteggio: number; // 1-10
  originalita_giudizio: "originale" | "nella media" | "scontata";
  originalita_motivazione: string;
  battute_simili_note: string;
}

export interface Battuta {
  id: string;
  creata: number;
  aggiornata: number;
  trascrizione: string; // raw speech-to-text
  testo: string; // current working text (corrected or chosen variant)
  durataRegistrazione?: number; // seconds actually spoken while recording
  analisi?: Analisi;
  verificaOnline?: VerificaOnline;
  preferita?: boolean;
}

export interface Impostazioni {
  apiKey: string;
  modello: string;
  sforzo: "low" | "medium" | "high";
  stileComico: string; // free notes about the comedian's voice, used as context
  verificaAutomatica: boolean; // run the web originality check right after each analysis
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

export function saveImpostazioni(i: Impostazioni) {
  write(K_IMPOSTAZIONI, i);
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
}

export function deleteBattuta(id: string) {
  saveBattute(getBattute().filter((b) => b.id !== id));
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
