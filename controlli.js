// Verifica che ci sia tutto il necessario. Usa solo moduli di Node, così funziona anche
// quando le librerie mancano. Da riga di comando ("node controlli.js") stampa l'esito ed esce con:
// 0 tutto pronto, 1 il programma non può partire, 2 mancano le librerie, 3 manca la parte audio.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const NODE_MINIMO = 20;

const PROGRAMMA = ['server.js', 'esporta.js', 'elabora.py', 'scarica_veloce.py', 'package.json', 'public/index.html', 'public/app.js', 'public/stile.css', 'audio/trascrivi.py', 'audio/scarica_modelli.py', 'audio/pyproject.toml'];
const LIBRERIE = ['node_modules/docx/package.json'];
// Dimensione minima in byte: un file più piccolo è un download interrotto.
const MODELLI = {
  'modelli/segmentazione.onnx': 5_900_000,
  'modelli/voci.onnx': 26_000_000,
  'modelli/whisper/model.bin': 1_600_000_000,
  'modelli/whisper/config.json': 1,
  'modelli/whisper/preprocessor_config.json': 1,
  'modelli/whisper/tokenizer.json': 2_000_000,
  'modelli/whisper/vocabulary.json': 1_000_000,
  'modelli/whisper/completo': 0,
};

export const pythonAudio = (radice = QUI) => path.join(radice, 'audio', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

const dimensione = (f) => { try { const s = fs.statSync(f); return s.isFile() ? s.size : -1; } catch { return -1; } };

function mancaAudio(radice) {
  const manca = Object.entries(MODELLI).filter(([f, min]) => dimensione(path.join(radice, f)) < min).map(([f]) => f);
  const python = pythonAudio(radice);
  if (dimensione(python) < 0) return ['audio/.venv', ...manca];
  const venv = path.join(radice, 'audio', '.venv');
  let pacchetti = path.join(venv, 'Lib', 'site-packages');
  if (process.platform !== 'win32') {
    const v = fs.readdirSync(path.join(venv, 'lib')).find((n) => n.startsWith('python'));
    pacchetti = path.join(venv, 'lib', v || '', 'site-packages');
  }
  for (const p of ['faster_whisper', 'sherpa_onnx', 'av', 'numpy']) if (!fs.existsSync(path.join(pacchetti, p))) manca.push(`libreria audio ${p}`);
  // L'ambiente usa il Python del computer: se viene disinstallato, smette di funzionare.
  const casa = /^home\s*=\s*(.+)$/m.exec(fs.readFileSync(path.join(venv, 'pyvenv.cfg'), 'utf8'))?.[1].trim();
  if (casa && !fs.existsSync(casa)) manca.push('Python usato dalla parte audio');
  return manca;
}

/** Elenco dei problemi: {id, blocca, testo, rimedio, manca}. Vuoto se è tutto pronto. */
export async function controlla(radice = QUI) {
  const problemi = [];
  const assenti = (elenco) => elenco.filter((f) => dimensione(path.join(radice, f)) <= 0);

  if (Number(process.versions.node.split('.')[0]) < NODE_MINIMO) {
    problemi.push({ id: 'node', blocca: true, manca: [], testo: `Node.js ${process.versions.node} è troppo vecchio.`, rimedio: `Installa la versione ${NODE_MINIMO} o successiva da https://nodejs.org.` });
  }
  const programma = assenti(PROGRAMMA);
  if (programma.length) problemi.push({ id: 'programma', blocca: true, manca: programma, testo: 'Mancano dei file del programma.', rimedio: 'Scarica di nuovo la cartella del programma. Conserva dati-locali: contiene le tue riunioni.' });
  const librerie = assenti(LIBRERIE);
  if (librerie.length) problemi.push({ id: 'librerie', blocca: true, manca: librerie, testo: 'Mancano delle librerie.', rimedio: 'Collega il computer a Internet e riapri "Avvia Verbali.bat".' });

  let audio;
  try { audio = mancaAudio(radice); } catch { audio = ['audio/.venv']; }
  if (audio.length) problemi.push({ id: 'audio', blocca: false, manca: audio, testo: 'La trascrizione non è disponibile: mancano dei file. Puoi comunque registrare.', rimedio: 'Collega il computer a Internet, chiudi il programma e riapri "Avvia Verbali.bat": scaricherà ciò che manca.' });

  return problemi;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problemi = await controlla();
  for (const p of problemi) {
    console.log(`\n[${p.blocca ? 'ERRORE' : 'AVVISO'}] ${p.testo}`);
    for (const f of p.manca) console.log(`  - ${f}`);
    console.log(`  ${p.rimedio}`);
  }
  if (!problemi.length) console.log('Controllo dei file: tutto pronto.');
  const ha = (id) => problemi.some((p) => p.id === id);
  process.exitCode = ha('node') || ha('programma') ? 1 : ha('librerie') ? 2 : ha('audio') ? 3 : 0;
}
