# Verbali Riunioni

**Autori / Authors:** Enrico Bassi e Liceo Norberto Rosa

[Italiano](#italiano) · [English](#english)

## Italiano

Verbali Riunioni registra una riunione scolastica, la trascrive sul computer, riconosce quando torna a parlare la stessa persona ed esporta il testo in Word o come testo semplice. Audio e trascrizione restano sul computer: niente viene inviato in rete.

### Cosa serve

- Windows con Google Chrome o Microsoft Edge.
- [Node.js](https://nodejs.org) 20 o successivo e [uv](https://docs.astral.sh/uv/).
- Circa 3 GB liberi. Al primo avvio vengono scaricati le librerie e i modelli (circa 2,2 GB).
- Internet solo per il primo avvio.

### Come si usa

1. Scarica [lo ZIP](https://github.com/AI-Scuola/verbali-riunioni/archive/refs/heads/main.zip) ed estrailo.
2. Fai doppio clic su `Avvia Verbali.bat`.
3. Premi **Registra**, oppure **Usa un file audio**.
4. Premi **Termina e trascrivi**.
5. Controlla gli speaker, aggiungi eventuali note ed esporta in Word o come testo.

Se il computer si blocca, resta quanto registrato fino a pochi secondi prima: apri la registrazione dall'elenco e premi **Trascrivi**.

A ogni avvio il programma controlla file, librerie e modelli, riconosce i download interrotti e scarica di nuovo ciò che manca. Per il solo controllo: `node controlli.js`.

### Riunioni online

1. In **Riunione** scegli **Online: microfono e computer**.
2. Indossa le cuffie: senza, le voci degli altri entrano anche dal microfono.
3. Premi **Registra**. Il browser chiede cosa condividere: scegli lo schermo intero, oppure la scheda della riunione se la segui nel browser, e attiva la condivisione dell'audio. Viene salvato solo l'audio.
4. Controlla che la barra **Audio del computer** si muova quando parlano gli altri.

Con lo schermo intero vengono registrati anche gli altri suoni del computer, come le notifiche. Non premere "Interrompi condivisione" prima della fine: da quel momento resterebbe solo il microfono.

In alternativa registra dalla piattaforma e carica il file con **Usa un file audio**.

### Veloce o accurata

| Modalità | Modello | Tempi |
|---|---|---|
| **Veloce** (predefinita) | Parakeet TDT 0.6B v3 | Pochi minuti per un'ora di riunione |
| **Accurata** | Whisper large-v3-turbo | Può durare quasi quanto la riunione |

La modalità Accurata prende da Parakeet il momento esatto di ogni parola, perché Whisper dopo le pause lo anticipa e le prime parole di uno speaker finirebbero a quello precedente.

Se il testo contiene molti errori, in fondo alla pagina puoi ripetere la trascrizione con l'altra modalità: le note restano, testo e speaker vengono sostituiti.

Alla fine il programma cerca i punti in cui si sente parlare ma manca il testo, e li riprova. Se non riesce a capirli scrive **[incomprensibile]**: con il pulsante dell'orario li riascolti. Quando due persone parlano insieme di solito viene trascritta solo la voce più forte.

### Gli speaker

La stessa persona ha sempre lo stesso numero, anche quando parla in momenti diversi. Se il risultato non convince:

- **Persone e Ricalcola**: indica quante persone hanno parlato. Richiede pochi secondi, senza ripetere la trascrizione.
- **È la stessa persona di...**: unisce due speaker. **Separa** annulla.

Il segno **(?)** indica un intervento breve o poco chiaro, attribuito allo speaker più simile. Le voci che si sovrappongono possono essere attribuite male. Aiuta molto un microfono al centro del tavolo.

### Dati e riservatezza

- Registrazioni, trascrizioni e impronte delle voci sono in `dati-locali/`, esclusa da Git. **Non sono cifrate**: usa un computer con il disco protetto, per esempio con BitLocker.
- Informa i presenti che la riunione viene registrata, anche online, e concorda con il DPO della scuola come registrare e quanto conservare.
- "Elimina solo l'audio" cancella anche le impronte delle voci e conserva testo e note.
- La trascrizione contiene i nomi pronunciati: prima di darla a un'AI esterna vanno protetti, per esempio con l'Anonimizzatore Dati Studenti.

### Per chi sviluppa

- `npm start` avvia, `npm test` esegue i test. La porta predefinita è 4331 e si cambia con `PORT`; `VERBALI_DATI` sposta la cartella dei dati.
- `server.js` gestisce registrazioni ed esportazione, `elabora.py` trascrive e riconosce le voci. Analizza finestre di 10 secondi, ricava un'impronta per ogni voce e riunisce quelle simili: le soglie sono all'inizio del file.
- `audio/` contiene l'ambiente Python e `scarica_modelli.py`; `scarica_veloce.py` scarica Parakeet e ne verifica l'impronta SHA-256. Il modello è di NVIDIA: prima di ridistribuirlo controlla la licenza.
- Modelli: Whisper large-v3-turbo tramite faster-whisper; Parakeet TDT 0.6B v3, pyannote segmentation 3.0 e WeSpeaker ResNet34 tramite sherpa-onnx.
- L'aspetto segue l'immagine coordinata: `public/immagine-coordinata/` ne è una copia e non si modifica qui. In `public/stile.css` c'è solo ciò che è specifico.
- La versione precedente, con pseudonimizzazione, passaggio all'AI e verbale, è nel tag [`versione-1`](https://github.com/AI-Scuola/verbali-riunioni/tree/versione-1).

Dopo aver clonato il repo, un doppio clic su `Attiva sincronizzazione.bat` allinea ogni commit con GitHub e blocca i file che sembrano riservati.

Fa parte di [AI a Scuola](https://github.com/AI-Scuola/aiascuola), la raccolta di software per le scuole.

## English

Verbali Riunioni ("meeting minutes") records a school meeting, transcribes it locally, keeps the same speaker number whenever the same person talks, and exports to Word or plain text. Audio and transcript never leave the computer. The interface is in Italian.

- **Requirements**: Windows with Chrome or Edge, [Node.js](https://nodejs.org) 20+, [uv](https://docs.astral.sh/uv/), about 3 GB of free space. The first run downloads libraries and models (about 2.2 GB).
- **Use**: double-click `Avvia Verbali.bat`, record or load an audio file, then check the speakers, add notes and export.
- **Online meetings**: choose "Online" to record the microphone together with the computer's audio. Wear headphones and enable audio sharing when the browser asks.
- **Modes**: fast (Parakeet, a few minutes per hour of audio) or accurate (Whisper, close to real time).
- **Privacy**: data is kept in `dati-locali/`, ignored by Git and not encrypted. Tell participants they are being recorded.
- **Developers**: `npm start`, `npm test`. Default port 4331 (`PORT`). The previous version, with pseudonymisation and the AI step, is in the `versione-1` tag.

Part of [AI a Scuola](https://github.com/AI-Scuola/aiascuola), a collection of software for schools.

## Licenza e crediti

Copyright © 2026 Enrico Bassi e Liceo Norberto Rosa.

Verbali Riunioni è software libero, distribuito con licenza [EUPL-1.2](LICENSE) (European Union Public Licence): puoi usarlo, modificarlo e ridistribuirlo. Se distribuisci una versione modificata, o la fai usare ad altri in rete, devi renderne disponibile il codice con la stessa licenza o con una compatibile. Il programma è fornito senza garanzie. Il testo ufficiale in italiano è su [Joinup](https://joinup.ec.europa.eu/collection/eupl/eupl-text-eupl-12).

La licenza non riguarda il logo del Liceo Norberto Rosa, né i componenti di terzi, che mantengono le proprie:

- [docx](https://github.com/dolanmiu/docx) (MIT), installata con `npm`.
- Modelli di trascrizione Parakeet (NVIDIA) e Whisper: non sono nel repository, vengono scaricati al primo avvio con le loro licenze.
- Carattere Titillium Web: SIL Open Font License, testo in `public/immagine-coordinata/font/LICENZA-OFL.txt`.

### License and credits

Copyright © 2026 Enrico Bassi e Liceo Norberto Rosa.

Verbali Riunioni is free software, released under the [EUPL-1.2](LICENSE). The licence does not cover the Liceo Norberto Rosa logo or third-party components, which keep their own licences (listed above).
