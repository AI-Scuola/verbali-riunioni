"""Funzioni comuni per la trascrizione locale, usate da elabora.py."""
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


def voce_a(t: float, tratti, inizi) -> int:
    """Voce attiva all'istante t; nelle pause, quella del tratto più vicino."""
    if not tratti:
        return 0
    i = bisect_right(inizi, t)
    vicini = tratti[max(0, i - 6):i + 2]
    return min(vicini, key=lambda s: (max(s[0] - t, t - s[1], 0), s[1] - s[0]))[2]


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
