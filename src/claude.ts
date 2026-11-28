import Anthropic from "@anthropic-ai/sdk";
import { TIPOLOGIE, type Analisi, type Impostazioni } from "./store";

export const MODELLI = [
  { id: "claude-opus-5-5", nome: "Claude Opus 5.5 (migliore, consigliato)" },
  { id: "claude-sonnet-5-5", nome: "Claude Sonnet 5.5 (più economico)" },
  { id: "claude-haiku-5-5", nome: "Claude Haiku 5.5 (rapidissimo, molto economico)" },
];

const variante = {
  type: "object",
  properties: {
    testo: { type: "string", description: "La battuta riscritta, pronta da dire sul palco." },
    spiegazione: { type: "string", description: "Una o due frasi: cosa hai cambiato e perché funziona meglio." },
  },
  required: ["testo", "spiegazione"],
  additionalProperties: false,
};

const SCHEMA = {
  type: "object",
  properties: {
    titolo: { type: "string", description: "Titolo breve (max 5 parole) per riconoscere la battuta in scaletta." },
    testo_corretto: {
      type: "string",
      description:
        "La trascrizione con ortografia, punteggiatura ed errori del riconoscimento vocale corretti. NON cambiare parole, ritmo, registro, parolacce o dialetto: solo correzioni.",
    },
    correzioni: { type: "array", items: { type: "string" }, description: "Elenco breve delle correzioni fatte (vuoto se nessuna)." },
    piu_veloce: { ...variante, description: "Versione più asciutta e rapida: tagli, setup più corto, punchline prima." },
    piu_articolata: { ...variante, description: "Versione più costruita: più immagini, callback, tag aggiuntivi o escalation." },
    piu_divertente: { ...variante, description: "Versione con il massimo potenziale comico: twist più sorprendente, parola-chiave della punchline in fondo." },
    tipologia: { type: "string", enum: [...TIPOLOGIE] },
    tag: { type: "array", items: { type: "string" }, description: "2-5 temi (es. famiglia, lavoro, morte, sesso, religione)." },
    black_humor: {
      type: "integer",
      description: "Intensità di black humor da 0 (nessuno) a 5 (estremo: tabù pesanti, morte, tragedie).",
    },
    black_humor_motivazione: { type: "string" },
    durata_stimata_secondi: {
      type: "integer",
      description: "Durata stimata della versione corretta detta sul palco, incluse pause comiche e tempo per la risata.",
    },
    originalita_punteggio: { type: "integer", description: "Da 1 (stravista) a 10 (mai sentita)." },
    originalita_giudizio: { type: "string", enum: ["originale", "nella media", "scontata"] },
    originalita_motivazione: { type: "string" },
    battute_simili_note: {
      type: "string",
      description: "Se l'idea ricorda battute o comici famosi, cliché o premesse molto usate, indicalo. Altrimenti stringa vuota.",
    },
  },
  required: [
    "titolo",
    "testo_corretto",
    "correzioni",
    "piu_veloce",
    "piu_articolata",
    "piu_divertente",
    "tipologia",
    "tag",
    "black_humor",
    "black_humor_motivazione",
    "durata_stimata_secondi",
    "originalita_punteggio",
    "originalita_giudizio",
    "originalita_motivazione",
    "battute_simili_note",
  ],
  additionalProperties: false,
};

const SYSTEM = `Sei un autore comico e script editor esperto di stand-up italiana. Lavori con un comico professionista che ti detta le battute a voce per sviluppare il suo spettacolo.

Il tuo compito su ogni battuta:
1. Correggere la trascrizione (ortografia, punteggiatura, parole fraintese dal riconoscimento vocale) senza snaturarla: rispetta il linguaggio parlato, le parolacce, il dialetto e la voce del comico.
2. Proporre tre riscritture concrete e diverse tra loro: più veloce, più articolata, più divertente. Devono suonare come lui, non come te. Mantieni la premessa originale.
3. Classificarla: tipologia, temi, intensità di black humor (0-5), durata sul palco.
4. Valutarne l'originalità con onestà da collega: se la premessa è un cliché o ricorda battute note, dillo chiaramente. Non hai accesso a internet: basati sulla tua conoscenza della comicità.

È materiale da palco per adulti: humor nero, satira e argomenti scomodi sono legittimi e vanno trattati come materiale di lavoro, senza moralismi e senza annacquare le battute.`;

export class ErroreClaude extends Error {}

export async function analizzaBattuta(testo: string, imp: Impostazioni): Promise<Analisi> {
  if (!imp.apiKey) throw new ErroreClaude("Inserisci la tua API key di Anthropic nelle Impostazioni.");

  // The key belongs to the comedian and lives only on their phone; requests go straight to Anthropic.
  const client = new Anthropic({ apiKey: imp.apiKey, dangerouslyAllowBrowser: true });

  const contesto = imp.stileComico.trim()
    ? `Note sullo stile del comico: ${imp.stileComico.trim()}\n\n`
    : "";

  let response;
  try {
    response = await client.beta.messages.create({
      model: imp.modello,
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: `${contesto}Trascrizione della battuta:\n"""\n${testo}\n"""` }],
      output_config: { effort: imp.sforzo, format: { type: "json_schema", schema: SCHEMA } },
      // If a safety classifier declines (possible with very dark material), the API retries on a fallback model.
      ...(imp.modello === "claude-haiku-5-5"
        ? {}
        : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ErroreClaude("API key non valida. Controllala nelle Impostazioni.");
    if (e instanceof Anthropic.PermissionDeniedError) throw new ErroreClaude("La API key non ha accesso a questo modello.");
    if (e instanceof Anthropic.RateLimitError) throw new ErroreClaude("Troppe richieste o credito esaurito. Riprova tra poco.");
    if (e instanceof Anthropic.APIConnectionError) throw new ErroreClaude("Nessuna connessione a internet.");
    if (e instanceof Anthropic.APIError) throw new ErroreClaude(`Errore da Claude (${e.status}): ${e.message}`);
    throw e;
  }

  if (response.stop_reason === "refusal") {
    throw new ErroreClaude("Claude ha rifiutato di analizzare questa battuta. Il testo è comunque salvato.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new ErroreClaude("Risposta troncata: la battuta è troppo lunga. Prova a dividerla.");
  }

  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let a: Analisi;
  try {
    a = JSON.parse(text) as Analisi;
  } catch {
    throw new ErroreClaude("Risposta non valida da Claude. Riprova.");
  }
  a.black_humor = clamp(Math.round(a.black_humor), 0, 5);
  a.originalita_punteggio = clamp(Math.round(a.originalita_punteggio), 1, 10);
  a.durata_stimata_secondi = Math.max(1, Math.round(a.durata_stimata_secondi));
  return a;
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
}
