// Sync between devices (phone, tablet) through Firebase: Authentication (email + password)
// and Firestore with offline persistence. localStorage stays the app's working copy;
// this module mirrors it to users/{uid}/... and applies remote changes back.
//
// Conflicts: last write wins per document, by `aggiornata`. Deletions are tombstones
// ({eliminata: true}) so a device that was offline cannot resurrect a deleted joke.
// The Anthropic API key is never uploaded: each device keeps its own.

import type { Auth, User } from "firebase/auth";
import type { Firestore, Unsubscribe } from "firebase/firestore";
import { firebaseConfig } from "./firebase-config";
import {
  type Battuta,
  type Impostazioni,
  type Raccolta,
  type Scaletta,
  getBattute,
  getImpostazioni,
  getScalette,
  impostaOsservatore,
  saveBattute,
  saveImpostazioni,
  saveScalette,
} from "./store";

export type StatoSync = "non-configurata" | "disconnessa" | "connessione" | "sincronizzata" | "errore";

interface Lapide {
  id: string;
  eliminata: true;
  aggiornata: number;
}
type DocRemoto = (Battuta | Scaletta | Lapide) & { aggiornata: number };

// Test builds only (VITE_FIREBASE_EMULATOR=host): talk to local Firebase emulators.
const EMULATORE = import.meta.env.VITE_FIREBASE_EMULATOR as string | undefined;
const config = firebaseConfig ?? (EMULATORE ? { apiKey: "demo-key", projectId: "demo-sacrilegon", authDomain: "localhost" } : null);

const K_ATTIVA = "sacrilegon.sync.attiva";
export const EVENTO_DATI = "sacrilegon:dati";
export const EVENTO_STATO = "sacrilegon:sync";

let auth: Auth | null = null;
let db: Firestore | null = null;
let utente: User | null = null;
let stato: StatoSync = config ? "disconnessa" : "non-configurata";
let messaggio = "";
let ultima = 0;
let ascolti: Unsubscribe[] = [];
let fb: typeof import("firebase/firestore") | null = null;
let fbAuth: typeof import("firebase/auth") | null = null;

export function syncConfigurata(): boolean {
  return !!config;
}

export function infoSync() {
  return { stato, messaggio, email: utente?.email ?? "", ultima };
}

function imposta(s: StatoSync, m = "") {
  stato = s;
  messaggio = m;
  window.dispatchEvent(new Event(EVENTO_STATO));
}

/** Loads Firebase only when sync is configured and was turned on: no cost for offline-only use. */
export async function avviaSync(forza = false): Promise<void> {
  if (!config || auth) return;
  let attiva = false;
  try {
    attiva = localStorage.getItem(K_ATTIVA) === "1";
  } catch {
    /* ignore */
  }
  if (!attiva && !forza) return;

  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
    import("firebase/firestore"),
  ]);
  fb = fsMod;
  fbAuth = authMod;
  const app = initializeApp(config);
  auth = authMod.initializeAuth(app, { persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence] });
  db = fsMod.initializeFirestore(app, {
    localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
  });
  if (EMULATORE) {
    authMod.connectAuthEmulator(auth, `http://${EMULATORE}:9099`, { disableWarnings: true });
    fsMod.connectFirestoreEmulator(db, EMULATORE, 8080);
  }

  authMod.onAuthStateChanged(auth, (u) => {
    utente = u;
    fermaAscolti();
    if (u) {
      imposta("connessione");
      collega(u.uid);
    } else {
      impostaOsservatore(null);
      imposta("disconnessa");
    }
  });
}

function fermaAscolti() {
  ascolti.forEach((u) => u());
  ascolti = [];
}

function pulito<T>(x: T): T {
  // Firestore rejects undefined values.
  return JSON.parse(JSON.stringify(x)) as T;
}

function collega(uid: string) {
  const f = fb!;
  const rif = (raccolta: Raccolta, id: string) => f.doc(db!, "users", uid, raccolta, id);
  const rifImp = f.doc(db!, "users", uid, "meta", "impostazioni");

  const scrivi = (p: Promise<unknown>) =>
    p.then(() => segnaOk()).catch((e: Error) => imposta("errore", `Scrittura non riuscita: ${e.message}`));

  // Local changes go up. Firestore queues them while offline.
  impostaOsservatore({
    salva: (raccolta, d) => void scrivi(f.setDoc(rif(raccolta, d.id), pulito(d))),
    elimina: (raccolta, id, quando) =>
      void scrivi(f.setDoc(rif(raccolta, id), { id, eliminata: true, aggiornata: quando } satisfies Lapide)),
    impostazioni: (i) => void scrivi(f.setDoc(rifImp, pulito(senzaChiave(i)))),
  });

  const pronte = { battute: false, scalette: false };

  for (const raccolta of ["battute", "scalette"] as const) {
    ascolti.push(
      f.onSnapshot(
        f.collection(db!, "users", uid, raccolta),
        { includeMetadataChanges: false },
        (snap) => {
          const remoti = snap.docs.map((d) => d.data() as DocRemoto);
          const primo = !pronte[raccolta];
          pronte[raccolta] = true;
          const cambiati = unisci(raccolta, remoti, primo, (d) => void scrivi(f.setDoc(rif(raccolta, d.id), pulito(d))));
          if (cambiati) window.dispatchEvent(new Event(EVENTO_DATI));
          if (pronte.battute && pronte.scalette) segnaOk();
        },
        (e) => imposta("errore", `Sincronizzazione interrotta: ${e.message}`)
      )
    );
  }

  ascolti.push(
    f.onSnapshot(
      rifImp,
      (snap) => {
        const loc = getImpostazioni();
        const rem = snap.data() as Partial<Impostazioni> | undefined;
        if (!rem) {
          void scrivi(f.setDoc(rifImp, pulito(senzaChiave(loc))));
          return;
        }
        if ((rem.aggiornata ?? 0) > (loc.aggiornata ?? 0)) {
          saveImpostazioni({ ...loc, ...rem, apiKey: loc.apiKey }, true);
          window.dispatchEvent(new Event(EVENTO_DATI));
        } else if ((loc.aggiornata ?? 0) > (rem.aggiornata ?? 0)) {
          void scrivi(f.setDoc(rifImp, pulito(senzaChiave(loc))));
        }
      },
      (e) => imposta("errore", `Sincronizzazione interrotta: ${e.message}`)
    )
  );
}

function segnaOk() {
  ultima = Date.now();
  if (stato !== "sincronizzata") imposta("sincronizzata");
  else window.dispatchEvent(new Event(EVENTO_STATO));
}

function senzaChiave(i: Impostazioni) {
  const { apiKey: _escludi, ...resto } = i;
  return resto;
}

/**
 * Merge remote documents into the local list. On the first snapshot, local documents the
 * server doesn't have (created offline or before sync was turned on) are uploaded.
 * Returns true if local data changed.
 */
function unisci(raccolta: Raccolta, remoti: DocRemoto[], primo: boolean, carica: (d: Battuta | Scaletta) => void): boolean {
  const locali: (Battuta | Scaletta)[] = raccolta === "battute" ? getBattute() : getScalette();
  const perId = new Map(locali.map((d) => [d.id, d]));
  const remotiIds = new Set<string>();
  let cambiato = false;

  for (const r of remoti) {
    remotiIds.add(r.id);
    const l = perId.get(r.id);
    if ("eliminata" in r && r.eliminata) {
      if (l && (l.aggiornata ?? 0) <= r.aggiornata) {
        perId.delete(r.id);
        cambiato = true;
      }
      continue;
    }
    if (!l || (r.aggiornata ?? 0) > (l.aggiornata ?? 0)) {
      perId.set(r.id, r as Battuta | Scaletta);
      cambiato = true;
    } else if (primo && (l.aggiornata ?? 0) > (r.aggiornata ?? 0)) {
      carica(l);
    }
  }
  if (primo) for (const l of locali) if (!remotiIds.has(l.id)) carica(l);

  if (cambiato) {
    const lista = [...perId.values()].sort((a, b) => b.creata - a.creata);
    if (raccolta === "battute") saveBattute(lista as Battuta[]);
    else saveScalette(lista as Scaletta[]);
  }
  return cambiato;
}

// ---------- account ----------

const ERRORI_AUTH: Record<string, string> = {
  "auth/invalid-email": "Email non valida.",
  "auth/missing-password": "Inserisci la password.",
  "auth/weak-password": "Password troppo corta: almeno 6 caratteri.",
  "auth/email-already-in-use": "Esiste già un account con questa email: usa Accedi.",
  "auth/invalid-credential": "Email o password errate.",
  "auth/user-not-found": "Nessun account con questa email.",
  "auth/wrong-password": "Password errata.",
  "auth/too-many-requests": "Troppi tentativi. Riprova tra qualche minuto.",
  "auth/network-request-failed": "Nessuna connessione a internet.",
  "auth/operation-not-allowed": "Accesso con email e password non attivato nel progetto Firebase (vedi README).",
};

function erroreAuth(e: unknown): Error {
  const code = (e as { code?: string }).code ?? "";
  return new Error(ERRORI_AUTH[code] ?? `Errore di accesso: ${(e as Error).message}`);
}

async function pronto() {
  try {
    localStorage.setItem(K_ATTIVA, "1");
  } catch {
    /* ignore */
  }
  await avviaSync(true);
  if (!auth || !fbAuth) throw new Error("Sincronizzazione non configurata.");
}

export async function accedi(email: string, password: string) {
  await pronto();
  try {
    await fbAuth!.signInWithEmailAndPassword(auth!, email.trim(), password);
  } catch (e) {
    throw erroreAuth(e);
  }
}

export async function registrati(email: string, password: string) {
  await pronto();
  try {
    await fbAuth!.createUserWithEmailAndPassword(auth!, email.trim(), password);
  } catch (e) {
    throw erroreAuth(e);
  }
}

export async function recuperaPassword(email: string) {
  await pronto();
  try {
    await fbAuth!.sendPasswordResetEmail(auth!, email.trim());
  } catch (e) {
    throw erroreAuth(e);
  }
}

export async function esci() {
  if (!auth || !fbAuth) return;
  impostaOsservatore(null);
  fermaAscolti();
  await fbAuth.signOut(auth);
  try {
    localStorage.removeItem(K_ATTIVA);
  } catch {
    /* ignore */
  }
}

/** After a backup import: push everything local up (newer copies win on the server). */
export function caricaTutto() {
  if (!utente || !fb || !db) return;
  const f = fb;
  const uid = utente.uid;
  for (const b of getBattute()) void f.setDoc(f.doc(db, "users", uid, "battute", b.id), pulito(b)).catch(() => {});
  for (const s of getScalette()) void f.setDoc(f.doc(db, "users", uid, "scalette", s.id), pulito(s)).catch(() => {});
}
