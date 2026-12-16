"""Trascrive un audio in locale e attribuisce ogni frase a una voce.

Legge da stdin {"audio", "wav", "voci", "nomi", "lingua"} e scrive su stdout una riga
JSON per evento: {"fase", "avanzamento"}, {"risultato"} oppure {"errore"}.
I nomi passano da stdin e non dagli argomenti, che sono visibili agli altri processi.
"""
import json
import os
import sys
import wave
from bisect import bisect_right
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
MODELLI = Path(__file__).resolve().parent.parent / "modelli"
HZ = 16000
THREADS = max(2, min(8, (os.cpu_count() or 4) // 2))


def invia(**evento) -> None:
    sys.stdout.write(json.dumps(evento, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def salva_wav(campioni, percorso: str) -> None:
    import numpy as np

    with wave.open(percorso, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(HZ)
        for i in range(0, len(campioni), HZ * 60):
            w.writeframes((np.clip(campioni[i:i + HZ * 60], -1, 1) * 32767).astype("<i2").tobytes())


def separa_voci(campioni, quante: int):
    import sherpa_onnx as so

    cfg = so.OfflineSpeakerDiarizationConfig(
        segmentation=so.OfflineSpeakerSegmentationModelConfig(
            pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model=str(MODELLI / "segmentazione.onnx")),
            num_threads=THREADS),
        embedding=so.SpeakerEmbeddingExtractorConfig(model=str(MODELLI / "voci.onnx"), num_threads=THREADS),
        clustering=so.FastClusteringConfig(num_clusters=quante if quante > 0 else -1, threshold=0.5),
        min_duration_on=0.3, min_duration_off=0.5)

    def avanti(fatti, totale):
        invia(fase="voci", avanzamento=fatti / max(totale, 1))
        return 0

    esito = so.OfflineSpeakerDiarization(cfg).process(campioni, callback=avanti).sort_by_start_time()
    return [(s.start, s.end, s.speaker) for s in esito]


def voce_a(t: float, tratti, inizi) -> int:
    """Voce attiva all'istante t; nelle pause, quella del tratto più vicino."""
    if not tratti:
        return 0
    i = bisect_right(inizi, t)
    vicini = tratti[max(0, i - 6):i + 2]
    return min(vicini, key=lambda s: (max(s[0] - t, t - s[1], 0), s[1] - s[0]))[2]


def componi(parole, tratti):
    """Unisce le parole (inizio, fine, testo) in battute, una per ogni cambio di voce."""
    inizi = [s[0] for s in tratti]
    voci = [voce_a((a + b) / 2, tratti, inizi) for a, b, _ in parole]
    # una parola isolata fra due della stessa voce è quasi sempre un errore di attribuzione
    for i in range(1, len(voci) - 1):
        if voci[i - 1] == voci[i + 1] != voci[i] and parole[i][1] - parole[i][0] < 0.5:
            voci[i] = voci[i - 1]
    battute = []
    for (a, b, testo), v in zip(parole, voci):
        u = battute[-1] if battute else None
        lunga = u and (a - u["fine"] > 2.5 or (b - u["inizio"] > 60 and u["testo"].rstrip()[-1:] in ".?!"))
        if u and u["voce"] == v and not lunga:
            u["testo"] += testo
            u["fine"] = round(b, 2)
        else:
            battute.append({"voce": v, "inizio": round(a, 2), "fine": round(b, 2), "testo": testo})
    for u in battute:
        u["testo"] = u["testo"].strip()
    battute = [u for u in battute if u["testo"]]
    ordine = {}  # numera le voci nell'ordine in cui intervengono
    for u in battute:
        u["voce"] = ordine.setdefault(u["voce"], len(ordine) + 1)
    return battute


def trascrivi(campioni, nomi: str, lingua: str):
    from faster_whisper import WhisperModel

    invia(fase="trascrizione", avanzamento=0)

    modello = WhisperModel(str(MODELLI / "whisper"), device="cpu", compute_type="int8", cpu_threads=THREADS)
    segmenti, info = modello.transcribe(
        campioni, language=lingua, vad_filter=True, word_timestamps=True,
        condition_on_previous_text=False, hotwords=nomi or None)
    parole = []
    for s in segmenti:
        parole += [(p.start, p.end, p.word) for p in s.words or []]
        invia(fase="trascrizione", avanzamento=min(1, s.end / max(info.duration, 0.1)))
    return parole


def main() -> None:
    req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    if not (MODELLI / "whisper" / "completo").exists():
        raise RuntimeError("Modelli non trovati: avvia di nuovo il programma per scaricarli.")
    from faster_whisper import decode_audio

    invia(fase="lettura", avanzamento=0)
    campioni = decode_audio(req["audio"], sampling_rate=HZ)
    if len(campioni) < HZ:
        raise RuntimeError("La registrazione è vuota o troppo breve.")
    salva_wav(campioni, req["wav"])
    tratti = separa_voci(campioni, int(req.get("voci") or 0))
    parole = trascrivi(campioni, req.get("nomi") or "", req.get("lingua") or "it")
    if not parole:
        raise RuntimeError("Nella registrazione non è stato riconosciuto alcun parlato.")
    invia(risultato={"durata": round(len(campioni) / HZ, 1), "battute": componi(parole, tratti)})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        invia(errore=str(e) or type(e).__name__)
        sys.exit(1)
