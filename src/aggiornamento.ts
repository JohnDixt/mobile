// Tells the comedian when a newer version of the app has been published, with an "Update" button.
// Checked at launch and whenever the app comes back to the foreground (iOS resumes a home-screen
// app instead of restarting it, so a relaunch alone may keep the old version in memory).

declare const __VERSIONE__: string;
export const VERSIONE: string = typeof __VERSIONE__ === "string" ? __VERSIONE__ : "dev";

let avvisato = false;

async function controlla() {
  if (avvisato || VERSIONE === "dev" || !navigator.onLine) return;
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const { versione } = (await r.json()) as { versione?: string };
    if (versione && versione !== VERSIONE) mostraAvviso();
  } catch {
    /* offline or not published yet: try again next time */
  }
}

function mostraAvviso() {
  avvisato = true;
  const el = document.createElement("div");
  el.className = "avviso-aggiornamento";
  el.innerHTML = `<span>È disponibile una nuova versione di Sacrilegon</span><button class="btn small primary">Aggiorna</button>`;
  el.querySelector("button")!.addEventListener("click", aggiorna);
  document.body.appendChild(el);
}

async function aggiorna() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {
    /* reload anyway */
  }
  location.reload();
}

export function avviaControlloAggiornamenti() {
  void controlla();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void controlla();
  });
}

/** Human-readable build time, shown in Settings. */
export function versioneLeggibile(): string {
  if (VERSIONE === "dev") return "sviluppo";
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(VERSIONE);
  if (!m) return VERSIONE;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return d.toLocaleString("it-IT", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
