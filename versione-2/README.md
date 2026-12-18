# Verbali Riunioni 2

Versione essenziale: registra la riunione, la trascrive sul computer, riconosce quando torna a parlare la stessa persona ed esporta. Niente nomi, AI o verbale: per quelli c'è la [versione 1](../README.md), che resta invariata.

## Come si usa

1. Fai doppio clic su `Avvia Verbali 2.bat`. I requisiti sono quelli della versione 1, tranne lo pseudonimizzatore, che qui non serve.
2. Premi **Registra**, oppure **Usa un file audio**.
3. Premi **Termina e trascrivi**.
4. Controlla gli speaker, aggiungi eventuali note ed esporta in Word o come testo.

Se il computer si blocca, resta quanto registrato fino a pochi secondi prima: apri la registrazione dall'elenco e premi **Trascrivi**.

## Riunioni online

1. In **Riunione** scegli **Online: microfono e computer**.
2. Indossa le cuffie: senza, le voci degli altri entrano anche dal microfono.
3. Premi **Registra**. Il browser chiede cosa condividere: scegli lo schermo intero, oppure la scheda della riunione se la segui nel browser, e attiva la condivisione dell'audio. Viene salvato solo l'audio.
4. Controlla che la barra **Audio del computer** si muova quando parlano gli altri.

Con lo schermo intero vengono registrati anche gli altri suoni del computer, come le notifiche. Non premere "Interrompi condivisione" prima della fine: da quel momento resterebbe solo il microfono.

In alternativa registra dalla piattaforma e carica il file con **Usa un file audio**.

## Veloce o accurata

| Modalità | Modello | Tempi |
|---|---|---|
| **Veloce** (predefinita) | Parakeet TDT 0.6B v3 | Pochi minuti per un'ora di riunione |
| **Accurata** | Whisper large-v3-turbo | Può durare quasi quanto la riunione |

La modalità Accurata prende da Parakeet il momento esatto di ogni parola, perché Whisper dopo le pause lo anticipa e le prime parole di uno speaker finirebbero a quello precedente.

Se il testo contiene molti errori, in fondo alla pagina puoi ripetere la trascrizione con l'altra modalità: le note restano, testo e speaker vengono sostituiti. Il modello veloce (490 MB) si scarica al primo avvio.

Alla fine il programma cerca i punti in cui si sente parlare ma manca il testo, e li riprova. Se non riesce a capirli scrive **[incomprensibile]**: con il pulsante dell'orario li riascolti. Quando due persone parlano insieme di solito viene trascritta solo la voce più forte.

## Gli speaker

La stessa persona ha sempre lo stesso numero, anche quando parla in momenti diversi. Se il risultato non convince:

- **Persone e Ricalcola**: indica quante persone hanno parlato. Richiede pochi secondi, senza ripetere la trascrizione.
- **È la stessa persona di...**: unisce due speaker. **Separa** annulla.

Il segno **(?)** indica un intervento breve o poco chiaro, attribuito allo speaker più simile. Le voci che si sovrappongono possono essere attribuite male. Aiuta molto un microfono al centro del tavolo.

## Dati e riservatezza

Registrazioni, trascrizioni e impronte delle voci sono in `versione-2/dati-locali/`, esclusa da Git e **non cifrata**. Niente viene inviato in rete. "Elimina solo l'audio" cancella anche le impronte.

La trascrizione contiene i nomi pronunciati: prima di darla a un'AI esterna vanno protetti.

## Per chi sviluppa

- Usa librerie, modelli e parte audio della versione 1: la cartella `versione-2` non funziona da sola.
- L'aspetto segue l'immagine coordinata: `public/immagine-coordinata/` ne è una copia e non si modifica qui. In `public/stile.css` c'è solo ciò che è specifico.
- Porta 4331, modificabile con `PORT`: le due versioni possono restare aperte insieme.
- Test: `node --test test/` da questa cartella.
- `elabora.py` analizza finestre di 10 secondi, ricava un'impronta per ogni voce e riunisce quelle simili. Le soglie sono all'inizio del file.
- `scarica_veloce.py` scarica Parakeet in `../modelli/parakeet` e ne verifica l'impronta SHA-256. Il modello è di NVIDIA: prima di ridistribuirlo controlla la licenza.

## English

Lean version: record a meeting, transcribe it locally, keep the same speaker number whenever the same person talks, add notes and export to Word or text. Choose the fast mode (Parakeet, a few minutes per hour of audio) or the accurate one (Whisper, close to real time). Start it with `Avvia Verbali 2.bat`. It relies on the libraries and models of version 1 in the parent folder. Nothing leaves the computer.
