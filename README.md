# Battute – laboratorio comico

App per il telefono (web app installabile, PWA) per sviluppare uno spettacolo comico.

- **Pulsante REC con microfono**: detti la battuta, il telefono la trascrive in italiano.
- **Correzione**: Claude sistema ortografia, punteggiatura e parole fraintese senza toccare il tuo stile.
- **Suggerimenti**: tre riscritture – *più veloce*, *più articolata*, *più divertente* – con il perché. Puoi adottarne una con un tocco.
- **Catalogo**: tipologia (osservazionale, one-liner, black humor, satira…), intensità di black humor 0–5, durata stimata sul palco, temi.
- **Originalità**: giudizio (originale / nella media / scontata, voto 1–10) e segnalazione di cliché o battute simili note.
- **Verifica online**: Claude cerca sul web (fino a 5 ricerche, in italiano e inglese) battute uguali o simili e mostra verdetto (originale / simile / già esistente), le battute trovate con i link e le fonti consultate. Si lancia da ogni battuta o in automatico dopo l'analisi (Impostazioni).
- **Repertorio**: filtri, raggruppamento per tipologia / black humor / durata, minutaggio totale del materiale, esportazione in `.txt`, preferite.
- **Backup**: le battute restano sul telefono; esporta/importa un file JSON dalle Impostazioni.

## Come metterla sul telefono

1. Su GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Ogni push pubblica l'app (workflow `Pubblica su GitHub Pages`). L'indirizzo compare in Settings → Pages.
3. Apri l'indirizzo sul telefono:
   - **iPhone (Safari)**: Condividi → *Aggiungi alla schermata Home*.
   - **Android (Chrome)**: menu ⋮ → *Installa app*.
4. Nell'app vai su **Impostazioni** e incolla la tua API key di Anthropic (da console.anthropic.com → API Keys). La chiave resta salvata solo sul telefono.

Il riconoscimento vocale usa quello del telefono (Safari su iOS, Chrome su Android) e richiede internet.

## Costi

Ogni analisi è una chiamata all'API di Claude pagata con la tua chiave. Con Claude Opus 5.5 (predefinito) una battuta costa indicativamente pochi centesimi; nelle Impostazioni puoi scegliere Sonnet 5.5 o Haiku 5.5 per spendere meno. La verifica online costa in più (le ricerche web sono a pagamento: circa 1 centesimo di dollaro l'una, più i token delle pagine lette); con Haiku la verifica usa Sonnet 5.5, perché Haiku non supporta la ricerca web.

## Sviluppo

```bash
npm install
npm run dev      # server locale, raggiungibile anche dal telefono nella stessa rete
npm run build    # build di produzione in dist/
```

Il microfono e l'installazione funzionano solo su HTTPS (o `localhost`).

Codice: `src/main.ts` (interfaccia), `src/claude.ts` (prompt e schema dell'analisi), `src/speech.ts` (dettatura), `src/store.ts` (salvataggio locale).
