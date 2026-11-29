# Sacrilegon – laboratorio comico

App per il telefono (web app installabile, PWA) per sviluppare uno spettacolo comico.

- **Pulsante REC con microfono**: detti la battuta, il telefono la trascrive in italiano.
- **Importa da file**: carica un file .txt, .doc, .docx o .pdf (letto sul telefono). L'app divide il testo in battute, gratis (righe vuote, separatori `---`, elenchi numerati, titoli) oppure con Claude, che riconosce dove inizia e finisce ogni pezzo senza riscriverlo. Prima di salvare puoi deselezionare, correggere, dare un titolo, unire e separare le battute (con "Indietro" per tornare al passo prima, e "Annulla" per abbandonare l'importazione); quelle già nel repertorio vengono riconosciute. Dopo l'importazione, il Repertorio offre "Annulla importazione" per togliere in un colpo tutte le battute appena importate. Le importate si analizzano poi una per una o tutte insieme ("Analizza le N battute da analizzare" nel Repertorio), come quelle dettate.
- **Correzione**: Claude sistema ortografia, punteggiatura e parole fraintese senza toccare il tuo stile.
- **Suggerimenti**: tre riscritture – *più veloce*, *più articolata*, *più divertente* – con il perché. Puoi adottarne una con un tocco.
- **Catalogo**: tipologia (osservazionale, one-liner, black humor, satira…), intensità di black humor 0–5, scorrettezza 0–5 con i bersagli (religione, politica, genere, linguaggio esplicito…), durata stimata sul palco, temi.
- **Originalità**: giudizio (originale / nella media / scontata, voto 1–10) e segnalazione di cliché o battute simili note.
- **Esiste già? (gratis)**: in ogni battuta trovi 3–4 ricerche già pronte (preparate da Claude durante l'analisi, senza costi in più) con i pulsanti Google, YouTube e Reddit. Guardi i risultati e segni tu: originale, simile o già esistente.
- **Verifica automatica (facoltativa, a pagamento)**: Claude cerca da solo sul web (fino a 5 ricerche) e dà un verdetto con le battute trovate e le fonti. Si lancia a mano dalla battuta oppure in automatico dopo l'analisi (Impostazioni, spenta di default).
- **Repertorio**: filtri (anche "Evita: religione" ecc. per adattare la scaletta al pubblico), raggruppamento per tipologia / black humor / scorrettezza / durata, minutaggio totale del materiale, esportazione in `.txt`, preferite.
- **Scalette**: crea una o più scalette (es. "Open mic Milano"), aggiungi le battute dal repertorio (con i filtri "Evita bersaglio" e scorrettezza massima) e riordinale trascinando la maniglia ⠿. Mostra l'orario di inizio di ogni battuta, la durata totale rispetto all'obiettivo in minuti, il black humor medio, la scorrettezza massima e i bersagli presenti. Esportabile in `.txt`.
- **Modalità palco**: dalla scaletta, schermo nero a tutto schermo con caratteri grandi (regolabili), titolo e testo della battuta, la successiva in anteprima, pulsanti Avanti/Indietro grandi e swipe. Timer dello spettacolo con tempo rimanente rispetto all'obiettivo, tempo della battuta corrente e ritardo/anticipo sulla tabella di marcia; pausa; elenco per saltare a una battuta. Tiene lo schermo acceso dove il browser lo consente e riprende da dove eri se l'app si chiude.
- **Backup**: battute e scalette restano sul telefono; esporta/importa un file JSON dalle Impostazioni.

## Come metterla sul telefono

1. Su GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Ogni push pubblica l'app (workflow `Pubblica su GitHub Pages`). L'indirizzo compare in Settings → Pages.
3. Apri l'indirizzo sul telefono:
   - **iPhone (Safari)**: Condividi → *Aggiungi alla schermata Home*.
   - **Android (Chrome)**: menu ⋮ → *Installa app*.
4. Nell'app vai su **Impostazioni** e incolla la tua API key di Anthropic (da console.anthropic.com → API Keys). La chiave resta salvata solo sul telefono.

Il riconoscimento vocale usa quello del telefono (Safari su iOS, Chrome su Android) e richiede internet.

## Sincronizzazione tra telefono e tablet (Firebase, gratuito)

Battute, scalette e impostazioni si sincronizzano tra i dispositivi collegati allo stesso account, anche offline (le modifiche partono appena torna la rete). La API key di Claude non viene mai caricata online: va inserita su ogni dispositivo.

Configurazione, una volta sola (circa 10 minuti), su [console.firebase.google.com](https://console.firebase.google.com) con un account Google:

1. **Crea un progetto** (es. "sacrilegon"). Google Analytics non serve.
2. **Authentication → Inizia → Metodo di accesso → Email/password** → Attiva → Salva.
3. **Firestore Database → Crea database** → posizione in Europa (es. `eur3`) → modalità di produzione → Crea. Poi scheda **Regole**: incolla il contenuto di [`firestore.rules`](firestore.rules) e premi **Pubblica**. Così ognuno può leggere e scrivere solo i propri dati.
4. **Impostazioni progetto (ingranaggio) → Le tue app → icona Web `</>`** → nome "Sacrilegon" → Registra app. Copia l'oggetto `firebaseConfig` che compare e incollalo in [`src/firebase-config.ts`](src/firebase-config.ts) al posto di `null`. Non è un segreto: l'accesso ai dati è protetto dall'account e dalle regole.

Poi nell'app: **Impostazioni → Sincronizzazione** → *Crea account* sul primo dispositivo, *Accedi* con la stessa email e password sugli altri. Le battute già presenti su ogni dispositivo vengono unite.

Il piano gratuito di Firebase (Spark) basta ampiamente per un uso personale.

## Costi

Ogni analisi è una chiamata all'API di Claude pagata con la tua chiave. Con Claude Opus 5.5 (predefinito) una battuta costa indicativamente pochi centesimi; nelle Impostazioni puoi scegliere Sonnet 5.5 o Haiku 5.5 per spendere meno. La ricerca gratuita non costa nulla. La verifica automatica, invece, costa in più (le ricerche web sono a pagamento: circa 1 centesimo di dollaro l'una, più i token delle pagine lette); con Haiku la verifica usa Sonnet 5.5, perché Haiku non supporta la ricerca web.

## Sviluppo

```bash
npm install
npm run dev      # server locale, raggiungibile anche dal telefono nella stessa rete
npm run build    # build di produzione in dist/
```

Il microfono e l'installazione funzionano solo su HTTPS (o `localhost`).

Codice: `src/main.ts` (interfaccia), `src/claude.ts` (prompt e schema dell'analisi), `src/speech.ts` (dettatura), `src/store.ts` (salvataggio locale), `src/scaletta.ts` (scalette), `src/palco.ts` (modalità palco), `src/sync.ts` (sincronizzazione), `src/importa.ts` e `src/documenti.ts` (importazione da file), `src/ui.ts` (elementi comuni).
