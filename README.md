# Verbali Riunioni

[Italiano](#italiano) · [English](#english)

## Italiano

Verbali Riunioni accompagna dalla registrazione di una riunione scolastica al verbale in Word. Audio, trascrizione e nomi restano sul computer. All'AI esterna arriva solo un testo con i codici al posto dei nomi.

### Come funziona

1. **Riunione**: registra dal microfono o carica un file audio, e inserisci i dati della riunione.
2. **Trascrizione**: il computer trascrive e divide il testo per voce. Ascolti un esempio di ogni voce e scrivi chi è.
3. **Nomi protetti**: lo pseudonimizzatore sostituisce nomi, date, codici fiscali e contatti. Il programma segnala le parole che potrebbero essere nomi sfuggiti e chiede di controllare il testo.
4. **AI**: copi istruzioni e testo in Gemini o in un'altra AI e incolli la risposta, oppure invii tutto con la chiave API di Gemini.
5. **Verbale**: i codici tornano nomi. Rileggi, correggi e scarichi il documento Word.

### Cosa serve

- Windows con Google Chrome o Microsoft Edge.
- [Node.js](https://nodejs.org) 20 o successivo e [uv](https://docs.astral.sh/uv/).
- Il file `Anonimizzatore_Studenti.html` dell'Anonimizzatore Dati Studenti.
- Circa 2,5 GB liberi. Al primo avvio vengono scaricati i modelli (1,7 GB) e le librerie.
- Internet solo per il primo avvio e per il passaggio all'AI.

### Come si usa

1. Scarica [lo ZIP](https://github.com/AI-Scuola/verbali-riunioni/archive/refs/heads/main.zip) ed estrailo.
2. Copia `Anonimizzatore_Studenti.html` in questa cartella. In alternativa scrivi il suo percorso in `dati-locali/impostazioni.json`: `{"pseudonimizzatore": "C:/percorso/Anonimizzatore_Studenti.html"}`.
3. Fai doppio clic su `Avvia Verbali.bat`.
4. Segui i cinque passaggi.

Per usare gli studenti già inseriti nell'Anonimizzatore, esporta da lì il backup cifrato (Archivio, "Esporta backup cifrato"), importalo al passaggio 3 e usa la stessa password. I codici sono gli stessi nei due programmi.

### Controllo all'avvio

A ogni avvio il programma verifica file, librerie, modelli e pseudonimizzatore, e riconosce anche i download interrotti.

- Librerie e modelli mancanti vengono scaricati di nuovo.
- Se manca solo la parte audio o lo pseudonimizzatore, il programma si apre lo stesso e spiega cosa non è disponibile. Dopo aver rimesso il file, premi "Controlla di nuovo".
- Se mancano file del programma, l'avvio si ferma e mostra quali.

Per il solo controllo: `node controlli.js`.

### Per una buona trascrizione

- Metti il microfono al centro del tavolo, meglio se da conferenza.
- Scrivi prima i nomi che verranno citati: il modello li riconosce meglio.
- Indica quante persone parlano, se lo sai.
- Le voci che si sovrappongono vengono trascritte e attribuite male.

### Dati e riservatezza

- Registrazioni, trascrizioni e verbali sono in `dati-locali/`, esclusa da Git. **Non sono cifrati**: usa un computer con il disco protetto, per esempio con BitLocker. L'archivio dei nomi e la chiave API invece sono cifrati con la password.
- La pseudonimizzazione non è anonimizzazione: il testo resta un dato personale per il GDPR. Prima di usare il programma con riunioni vere, concorda con il DPO della scuola l'informativa, la registrazione e il servizio AI.
- Vengono sostituiti solo i nomi conosciuti. Il controllo prima dell'invio spetta a chi redige il verbale.
- Elimina la registrazione quando non serve più: c'è un pulsante nel passaggio 5.

### Collegare altri software

Finché il programma è aperto, lo pseudonimizzatore è disponibile anche per altri programmi sullo stesso computer, all'indirizzo `http://localhost:4330/api/`. Le richieste POST vogliono l'intestazione `X-Verbali: 1` e un corpo JSON.

| Richiesta | Corpo | Risposta |
|---|---|---|
| `POST sblocca` | `{"password": "..."}` | `{"aperto": true}` |
| `POST nomi` | `{"nomi": "Rossi;Mario\nBianchi;Anna"}` | `{"aggiunti": 2}` |
| `POST pseudonimizza` | `{"testo": "...", "nomi": "...", "date": true}` | `{"testo": "...", "conteggi": {...}}` |
| `POST ripristina` | `{"testo": "...", "date": true}` | `{"testo": "...", "ripristinati": 3, "sconosciuti": []}` |
| `GET backup`, `POST backup` | il backup cifrato | |
| `POST blocca` | | `{}` |

Con l'archivio aperto, qualsiasi programma del computer può chiedere di ripristinare i nomi. L'archivio si blocca dopo un'ora senza attività.

### Per chi sviluppa

- `npm start` avvia, `npm test` esegue i test. La porta predefinita è 4330 e si cambia con `PORT`.
- Le istruzioni per l'AI sono in `skill/verbale-scuola/SKILL.md`, nel formato delle Agent Skills: si possono modificare e usare anche da sole.
- `pseudonimi.js` carica il motore dal file HTML dell'Anonimizzatore senza modificarlo. Se la struttura del file cambia, il programma lo segnala all'avvio.
- Modelli: Whisper large-v3-turbo tramite faster-whisper; pyannote segmentation 3.0 e WeSpeaker ResNet34 tramite sherpa-onnx.

Dopo aver clonato il repo, un doppio clic su `Attiva sincronizzazione.bat` allinea ogni commit con GitHub e blocca i file che sembrano riservati.

Fa parte di [AI a Scuola](https://github.com/AI-Scuola/aiascuola), la raccolta di software per le scuole.

## English

Verbali Riunioni ("meeting minutes") takes a school meeting from recording to minutes in Word. Audio, transcript and names stay on the computer. The external AI only receives text with codes in place of names. The interface is in Italian.

### How it works

1. **Riunione**: record from the microphone or load an audio file, and enter the meeting details.
2. **Trascrizione**: the computer transcribes and splits the text by voice. You listen to a sample of each voice and enter who it is.
3. **Nomi protetti**: the pseudonymiser replaces names, dates, tax codes and contacts. The app flags words that might be missed names and asks you to check the text.
4. **AI**: copy the instructions and text into Gemini or another AI and paste the answer back, or send everything with a Gemini API key.
5. **Verbale**: codes become names again. Review, correct and download the Word document.

### Requirements

- Windows with Google Chrome or Microsoft Edge.
- [Node.js](https://nodejs.org) 20 or later and [uv](https://docs.astral.sh/uv/).
- The `Anonimizzatore_Studenti.html` file from Anonimizzatore Dati Studenti.
- About 2.5 GB of free space. The first run downloads the models (1.7 GB) and libraries.
- Internet only for the first run and the AI step.

### How to use it

1. Download [the ZIP](https://github.com/AI-Scuola/verbali-riunioni/archive/refs/heads/main.zip) and extract it.
2. Copy `Anonimizzatore_Studenti.html` into this folder, or put its path in `dati-locali/impostazioni.json`: `{"pseudonimizzatore": "C:/path/Anonimizzatore_Studenti.html"}`.
3. Double-click `Avvia Verbali.bat`.
4. Follow the five steps.

At every start the app checks its files, libraries, models and the pseudonymiser. It downloads missing libraries and models again, and explains anything it cannot fix.

To reuse students already entered in the Anonimizzatore, export its encrypted backup, import it at step 3 and use the same password.

### Data and privacy

- Recordings, transcripts and minutes are kept in `dati-locali/`, which Git ignores. **They are not encrypted**: use a computer with a protected disk. The name archive and the API key are encrypted with the password.
- Pseudonymised text is still personal data under the GDPR. Before using the app with real meetings, agree on the privacy notice, the recording and the AI service with the school's DPO.
- Only known names are replaced. Checking the text before sending it is up to the person writing the minutes.

### Connecting other software

While the app is open, other programs on the same computer can use the pseudonymiser at `http://localhost:4330/api/`. See the table in the Italian section. POST requests need the `X-Verbali: 1` header and a JSON body.

### For developers

Run `npm start` to launch and `npm test` for the tests. The default port is 4330; change it with `PORT`. The AI instructions are in `skill/verbale-scuola/SKILL.md`.

After cloning, double-click `Attiva sincronizzazione.bat` to sync every commit with GitHub and block files that look confidential.

Part of [AI a Scuola](https://github.com/AI-Scuola/aiascuola), a collection of software for schools.
