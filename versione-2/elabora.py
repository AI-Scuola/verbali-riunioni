"""Trascrive una registrazione e riconosce quando torna a parlare la stessa persona.

Usa la lettura dell'audio, Whisper e i modelli della versione 1 (../audio, ../modelli).
Legge da stdin {"azione", "analisi", "voci", "audio", "wav", "motore"} e scrive su stdout una riga
JSON per evento: {"fase", "avanzamento"}, {"risultato"} oppure {"errore"}.
"trascrivi" fa tutto e salva l'analisi; "raggruppa" ridivide le voci in un attimo da quella.
Il motore è "veloce" (Parakeet) oppure "accurata" (Whisper).
"""
import json
import os
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "audio"))
import trascrivi as base  # noqa: E402

HZ = base.HZ
FINESTRA, PASSO = 10, 5  # secondi: di ogni finestra si tengono i 5 centrali, i più affidabili
MARGINE = (FINESTRA - PASSO) / 2
# Chi parla in ogni istante secondo il modello: nessuno, una di tre voci, due insieme.
ATTIVE = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1]], bool)

SOGLIA = 0.57  # somiglianza oltre la quale due gruppi lunghi sono la stessa persona
SOGLIA_BREVI = 0.45  # i gruppi brevi hanno un'impronta meno precisa
BREVE = 5.0  # secondi di parlato sotto i quali un gruppo è breve
SEME = 1.0  # sotto questa durata un gruppo non serve a trovare le persone, viene solo assegnato
MINIMO = 4.0  # sotto questa durata non nasce uno speaker: va al più simile
DUBBIO = 0.35  # somiglianza sotto la quale l'attribuzione è segnata come incerta

BUCO = 1.5  # secondi di parlato senza testo oltre i quali si riprova a trascrivere
SILENZIO = 0.003  # sotto questo volume (-50 dB) è solo rumore di fondo


def unitario(v):
    return v / (np.linalg.norm(v) + 1e-9)


# ---------- chi parla quando ----------
def trova_tratti(campioni):
    """Tratti (inizio, fine, gruppo, impronta, secondi puliti). Un gruppo è una voce dentro una finestra."""
    import onnxruntime as ort
    import sherpa_onnx as so

    opzioni = ort.SessionOptions()
    opzioni.intra_op_num_threads = base.THREADS
    modello = ort.InferenceSession(str(base.MODELLI / "segmentazione.onnx"), opzioni, providers=["CPUExecutionProvider"])
    ingresso = modello.get_inputs()[0].name
    estrattore = so.SpeakerEmbeddingExtractor(
        so.SpeakerEmbeddingExtractorConfig(model=str(base.MODELLI / "voci.onnx"), num_threads=base.THREADS))
    quadro, anticipo = 270 / HZ, 991 / HZ / 2 - 0.03  # passo e ritardo del modello
    tratti, gruppo = [], 0
    for inizio in range(-int(MARGINE * HZ), len(campioni), PASSO * HZ):
        x = campioni[max(inizio, 0):inizio + FINESTRA * HZ]
        if inizio < 0:
            x = np.concatenate([np.zeros(-inizio, "f4"), x])
        durata = len(x) / HZ
        if durata < MARGINE + 0.25:
            break
        base.invia(fase="voci", avanzamento=max(inizio, 0) / len(campioni))
        if np.abs(x).max() < 1e-3:
            continue
        esito = modello.run(None, {ingresso: np.pad(x, (0, FINESTRA * HZ - len(x)))[None, None].astype("f4")})[0][0]
        attive = ATTIVE[esito.argmax(-1)]
        for voce in attive.T:
            estremi = np.flatnonzero(np.diff(np.r_[False, voce, False])).reshape(-1, 2) * quadro + anticipo
            uniti = []
            for a, b in estremi:
                if uniti and a - uniti[-1][1] < 0.5:
                    uniti[-1][1] = b
                else:
                    uniti.append([a, b])
            parti = [(max(a, MARGINE), min(b, MARGINE + PASSO, durata)) for a, b in uniti if b - a >= 0.3]
            parti = [(a, b) for a, b in parti if b - a > 0.05]
            if not parti:
                continue
            # l'impronta usa tutta la finestra, ma solo dove la voce è sola
            sola = np.repeat(voce & (attive.sum(1) == 1), 270)[:len(x)]
            pulito = x[:len(sola)][sola]
            impronta = None
            if len(pulito) >= 0.8 * HZ:
                flusso = estrattore.create_stream()
                flusso.accept_waveform(HZ, pulito)
                flusso.input_finished()
                impronta = unitario(np.array(estrattore.compute(flusso))).round(4).tolist()
            for a, b in parti:
                # le finestre si sovrappongono a metà: ogni secondo viene contato due volte
                tratti.append([round(inizio / HZ + a, 2), round(inizio / HZ + b, 2), gruppo, impronta, round(len(pulito) / HZ / 2, 2)])
            gruppo += 1
    return sorted(tratti, key=lambda t: t[0])


def unisci(impronte, durate, soglia, soglia_brevi, quante=0):
    """Unisce via via i due gruppi più simili. Con "quante" ignora le soglie e si ferma a quel numero."""
    n = len(impronte)
    somme, durate = impronte * durate[:, None], durate.copy()
    etichette, vivi = np.arange(n), np.ones(n, bool)
    centri = somme / (np.linalg.norm(somme, axis=1, keepdims=True) + 1e-9)
    voti = centri @ centri.T - np.where(np.minimum(durate[:, None], durate) < BREVE, soglia_brevi, soglia)
    np.fill_diagonal(voti, -9)
    for _ in range(n - max(quante, 1)):
        i, j = divmod(int(voti.argmax()), n)
        if voti[i, j] < 0 and not quante:
            break
        somme[i] += somme[j]
        durate[i] += durate[j]
        etichette[etichette == j] = i
        vivi[j] = False
        centri[i] = unitario(somme[i])
        riga = centri @ centri[i] - np.where(np.minimum(durate, durate[i]) < BREVE, soglia_brevi, soglia)
        riga[~vivi] = riga[i] = -9
        voti[i] = voti[:, i] = riga
        voti[j] = voti[:, j] = -9
    return etichette


def persone(impronte, durate, quante):
    """Impronta media di ogni persona."""
    def medie(etichette, imp, dur):
        k = np.unique(etichette)
        return (np.array([unitario((imp[etichette == x] * dur[etichette == x][:, None]).sum(0)) for x in k]),
                np.array([dur[etichette == x].sum() for x in k]))

    # se l'utente indica più persone di quelle trovate, si diventa via via più severi nell'unire
    for severita in np.arange(0, 0.45 if quante else 0.01, 0.03):
        centri, totali = medie(unisci(impronte, durate, SOGLIA + severita, SOGLIA_BREVI + severita), impronte, durate)
        if (totali >= MINIMO).sum() >= quante:
            break
    tieni = totali >= MINIMO
    if tieni.sum() < max(quante, 1):
        tieni = np.isin(np.arange(len(totali)), np.argsort(-totali)[:max(quante, 1)])
    centri, totali = centri[tieni], totali[tieni]
    if quante and len(centri) > quante:
        centri, _ = medie(unisci(centri, totali, SOGLIA, SOGLIA_BREVI, quante), centri, totali)
    return centri


def raggruppa(tratti, quante: int = 0):
    """Riunisce i gruppi della stessa persona. Restituisce [(inizio, fine, voce)] e i tratti incerti."""
    gruppi = {}  # id -> [impronta, secondi]
    for a, b, g, impronta, *puliti in tratti:
        if not impronta:
            continue
        if puliti:
            gruppi[g] = [np.array(impronta), puliti[0]]
        else:  # analisi salvate dalla prima edizione: un gruppo ha un'impronta per ogni tratto
            x = gruppi.setdefault(g, [0, 0.0])
            x[0], x[1] = x[0] + np.array(impronta) * (b - a), x[1] + b - a
    if not gruppi:
        return [(a, b, 0) for a, b, *_ in tratti], []
    impronte = np.array([unitario(x[0]) for x in gruppi.values()])
    durate = np.array([x[1] for x in gruppi.values()])
    semi = durate >= SEME
    if semi.sum() < max(quante, 1):
        semi[:] = True
    somiglianze = impronte @ persone(impronte[semi], durate[semi], quante).T
    voce = dict(zip(gruppi, somiglianze.argmax(1).tolist()))
    incerti = {g for g, s in zip(gruppi, somiglianze.max(1)) if s < DUBBIO}

    noti = [t for t in tratti if t[2] in voce]
    fuori, dubbi = [], []
    for a, b, g, *_ in tratti:
        if g not in voce or g in incerti:
            dubbi.append((a, b))
        # senza impronta vale la voce riconosciuta più vicina nel tempo
        v = voce[g] if g in voce else voce[min(noti, key=lambda t: max(t[0] - b, a - t[1], 0))[2]]
        fuori.append((a, b, v))
    return fuori, dubbi


# ---------- testo ----------
def carica_parakeet():
    import sherpa_onnx as so

    d = base.MODELLI / "parakeet"
    if not (d / "completo").exists():
        return None
    return so.OfflineRecognizer.from_transducer(
        encoder=str(d / "encoder.int8.onnx"), decoder=str(d / "decoder.int8.onnx"), joiner=str(d / "joiner.int8.onnx"),
        tokens=str(d / "tokens.txt"), num_threads=base.THREADS, model_type="nemo_transducer")


def decodifica(modello, campioni, da: int, a: int):
    """Parole (inizio, fine, testo) tra due posizioni dell'audio."""
    flusso = modello.create_stream()
    flusso.accept_waveform(HZ, campioni[da:a])
    modello.decode_stream(flusso)
    r, parole = flusso.result, []
    for i, (pezzo, t) in enumerate(zip(r.tokens, r.timestamps)):
        inizio = da / HZ + t
        fine = min(inizio + max(r.durations[i] if i < len(r.durations) else 0, 0.08), a / HZ)
        if i == 0 or pezzo[:1] in " \u2581":  # il segno iniziale indica una parola nuova
            parole.append([inizio, fine, " " + pezzo.lstrip(" \u2581")])
        else:
            parole[-1][1:] = [fine, parole[-1][2] + pezzo]
    return parole


def parakeet(modello, campioni):
    """Trascrive con Parakeet, una frase alla volta."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    base.invia(fase="trascrizione", avanzamento=0)
    parole = []
    for p in get_speech_timestamps(campioni, VadOptions(min_silence_duration_ms=400, speech_pad_ms=200, max_speech_duration_s=24)):
        parole += decodifica(modello, campioni, p["start"], p["end"])
        base.invia(fase="trascrizione", avanzamento=p["end"] / len(campioni))
    return parole


def buchi(tratti, parole, durata: float):
    """Intervalli (inizio, fine) in cui qualcuno parla ma non c'è testo."""
    n = int(durata * 10) + 1
    parlato, scritto = np.zeros(n, bool), np.zeros(n, bool)
    for a, b, *_ in tratti:
        parlato[int(a * 10):int(b * 10)] = True
    for a, b, _ in parole:
        scritto[max(0, int(a * 10) - 5):int(b * 10) + 5] = True
    estremi = np.flatnonzero(np.diff(np.r_[False, parlato & ~scritto, False])).reshape(-1, 2) / 10
    return [(float(a), float(b)) for a, b in estremi if b - a >= BUCO]


def recupera(modello, campioni, tratti, parole):
    """Riprova i tratti di parlato rimasti senza testo. Quelli che restano vuoti vengono segnalati."""
    aggiunte = []
    for a, b in buchi(tratti, parole, len(campioni) / HZ):
        pezzo = campioni[int(a * HZ):int(b * HZ)]
        if np.sqrt((pezzo ** 2).mean()) < SILENZIO:
            continue
        trovate = []
        if modello:
            for k in np.arange(a, b, 24):
                da, al = max(0, int((k - 0.3) * HZ)), min(len(campioni), int((min(k + 24, b) + 0.3) * HZ))
                tratto = campioni[da:al]
                forte = np.zeros(al, "f4")
                forte[da:] = tratto * (0.5 / np.abs(tratto).max())  # alza le voci lontane
                trovate += [p for p in decodifica(modello, forte, da, al) if k <= (p[0] + p[1]) / 2 < min(k + 24, b)]
        aggiunte += trovate or ([[a, b, " [incomprensibile]"]] if b - a >= 2 else [])
    return sorted(parole + aggiunte, key=lambda p: p[0])


def risultato(analisi, quante: int):
    tratti, incerti = raggruppa(analisi["tratti"], quante)
    battute = base.componi(analisi["parole"], tratti)
    for u in battute:
        mezzo = (u["inizio"] + u["fine"]) / 2
        if any(a <= mezzo <= b for a, b in incerti):
            u["incerta"] = True
    return {"durata": analisi["durata"], "battute": battute}


def main() -> None:
    req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    quante = int(req.get("voci") or 0)
    file = Path(req["analisi"])
    if req["azione"] == "raggruppa":
        return base.invia(risultato=risultato(json.loads(file.read_text("utf-8")), quante))

    from faster_whisper import decode_audio

    base.invia(fase="lettura", avanzamento=0)
    campioni = decode_audio(req["audio"], sampling_rate=HZ)
    if len(campioni) < HZ:
        raise RuntimeError("La registrazione è vuota o troppo breve.")
    base.salva_wav(campioni, req["wav"])
    tratti = trova_tratti(campioni)
    modello = carica_parakeet()
    if req.get("motore") == "accurata":
        parole = [list(p) for p in base.trascrivi(campioni, "", req.get("lingua") or "it")]
    elif modello:
        parole = parakeet(modello, campioni)
    else:
        raise RuntimeError("Manca il modello per la trascrizione veloce.")
    if not parole:
        raise RuntimeError("Nella registrazione non è stato riconosciuto alcun parlato.")
    parole = recupera(modello, campioni, tratti, parole)
    analisi = {"durata": round(len(campioni) / HZ, 1), "tratti": tratti,
               "parole": [[round(a, 2), round(b, 2), t] for a, b, t in parole]}
    file.write_text(json.dumps(analisi, ensure_ascii=False), "utf-8")
    base.invia(risultato=risultato(analisi, quante))


if __name__ == "__main__":
    # Su Windows Python scriverebbe nella codifica del sistema: le lettere accentate arriverebbero rotte.
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        main()
    except Exception as e:  # noqa: BLE001
        base.invia(errore=str(e) or type(e).__name__)
        os._exit(1)
