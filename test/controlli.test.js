// Prova i controlli su una copia finta del programma, togliendo un file alla volta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { controlla, pythonAudio } from '../controlli.js';

const QUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOTORE = '<script>\n"use strict";\nconst deriveKeys=0,encryptVault=0,decryptVault=0,emptyVault=0,personCode=0,csvRoster=0,transformText=0,residualCheck=0,reindex=0;let vault=null,VID=null;\nconst $=id=>document.getElementById(id);\n</script>';

function copiaFinta(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'controlli-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const metti = (f, contenuto = 'x') => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), contenuto); };
  for (const f of ['server.js', 'sospetti.js', 'ai.js', 'documento.js', 'public/index.html', 'public/app.js', 'public/stile.css', 'skill/verbale-scuola/SKILL.md', 'audio/trascrivi.py', 'audio/scarica_modelli.py', 'audio/pyproject.toml',
    'node_modules/docx/package.json', 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2']) metti(f);
  metti('package.json', '{"type":"module"}');
  metti('pseudonimi.js', fs.readFileSync(path.join(QUI, 'pseudonimi.js')));
  metti('Anonimizzatore_Studenti.html', MOTORE);
  for (const [f, n] of [['segmentazione.onnx', 6e6], ['voci.onnx', 27e6], ['whisper/model.bin', 1.61e9], ['whisper/config.json', 9], ['whisper/preprocessor_config.json', 9], ['whisper/tokenizer.json', 3e6], ['whisper/vocabulary.json', 2e6], ['whisper/completo', 0]]) {
    metti(`modelli/${f}`, '');
    // su Windows truncate riserva lo spazio: per il file grande basta, viene cancellato subito
    fs.truncateSync(path.join(d, 'modelli', f), n);
  }
  metti(path.relative(d, pythonAudio(d)));
  metti('audio/.venv/pyvenv.cfg', `home = ${d}\n`);
  const pacchetti = process.platform === 'win32' ? 'audio/.venv/Lib/site-packages' : 'audio/.venv/lib/python3.12/site-packages';
  for (const p of ['faster_whisper', 'sherpa_onnx', 'av', 'numpy']) metti(`${pacchetti}/${p}/__init__.py`);
  return { d, metti, via: (f) => fs.rmSync(path.join(d, f), { recursive: true }), esito: () => controlla(d, path.join(d, 'dati-locali')) };
}

test('riconosce ciò che manca e se impedisce l\'avvio', async (t) => {
  delete process.env.PSEUDONIMIZZATORE;
  const c = copiaFinta(t);
  assert.deepEqual(await c.esito(), []);

  fs.truncateSync(path.join(c.d, 'modelli/whisper/model.bin'), 1000);
  let [p, ...altri] = await c.esito();
  assert.deepEqual([p.id, p.blocca, p.manca, altri.length], ['audio', false, ['modelli/whisper/model.bin'], 0], 'download interrotto');

  c.via('audio/.venv');
  [p] = await c.esito();
  assert.ok(p.manca.includes('audio/.venv'));

  c.metti('Anonimizzatore_Studenti.html', '<html></html>');
  assert.match((await c.esito()).find((x) => x.id === 'pseudonimizzatore').testo, /danneggiato/);
  c.via('Anonimizzatore_Studenti.html');
  assert.match((await c.esito()).find((x) => x.id === 'pseudonimizzatore').testo, /non è stato trovato/);

  c.via('node_modules');
  assert.equal((await c.esito()).find((x) => x.id === 'librerie').blocca, true);
  c.metti('public/app.js', '');
  c.via('ai.js');
  const prog = (await c.esito()).find((x) => x.id === 'programma');
  assert.deepEqual([prog.blocca, prog.manca], [true, ['ai.js', 'public/app.js']], 'assente o vuoto');
});
