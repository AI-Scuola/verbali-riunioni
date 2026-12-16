// Dati inventati. Il flusso completo è provato con un finto Gemini locale.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leggiNomi, Pseudonimi } from '../pseudonimi.js';
import { trovaSospetti } from '../sospetti.js';

const QUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let conf = {};
try { conf = JSON.parse(fs.readFileSync(path.join(QUI, 'dati-locali/impostazioni.json'), 'utf8')); } catch { /* non configurato */ }
const MOTORE = [process.env.PSEUDONIMIZZATORE, conf.pseudonimizzatore, path.join(QUI, 'Anonimizzatore_Studenti.html')].find((f) => f && fs.existsSync(f));
const skip = MOTORE ? false : 'pseudonimizzatore non configurato';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'verbali-'));
const PW = 'password-di-prova';

test('legge i nomi nei vari formati', () => {
  assert.deepEqual(leggiNomi('Rossi;Mario\nBianchi\tGiulia Maria\nprof.ssa Anna Verdi (matematica)\nDott. Neri\nRossi, Mario\nRossi Mario, Bianchi Anna\n'), [
    { last: 'Rossi', first: 'Mario' }, { last: 'Bianchi', first: 'Giulia Maria' }, { full: 'Anna Verdi' }, { full: 'Neri' },
    { last: 'Rossi', first: 'Mario' }, { full: 'Rossi Mario' }, { full: 'Bianchi Anna' }]);
  assert.deepEqual(leggiNomi('Profeta Sigismondo'), [{ full: 'Profeta Sigismondo' }]);
});

test('segnala i nomi sfuggiti e non le parole comuni', () => {
  const t = 'Voce 1 (docente): Giulia non studia. Ieri Ferretti ha parlato con STU-ABC234. Marinelli è assente. La classe va bene. Esposto non viene.\n\nVoce 2: Va bene, a Settembre vediamo con Youssef Haddad.';
  const s = trovaSospetti(t, ['Esposito'], []);
  const p = s.filter((x) => x.probabile).map((x) => x.parola);
  for (const n of ['Giulia', 'Ferretti', 'Youssef Haddad', 'Esposto']) assert.ok(p.includes(n), n);
  assert.equal(s.find((x) => x.parola === 'Esposto').simile, 'Esposito');
  assert.ok(s.some((x) => x.parola === 'Marinelli'), 'cognome ignoto a inizio frase');
  for (const n of ['La', 'Voce', 'Settembre', 'Va', 'STU']) assert.ok(!s.some((x) => x.parola.split(' ').includes(n)), n);
  assert.ok(!trovaSospetti(t, [], ['Ferretti']).some((x) => x.parola === 'Ferretti'));
});

test('pseudonimizza e ripristina senza perdite', { skip }, async () => {
  const p = new Pseudonimi(MOTORE, tmp());
  assert.equal(await p.sblocca(PW), false);
  assert.equal(await p.sblocca(PW, true), true);
  await p.aggiungiNomi('Rossi;Mario\nRossi;Luca\nDe Luca;Anna');
  const t = 'Rossi Mario e Anna De Luca, il 12 marzo 2026 e il 03/12/2025. Anche Rossi è citato. Tel 333 1234567.';
  const a = await p.pseudonimizza(t);
  for (const x of ['Rossi', 'Mario', 'Luca', 'Anna', '12 marzo', '03/12/2025', '1234567']) assert.ok(!a.testo.includes(x), x);
  const b = p.ripristina(a.testo);
  assert.equal(b.testo, t.replace('Anna De Luca', 'De Luca Anna'));
  assert.deepEqual(b.sconosciuti, []);
  assert.deepEqual(p.ripristina('STU-ZZZZZZ e STU-AB2 e STUDENTE').sconosciuti, ['STU-ZZZZZZ', 'STU-AB2']);
  p.blocca();
  await assert.rejects(p.pseudonimizza('x'), /bloccato/);
});

test('il backup passa da un archivio all\'altro e dà gli stessi codici', { skip }, async () => {
  const a = new Pseudonimi(MOTORE, tmp());
  await a.sblocca(PW, true);
  await a.aggiungiNomi('Esposito;Francesco');
  const codice = (await a.pseudonimizza('Francesco Esposito')).testo;
  const b = new Pseudonimi(MOTORE, tmp());
  assert.equal(await b.importa(JSON.parse(JSON.stringify(await a.backup()))), null);
  assert.equal(await b.sblocca(PW), true);
  assert.equal(b.ripristina(codice).testo, 'Esposito Francesco');
  await assert.rejects(b.importa({ app: 'altro' }), /non è un backup/);
});

test('flusso completo: all\'AI non arrivano nomi, nel Word sì', { skip }, async (t) => {
  let ricevuto;
  const finto = http.createServer((req, res) => {
    let s = '';
    req.on('data', (d) => { s += d; }).on('end', () => {
      ricevuto = { chiave: req.headers['x-goog-api-key'], corpo: JSON.parse(s) };
      const testo = ricevuto.corpo.contents[0].parts[0].text;
      const [c1] = testo.match(/STU-\w{6}/);
      const data = testo.match(/\d+ \w+ 2026/)[0];
      res.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: `## 1. Andamento\n\nIl docente ${c1} interviene il ${data}.\n\n**Decisione:** recupero entro il 31/01/2031.\n\n| Attività | Responsabile |\n|---|---|\n| Recupero | ${c1} |` }] } }] }));
    });
  }).listen(0);
  const dati = tmp();
  const PORT = 4900 + Math.floor(Math.random() * 500);
  const srv = spawn(process.execPath, ['server.js'], { cwd: QUI, env: { ...process.env, PORT, VERBALI_DATI: dati, PSEUDONIMIZZATORE: MOTORE, GEMINI_URL: `http://127.0.0.1:${finto.address().port}`, GEMINI_API_KEY: '' } });
  t.after(() => { srv.kill(); finto.close(); });
  await new Promise((ok) => { srv.stdout.once('data', ok); });
  const url = `http://localhost:${PORT}`;
  const api = async (m, p, b, h = { 'x-verbali': '1' }) => { const r = await fetch(`${url}/api/${p}`, { method: m, headers: h, body: b && JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };

  assert.equal((await api('POST', 'riunioni', {}, {})).s, 403, 'senza intestazione');
  assert.equal((await api('GET', 'stato', undefined, { origin: 'https://esempio.it' })).s, 403, 'da un altro sito');
  assert.equal((await api('GET', 'riunioni/..%2f..')).s, 404);
  const { id } = (await api('POST', 'riunioni', {})).j;
  const f = path.join(dati, 'riunioni', id, 'riunione.json');
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  r.battute = [{ voce: 1, inizio: 0, fine: 3, testo: 'Mario Rossi è migliorato dal 12 marzo 2026.' }, { voce: 2, inizio: 3, fine: 5, testo: 'Concordo, anche Ferretti.' }];
  fs.writeFileSync(f, JSON.stringify(r));
  await api('PATCH', `riunioni/${id}`, { voci: { 1: { nome: 'Verdi Paola', ruolo: 'docente' } }, nomi: 'Rossi;Mario', odg: 'Situazione di Mario Rossi', oraInizio: '15:00' });
  assert.equal((await api('POST', `riunioni/${id}/pseudonimizza`, {})).s, 423, 'archivio bloccato');
  await api('POST', 'sblocca', { password: PW, crea: true });
  assert.equal((await api('POST', `riunioni/${id}/gemini`, { controllato: true })).s, 409, 'non ancora controllato');
  const p = (await api('POST', `riunioni/${id}/pseudonimizza`, {})).j;
  assert.ok(p.sospetti.some((x) => x.parola === 'Ferretti'));
  await api('POST', `riunioni/${id}/sospetto`, { parola: 'Ferretti', azione: 'persona' });
  await api('POST', 'impostazioni', { chiave: 'chiave-finta' });
  assert.ok(!fs.readFileSync(path.join(dati, 'impostazioni.json'), 'utf8').includes('chiave-finta'), 'chiave cifrata');
  assert.equal((await api('POST', `riunioni/${id}/gemini`, {})).s, 409, 'serve la conferma');
  const v = await api('POST', `riunioni/${id}/gemini`, { controllato: true });
  assert.equal(v.s, 200, JSON.stringify(v.j));
  assert.equal(ricevuto.chiave, 'chiave-finta');
  const inviato = JSON.stringify(ricevuto.corpo);
  for (const x of ['Rossi', 'Mario', 'Verdi', 'Paola', 'Ferretti', '12 marzo']) assert.ok(!inviato.includes(x), `inviato: ${x}`);
  assert.match(v.j.verbale, /Rossi Mario interviene il 12 marzo 2026/);
  assert.deepEqual(v.j.controlli.dateNuove.length, 1, 'la data inventata dall\'AI viene segnalata');
  const w = await fetch(`${url}/api/riunioni/${id}/word`);
  assert.equal(w.status, 200);
  fs.writeFileSync(path.join(dati, 'verbale.docx'), Buffer.from(await w.arrayBuffer()));
  assert.equal((await api('DELETE', `riunioni/${id}`, {})).s, 200);
  assert.ok(!fs.existsSync(path.dirname(f)));
});
