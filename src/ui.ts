// Shared UI helpers used by every view.
import {
  type Battuta,
  type VerdettoOnline,
  formatDurata,
} from "./store";

export const app = document.querySelector<HTMLDivElement>("#app")!;

// ---------- helpers ----------

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function $(sel: string): HTMLElement {
  return app.querySelector<HTMLElement>(sel)!;
}

export function toast(msg: string, err = false) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " toast-err" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 2500);
}

export const MIC_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
export const STOP_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>`;

export function meter(n: number, nome: string, cls = ""): string {
  let s = "";
  for (let i = 1; i <= 5; i++) s += `<span class="dot ${i <= n ? "on" : ""}"></span>`;
  return `<span class="meter ${cls}" title="${nome} ${n}/5" aria-label="${nome} ${n} su 5">${s}</span>`;
}

export const meterBH = (n: number) => meter(n, "Black humor");
export const meterSc = (n: number) => meter(n, "Scorrettezza", "sc");

/** Compact meters for list rows, labelled so the two scales can't be confused. */
export function metriCompatti(b: Battuta): string {
  const a = b.analisi;
  if (!a) return "";
  return `<span class="mini">nero ${meterBH(a.black_humor)}</span>${
    a.scorrettezza !== undefined ? `<span class="mini">scorretto ${meterSc(a.scorrettezza)}</span>` : ""
  }<span class="mini">originale ${meterOr(a.originalita_punteggio)}</span>`;
}

/** Originality is scored 1-10 by Claude; shown as 1-5 green dots (6/10 → 3). */
export const meterOr = (punteggio10: number) =>
  meter(Math.max(1, Math.min(5, Math.round(punteggio10 / 2))), "Originalità", "or");

export function badgeOriginalita(b: Battuta): string {
  const a = b.analisi;
  if (!a) return "";
  const cls = a.originalita_giudizio === "originale" ? "ok" : a.originalita_giudizio === "scontata" ? "bad" : "mid";
  return `<span class="chip chip-${cls}">${esc(a.originalita_giudizio)} · ${a.originalita_punteggio}/10</span>`;
}

export function clsVerdetto(v: VerdettoOnline) {
  return v === "originale" ? "ok" : v === "già esistente" ? "bad" : "mid";
}

/** Online-check chip: the comedian's own verdict wins over Claude's paid one. */
export function badgeOnline(b: Battuta): string {
  const m = b.verificaManuale;
  if (m) return `<span class="chip chip-${clsVerdetto(m.verdetto)}">🔎 ${esc(m.verdetto)}</span>`;
  const v = b.verificaOnline;
  if (!v) return "";
  return `<span class="chip chip-${clsVerdetto(v.verdetto)}">🌐 ${esc(v.verdetto)}</span>`;
}

export const MOTORI = [
  { nome: "Google", icona: "cerca", url: (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}` },
  { nome: "YouTube", icona: "video", url: (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` },
  { nome: "Reddit", icona: "forum", url: (q: string) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}` },
];

export function linkEsterno(url: string, testo: string): string {
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(testo)}</a>` : esc(testo);
}

export async function esportaTesto(nome: string, contenuto: string) {
  const file = new File([contenuto], nome, { type: "text/plain" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nome });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function battutaComeTesto(b: Battuta): string {
  const a = b.analisi;
  const righe = [a?.titolo ?? b.titolo ?? "Battuta", "", b.testo, ""];
  if (a) {
    righe.push(
      `Tipologia: ${a.tipologia}`,
      `Temi: ${a.tag.join(", ")}`,
      `Black humor: ${a.black_humor}/5`,
      ...(a.scorrettezza !== undefined
        ? [`Scorrettezza: ${a.scorrettezza}/5${a.scorrettezza_bersagli?.length ? ` (${a.scorrettezza_bersagli.join(", ")})` : ""}`]
        : []),
      `Durata stimata: ${formatDurata(a.durata_stimata_secondi)}`,
      `Originalità: ${a.originalita_giudizio} (${a.originalita_punteggio}/10) – ${a.originalita_motivazione}`,
      "",
      "— Più veloce —",
      a.piu_veloce.testo,
      "",
      "— Più articolata —",
      a.piu_articolata.testo,
      "",
      "— Più divertente —",
      a.piu_divertente.testo,
      ""
    );
  }
  if (b.verificaManuale) righe.push(`Verifica online (tua): ${b.verificaManuale.verdetto}`, "");
  const v = b.verificaOnline;
  if (v) {
    righe.push(`Verifica online: ${v.verdetto} (${v.punteggio}/10) – ${v.sintesi}`);
    for (const s of v.simili) righe.push(`  • ${s.descrizione}${s.url ? ` – ${s.url}` : ""}`);
    righe.push("");
  }
  righe.push(`Trascrizione originale: ${b.trascrizione}`);
  return righe.join("\n");
}

export function nomeFile(s: string) {
  return (s || "battuta").toLowerCase().replace(/[^a-z0-9àèéìòù]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "battuta";
}

export function shell(attivo: string, contenuto: string) {
  app.innerHTML = `
    <main class="view">${contenuto}</main>
    <nav class="tabbar">
      <a href="#/" class="${attivo === "rec" ? "on" : ""}">${MIC_SVG}<span>Registra</span></a>
      <a href="#/repertorio" class="${attivo === "rep" ? "on" : ""}"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg><span>Repertorio</span></a>
      <a href="#/scalette" class="${attivo === "sca" ? "on" : ""}"><svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M4 5.5h1.5v2M4 11h2l-2 2h2M4 17h2v2H4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Scaletta</span></a>
      <a href="#/impostazioni" class="${attivo === "imp" ? "on" : ""}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Impostazioni</span></a>
    </nav>`;
}


// ---------- icons ----------
// One consistent line-icon set (24px grid, 2px rounded strokes, currentColor) for every button.
const PATH_ICONE: Record<string, string> = {
  magia: '<path d="M5 19 15 9"/><path d="m14 4 1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/><path d="M19 13v4M17 15h4"/>',
  salva: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  cestino: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  chiudi: '<path d="M6 6l12 12M18 6 6 18"/>',
  file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  forbici: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5 20 18M8.5 15.5 20 6"/>',
  unisci: '<path d="M7 4v5a5 5 0 0 0 5 5 5 5 0 0 1 5 5v1"/><path d="M17 4v5a5 5 0 0 1-3 4.6"/><path d="m14 17 3 3 3-3"/>',
  indietro: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  spunta: '<path d="m5 12 5 5L20 7"/>',
  tutte: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
  nessuna: '<rect x="3" y="3" width="18" height="18" rx="3"/>',
  matita: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
  ricarica: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  esporta: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v6h14v-6"/>',
  importa: '<path d="M12 15V3M7 10l5 5 5-5"/><path d="M5 14v6h14v-6"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  piu: '<path d="M12 5v14M5 12h14"/>',
  cerca: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  video: '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  forum: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  globo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  esci: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  entra: '<path d="M9 4H5v16h4M14 8l4 4-4 4M18 12H8"/>',
  utente: '<circle cx="10" cy="8" r="4"/><path d="M3 20a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
  chiave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
  stella: '<path d="m12 3 2.7 5.6 6.3.9-4.5 4.4 1 6.1-5.5-2.9-5.5 2.9 1-6.1L3 9.5l6.3-.9z"/>',
  microfono: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  lista: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
};

/** Inline SVG icon for buttons. */
export function ic(nome: keyof typeof PATH_ICONE | string): string {
  const p = PATH_ICONE[nome];
  return p
    ? `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`
    : "";
}
