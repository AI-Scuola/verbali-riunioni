import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { pythonAudio } from '../../controlli.js';
import { componi, creaTesto, creaWord, fraseA } from '../esporta.js';

const QUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const riunione = () => ({
  titolo: 'Perché è così', durata: 70, noteGenerali: 'Città', unioni: { 3: 1 }, note: [{ t: 12, testo: 'Da verificare' }],
  battute: [
    { voce: 1, inizio: 0, fine: 9, testo: 'Sì, è già così.' },
    { voce: 2, inizio: 10, fine: 20, testo: 'Però…' },
    { voce: 3, inizio: 21, fine: 22, testo: 'Più tardi.', incerta: true },
  ],
});

test('unioni e note seguono le frasi', () => {
  const b = componi(riunione());
  assert.deepEqual(b.map((x) => x.voce), [1, 2, 1]);
  assert.deepEqual(b.map((x) => x.nota), ['', 'Da verificare', '']);
});

test('una nota resta sulla sua frase anche se la successiva è vicina o la trascrizione viene ripetuta', () => {
  assert.equal(fraseA([{ inizio: 0 }, { inizio: 1 }, { inizio: 1.4 }], 1), 1);
  assert.equal(fraseA([{ inizio: 0 }, { inizio: 10.3 }], 10), 1);
  assert.equal(fraseA([{ inizio: 5 }], 1), 0);
});

test('il testo esportato conserva gli accenti', async () => {
  const t = creaTesto(riunione());
  assert.ok(t.startsWith('\uFEFFPerché è così'));
  assert.match(t, /\[00:00:10\] Speaker 2: Però…\r\n {2}Nota: Da verificare/);
  assert.match(t, /Speaker 1 \(\?\): Più tardi\./);
  assert.equal((await creaWord(riunione())).subarray(0, 2).toString(), 'PK');
});

const python = pythonAudio(path.join(QUI, '..'));
const senzaPython = !fs.existsSync(python) && 'parte audio non installata';

test('raggruppa: accenti intatti e stessa persona con lo stesso numero', { skip: senzaPython }, () => {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-'));
  const file = path.join(cartella, 'analisi.json');
  // quattro gruppi: 0 e 2 hanno la stessa impronta, 3 somiglia poco a tutti
  fs.writeFileSync(file, JSON.stringify({
    durata: 62,
    tratti: [[0, 20, 0, [1, 0, 0]], [20, 40, 1, [0, 1, 0]], [40, 60, 2, [0.98, 0.199, 0]], [60, 61, 3, [0.1, 0.3, 0.949]]],
    parole: [[1, 2, ' Perché'], [21, 22, ' Però'], [41, 42, ' Così'], [60.2, 60.8, ' Sì']],
  }));
  const chiedi = (voci) => {
    const p = spawnSync(python, [path.join(QUI, 'elabora.py')], { input: JSON.stringify({ azione: 'raggruppa', analisi: file, voci }) });
    return JSON.parse(p.stdout.toString('utf8')).risultato.battute;
  };
  const b = chiedi(0);
  assert.deepEqual(b.map((x) => x.testo), ['Perché', 'Però', 'Così', 'Sì']);
  assert.deepEqual(b.map((x) => x.voce), [1, 2, 1, 2]);
  assert.deepEqual(b.map((x) => !!x.incerta), [false, false, false, true]);
  const analisi = JSON.parse(fs.readFileSync(file)); // formato attuale: ogni tratto ha anche i secondi puliti
  analisi.tratti = analisi.tratti.map((t) => [...t, t[1] - t[0]]);
  fs.writeFileSync(file, JSON.stringify(analisi));
  assert.deepEqual(chiedi(0), b);
  assert.equal(new Set(chiedi(1).map((x) => x.voce)).size, 1);
  assert.equal(new Set(chiedi(3).map((x) => x.voce)).size, 3);
  fs.rmSync(cartella, { recursive: true });
});

test('i tratti di parlato senza testo vengono trovati e segnalati', { skip: senzaPython }, () => {
  const codice = `
import json, sys
sys.path.insert(0, sys.argv[1])
import numpy as np
import elabora as e
audio = np.full(e.HZ * 30, 0.1, 'f4')
audio[e.HZ * 20:] = 0.0001
tratti = [[0, 10, 0, None, 1], [12, 18, 0, None, 1], [22, 28, 0, None, 1]]
parole = [[k / 2, k / 2 + 0.4, ' a'] for k in range(20)]
print(json.dumps([e.buchi(tratti, parole, 30), [p for p in e.recupera(None, audio, tratti, parole) if '[' in p[2]]]))`;
  const [buchi, segnati] = JSON.parse(spawnSync(python, ['-c', codice, QUI]).stdout.toString());
  assert.deepEqual(buchi, [[12, 18], [22, 28]]);
  assert.deepEqual(segnati, [[12, 18, ' [incomprensibile]']]); // il secondo è silenzio
});

test('il cambio di speaker cade nel punto giusto', { skip: !python && 'ambiente Python non installato' }, () => {
  const codice = `import sys, json
sys.path.insert(0, sys.argv[1])
import elabora as e
tratti = [(0, 2, 0), (4.0, 7, 1)]
# dopo la pausa il primo motore fa iniziare "Grazie" a 2.0 invece che a 4.1
accurata = [(0.2, 0.8, ' Siamo'), (0.8, 2.0, ' tutti'), (2.0, 2.6, ' Grazie'), (4.4, 5.0, ' preside')]
precise = [[0.2, 0.8, ' Siamo'], [0.8, 1.8, ' tutti.'], [4.1, 4.4, ' Grazie'], [4.4, 5.0, ' preside.']]
frase = [[0.2, 0.8, ' Siamo'], [0.8, 1.6, ' tutti'], [1.6, 2.2, ' qui.'], [2.3, 2.9, ' Grazie'], [2.9, 3.5, ' preside.']]
testi = lambda b: [[u['voce'], u['testo']] for u in b]
print(json.dumps([testi(e.componi(e.riallinea(accurata, precise), tratti)), testi(e.componi(frase, [(0, 1.7, 0), (1.7, 4, 1)]))]))`;
  const [tempi, taglio] = JSON.parse(spawnSync(python, ['-c', codice, QUI]).stdout.toString());
  assert.deepEqual(tempi, [[1, 'Siamo tutti'], [2, 'Grazie preside']]);
  assert.deepEqual(taglio, [[1, 'Siamo tutti qui.'], [2, 'Grazie preside.']]);
});

test('server: registrazione a pezzi, note, unioni ed esportazione', async () => {
  const dati = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-'));
  const prova = net.createServer().listen(0, '127.0.0.1'); // una porta libera: se è occupata, il server esce subito
  await once(prova, 'listening');
  const PORT = String(prova.address().port);
  prova.close();
  await once(prova, 'close');
  const p = spawn(process.execPath, [path.join(QUI, 'server.js')], { env: { ...process.env, VERBALI_DATI: dati, PORT } });
  const chiuso = once(p, 'close'); // da subito: se il server esce prima, l'attesa finale non resta appesa
  try {
    await once(p.stdout, 'data');
    const url = `http://127.0.0.1:${PORT}/api/`;
    const api = async (method, coda, dati2) => (await fetch(url + coda, { method, headers: { 'x-verbali': '1' }, body: method === 'GET' ? undefined : JSON.stringify(dati2 || {}) })).json();
    assert.equal((await fetch(`${url}riunioni`, { method: 'POST' })).status, 403);

    const { id } = await api('POST', 'riunioni');
    const pezzo = async (da, body) => (await fetch(`${url}riunioni/${id}/audio?da=${da}&est=webm`, { method: 'PUT', headers: { 'x-verbali': '1' }, body })).status;
    assert.deepEqual([await pezzo(0, 'abc'), await pezzo(3, 'def'), await pezzo(3, 'def'), await pezzo(99, 'x')], [200, 200, 200, 409]);
    const cartella = path.join(dati, 'riunioni', id);
    assert.equal(fs.readFileSync(path.join(cartella, 'registrazione.webm'), 'utf8'), 'abcdef');

    const f = path.join(cartella, 'riunione.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), ...riunione(), unioni: {} }));
    let r = await api('PATCH', `riunioni/${id}/nota`, { inizio: 10, testo: 'Nuova' });
    assert.equal(r.battute[1].nota, 'Nuova');
    r = await api('PATCH', `riunioni/${id}/speaker`, { voce: 1, con: 2 });
    r = await api('PATCH', `riunioni/${id}/speaker`, { voce: 2, con: 3 });
    assert.deepEqual(r.battute.map((b) => b.voce), [3, 3, 3]);
    r = await api('PATCH', `riunioni/${id}/speaker`, { voce: 3 });
    assert.deepEqual(r.battute.map((b) => b.voce), [1, 2, 3]);
    assert.match(await (await fetch(`${url}riunioni/${id}/testo`)).text(), /Nota: Nuova/);
    await api('DELETE', `riunioni/${id}`);
    assert.equal(fs.existsSync(cartella), false);
  } finally {
    p.kill();
    await chiuso;
    fs.rmSync(dati, { recursive: true, force: true });
  }
});
