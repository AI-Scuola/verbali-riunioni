"""Scarica una sola volta il modello veloce (Parakeet) in ../modelli/parakeet."""
import hashlib
import shutil
import tarfile
import urllib.request
from pathlib import Path

NOME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{NOME}.tar.bz2"
SHA256 = "a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1"
FILE = {"encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"}


def main() -> None:
    dest = Path(__file__).resolve().parent.parent / "modelli" / "parakeet"
    dest.mkdir(parents=True, exist_ok=True)
    archivio = dest / "parakeet.parziale"
    urllib.request.urlretrieve(URL, archivio)
    with archivio.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != SHA256:
            archivio.unlink()
            raise SystemExit("Il file scaricato non corrisponde a quello atteso.")
    print("Estraggo il modello: può volerci qualche minuto...", flush=True)
    # si estraggono solo i file noti, senza usare i percorsi contenuti nell'archivio
    with tarfile.open(archivio, "r|bz2") as t:
        for voce in t:
            nome = voce.name.removeprefix(f"{NOME}/")
            if nome in FILE:
                with (dest / nome).open("wb") as f:
                    shutil.copyfileobj(t.extractfile(voce), f)
    archivio.unlink()
    (dest / "completo").touch()


if __name__ == "__main__":
    main()
