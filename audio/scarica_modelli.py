"""Scarica una sola volta i modelli in ../modelli. È l'unico passaggio audio che usa la rete."""
import tarfile
import urllib.request
from pathlib import Path

from faster_whisper import download_model

MODELLI = Path(__file__).resolve().parent.parent / "modelli"
GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
SEGMENTAZIONE = "sherpa-onnx-pyannote-segmentation-3-0"
VOCI = "wespeaker_en_voxceleb_resnet34_LM.onnx"


# Dimensioni minime: un file più piccolo è un download interrotto. Le stesse sono in controlli.js.
WHISPER = {"model.bin": 1_600_000_000, "config.json": 1, "preprocessor_config.json": 1,
           "tokenizer.json": 2_000_000, "vocabulary.json": 1_000_000}


def intero(f: Path, minimo: int) -> bool:
    return f.is_file() and f.stat().st_size >= minimo


def scarica(url: str, dest: Path) -> None:
    parziale = dest.with_suffix(dest.suffix + ".parziale")
    urllib.request.urlretrieve(url, parziale)
    parziale.replace(dest)


def main() -> None:
    MODELLI.mkdir(exist_ok=True)
    if not intero(MODELLI / "segmentazione.onnx", 5_900_000):
        print("Modello per i cambi di voce (7 MB)...", flush=True)
        archivio = MODELLI / "segmentazione.tar.bz2"
        scarica(f"{GH}/speaker-segmentation-models/{SEGMENTAZIONE}.tar.bz2", archivio)
        # si estrae solo il modello, senza usare i percorsi contenuti nell'archivio
        with tarfile.open(archivio) as t:
            dati = t.extractfile(f"{SEGMENTAZIONE}/model.onnx").read()
        (MODELLI / "segmentazione.onnx").write_bytes(dati)
        archivio.unlink()
    if not intero(MODELLI / "voci.onnx", 26_000_000):
        print("Modello per riconoscere le voci (27 MB)...", flush=True)
        scarica(f"{GH}/speaker-recongition-models/{VOCI}", MODELLI / "voci.onnx")
    whisper = MODELLI / "whisper"
    if not (whisper / "completo").exists() or not all(intero(whisper / f, n) for f, n in WHISPER.items()):
        print("Whisper large-v3-turbo (1,6 GB)...", flush=True)
        (whisper / "completo").unlink(missing_ok=True)
        for f, n in WHISPER.items():
            if not intero(whisper / f, n):
                (whisper / f).unlink(missing_ok=True)
        download_model("large-v3-turbo", output_dir=str(whisper))
        (whisper / "completo").touch()
    print("Modelli pronti.", flush=True)


if __name__ == "__main__":
    main()
