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
  }`;
}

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
  { nome: "Google", url: (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}` },
  { nome: "YouTube", url: (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` },
  { nome: "Reddit", url: (q: string) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}` },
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

