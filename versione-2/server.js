// Versione 2: registra, trascrive, riconosce gli speaker, esporta. Librerie e modelli sono quelli della versione 1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { controlla, pythonAudio } from '../controlli.js';
import { componi, creaTesto, creaWord, fraseA } from './esporta.js';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.join(QUI, '..');
const RIUNIONI = path.join(process.env.VERBALI_DATI || path.join(QUI, 'dati-locali'), 'riunioni');
const PORT = Number(process.env.PORT) || 4331;
fs.mkdirSync(RIUNIONI, { recursive: true });

const leggi = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const errore = (status, testo) => Object.assign(new Error(testo), { status });

/* ---------- riunioni ---------- */
const cartella = (id) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw errore(404, 'Registrazione non trovata.');
  return path.join(RIUNIONI, id);
};
const nella = (r, nome) => path.join(cartella(r.id), nome);
const carica = (id) => leggi(path.join(cartella(id), 'riunione.json')) || (() => { throw errore(404, 'Registrazione non trovata.'); })();
const salva = (r) => {
  const f = nella(r, 'riunione.json');
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(r, null, 1));
  fs.renameSync(`${f}.tmp`, f);
};
const fileAudio = (r) => {
  const f = fs.readdirSync(cartella(r.id)).find((n) => n.startsWith('registrazione.'));
  return f && nella(r, f);
};

/* ---------- trascrizione: una alla volta, le altre aspettano ---------- */
const lavori = new Map(); // id -> {fase, avanzamento, errore}
const coda = [];
let processo = null;
const occupata = (r) => { const l = lavori.get(r.id); return l && !l.errore; };
const libera = (r) => { if (occupata(r)) throw errore(409, 'Attendi la fine della trascrizione.'); };

/** Esegue elabora.py; restituisce il risultato e segnala l'avanzamento. */
const elabora = (richiesta, avanti = () => {}) => new Promise((ok, no) => {
  const p = spawn(pythonAudio(BASE), [path.join(QUI, 'elabora.py')], { windowsHide: true });
  if (richiesta.azione === 'trascrivi') processo = p;
  let resto = '';
  let risultato;
  let guasto = 'La trascrizione si è interrotta.';
  p.stdout.setEncoding('utf8').on('data', (d) => {
    const linee = (resto + d).split('\n');
    resto = linee.pop();
    for (const s of linee) {
      let e;
      try { e = JSON.parse(s); } catch { continue; }
      if (e.errore) guasto = e.errore; else if (e.risultato) risultato = e.risultato; else avanti(e);
    }
  });
  p.stderr.resume();
  p.stdin.on('error', () => {});
  p.on('error', () => { guasto = 'Impossibile avviare la trascrizione: chiudi il programma e riaprilo.'; no(new Error(guasto)); });
  p.on('close', () => { if (risultato) ok(risultato); else no(new Error(guasto)); });
  p.stdin.end(JSON.stringify(richiesta));
});

function applica(id, esito, voci, altro = {}) {
  const r = carica(id); // titolo e note possono essere cambiati nel frattempo
  Object.assign(r, esito, { voci, unioni: {}, ...altro });
  salva(r);
  return r;
}
async function prossima() {
  if (processo || !coda.length) return;
  const id = coda.shift();
  const l = lavori.get(id);
  try {
    const r = carica(id);
    l.fase = 'lettura';
    const esito = await elabora({
      azione: 'trascrivi', audio: fileAudio(r), wav: nella(r, 'audio.wav'), analisi: nella(r, 'analisi.json'), lingua: process.env.VERBALI_LINGUA || 'it', motore: l.motore,
    }, (e) => Object.assign(l, { fase: e.fase, avanzamento: e.avanzamento }));
    applica(id, esito, 0, { motore: l.motore });
    lavori.delete(id);
  } catch (e) { l.errore = e.message; }
  processo = null;
  prossima();
}

/* ---------- API ---------- */
const problemiAudio = async () => (await controlla(BASE)).filter((p) => p.id === 'audio');
const VELOCE = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt', 'completo'].map((f) => path.join(BASE, 'modelli/parakeet', f));
const veloce = () => VELOCE.every((f) => fs.existsSync(f));
const stato = (r) => (occupata(r) ? 'lavoro' : r.battute ? 'pronta' : 'audio');
const perUi = (r) => ({
  ...r,
  battute: r.battute && componi(r),
  stato: stato(r),
  audio: !!fileAudio(r),
  ascolto: fs.existsSync(nella(r, 'audio.wav')),
  raggruppabile: fs.existsSync(nella(r, 'analisi.json')),
  lavoro: lavori.get(r.id),
});

const API = {
  'GET stato': async () => ({ problemi: await problemiAudio(), veloce: veloce() }),
  'GET riunioni': () => fs.readdirSync(RIUNIONI).map((id) => leggi(path.join(RIUNIONI, id, 'riunione.json'))).filter(Boolean)
    .sort((a, b) => b.creata.localeCompare(a.creata))
    .map((r) => ({ id: r.id, titolo: r.titolo, creata: r.creata, durata: r.durata, stato: stato(r) })),
  'POST riunioni': () => {
    const ora = new Date();
    const r = {
      id: randomUUID(), creata: ora.toISOString(), note: [], noteGenerali: '', unioni: {},
      titolo: `Riunione del ${ora.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}, ${ora.toTimeString().slice(0, 5)}`,
    };
    fs.mkdirSync(cartella(r.id));
    salva(r);
    return perUi(r);
  },
  'GET riunioni/:id': ({ r }) => perUi(r),
  'PATCH riunioni/:id': ({ r, b }) => {
    if (typeof b.titolo === 'string' && b.titolo.trim()) r.titolo = b.titolo.trim();
    if (typeof b.noteGenerali === 'string') r.noteGenerali = b.noteGenerali;
    salva(r);
    return perUi(r);
  },
  'DELETE riunioni/:id': ({ r }) => {
    libera(r);
    lavori.delete(r.id);
    fs.rmSync(cartella(r.id), { recursive: true });
    return {};
  },
  'DELETE riunioni/:id/audio': ({ r }) => { // analisi.json contiene le impronte delle voci: va eliminata insieme
    libera(r);
    for (const f of [fileAudio(r), nella(r, 'audio.wav'), nella(r, 'analisi.json')]) if (f) fs.rmSync(f, { force: true });
    return perUi(r);
  },
  'POST riunioni/:id/trascrivi': async ({ r, b }) => {
    libera(r);
    if (!fileAudio(r)) throw errore(400, 'Non c\'è una registrazione da trascrivere.');
    const motore = b.motore === 'accurata' ? 'accurata' : 'veloce';
    if (motore === 'veloce' && !veloce()) throw errore(503, 'Manca il modello veloce: collega il computer a Internet e riapri "Avvia Verbali 2.bat", oppure scegli la modalità accurata.');
    const [p] = await problemiAudio();
    if (p) throw errore(503, `${p.testo} ${p.rimedio}`);
    if (!occupata(r)) { // può essere partita durante il controllo
      lavori.set(r.id, { fase: 'attesa', avanzamento: 0, errore: '', motore });
      coda.push(r.id);
      prossima();
    }
    return perUi(r);
  },
  'POST riunioni/:id/voci': async ({ r, b }) => {
    libera(r);
    const quante = Number(b.quante) || 0;
    if (!Number.isInteger(quante) || quante < 0 || quante > 60) throw errore(400, 'Il numero di persone deve essere tra 1 e 60.');
    if (!fs.existsSync(nella(r, 'analisi.json'))) throw errore(409, 'L\'audio è stato eliminato: gli speaker non si possono più ricalcolare.');
    return perUi(applica(r.id, await elabora({ azione: 'raggruppa', analisi: nella(r, 'analisi.json'), voci: quante }), quante));
  },
  // unisce due speaker, oppure (senza "con") annulla l'unione
  'PATCH riunioni/:id/speaker': ({ r, b }) => {
    const ci = new Set((r.battute || []).map((x) => x.voce));
    if (!ci.has(b.voce) || (b.con && (!ci.has(b.con) || b.con === b.voce))) throw errore(400, 'Speaker non valido.');
    if (b.con) {
      const con = r.unioni[b.con] || b.con;
      for (const [v, u] of Object.entries(r.unioni)) if (u === b.voce) r.unioni[v] = con;
      r.unioni[b.voce] = con;
    } else for (const [v, u] of Object.entries(r.unioni)) if (u === b.voce) delete r.unioni[v];
    salva(r);
    return perUi(r);
  },
  'PATCH riunioni/:id/nota': ({ r, b }) => {
    const i = (r.battute || []).findIndex((x) => x.inizio === b.inizio);
    if (i < 0) throw errore(404, 'Frase non trovata.');
    r.note = r.note.filter((n) => fraseA(r.battute, n.t) !== i);
    if (String(b.testo || '').trim()) r.note.push({ t: b.inizio, testo: b.testo.trim() });
    salva(r);
    return perUi(r);
  },
};

/* ---------- HTTP ---------- */
const TIPI = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' };
const PAGINE = {
  '/': path.join(QUI, 'public/index.html'),
  '/app.js': path.join(QUI, 'public/app.js'),
  '/stile.css': path.join(QUI, 'public/stile.css'),
  ...Object.fromEntries(['stile.css', 'font/titillium-400.woff2', 'font/titillium-600.woff2', 'font/titillium-700.woff2', 'logo/logo.png', 'logo/simbolo.png']
    .map((f) => [`/immagine-coordinata/${f}`, path.join(QUI, 'public/immagine-coordinata', f)])),
};
const rispondi = (res, o, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(o));
};
async function corpoJson(req) {
  const pezzi = [];
  let n = 0;
  for await (const p of req) {
    n += p.length;
    if (n > 5e6) throw errore(413, 'Contenuto troppo grande.');
    pezzi.push(p);
  }
  try { return pezzi.length ? JSON.parse(Buffer.concat(pezzi)) : {}; } catch { throw errore(400, 'Richiesta non valida.'); }
}
function inviaFile(req, res, f, tipo) { // con Range, per spostarsi nell'audio
  const { size } = fs.statSync(f);
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const da = m ? Number(m[1]) : 0;
  const a = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m && da > a) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
  res.writeHead(m ? 206 : 200, {
    'content-type': tipo, 'content-length': a - da + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-store',
    ...(m && { 'content-range': `bytes ${da}-${a}/${size}` }),
  });
  return fs.createReadStream(f, { start: da, end: a }).on('error', () => res.destroy()).pipe(res);
}
/** Scrive un pezzo di registrazione alla sua posizione: ripetere un invio non duplica l'audio. */
function scriviPezzo(req, r, da, est) {
  const f = fileAudio(r) || nella(r, `registrazione.${/^[a-z0-9]{2,4}$/.test(est || '') ? est : 'webm'}`);
  const size = fs.existsSync(f) ? fs.statSync(f).size : 0;
  if (!Number.isInteger(da) || da < 0 || da > size) throw errore(409, 'Pezzo di registrazione fuori posto.');
  return new Promise((ok, no) => {
    const w = fs.createWriteStream(f, size ? { flags: 'r+', start: da } : { flags: 'w' });
    req.on('error', no);
    w.on('error', no).on('finish', ok);
    req.pipe(w);
  });
}

async function gestisci(req, res) {
  // Solo questo computer, e mai da altri siti aperti nel browser.
  const host = req.headers.host || '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)
    || (req.headers.origin && req.headers.origin !== `http://${host}`)
    || req.headers['sec-fetch-site'] === 'cross-site') throw errore(403, 'Accesso non consentito.');
  const url = new URL(req.url, `http://${host}`);

  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' || !Object.hasOwn(PAGINE, url.pathname)) throw errore(404, 'Pagina non trovata.');
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'");
    const f = PAGINE[url.pathname];
    return inviaFile(req, res, f, TIPI[path.extname(f)]);
  }
  // Un'intestazione personalizzata non può essere inviata da un altro sito senza permesso.
  if (req.method !== 'GET' && !req.headers['x-verbali']) throw errore(403, 'Manca l\'intestazione X-Verbali.');
  const parti = url.pathname.slice(5).split('/');
  const r = parti[0] === 'riunioni' && parti[1] ? carica(parti[1]) : null;
  const chiave = `${req.method} ${r ? ['riunioni', ':id', ...parti.slice(2)].join('/') : parti.join('/')}`;

  if (chiave === 'PUT riunioni/:id/audio') {
    libera(r);
    await scriviPezzo(req, r, Number(url.searchParams.get('da')), url.searchParams.get('est'));
    return rispondi(res, {});
  }
  if (chiave === 'GET riunioni/:id/audio') {
    if (!fs.existsSync(nella(r, 'audio.wav'))) throw errore(404, 'Audio non disponibile.');
    return inviaFile(req, res, nella(r, 'audio.wav'), 'audio/wav');
  }
  if (chiave === 'GET riunioni/:id/word' || chiave === 'GET riunioni/:id/testo') {
    if (!r.battute) throw errore(409, 'La trascrizione non è ancora pronta.');
    const word = parti[2] === 'word';
    const dati = word ? await creaWord(r) : creaTesto(r);
    const nome = encodeURIComponent(`${r.titolo.replace(/[\\/:*?"<>|\r\n]/g, '-')}.${word ? 'docx' : 'txt'}`);
    res.writeHead(200, {
      'content-type': word ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename*=UTF-8''${nome}`, 'cache-control': 'no-store',
    });
    return res.end(dati);
  }
  if (!Object.hasOwn(API, chiave)) throw errore(404, 'Operazione non trovata.');
  const b = req.method === 'GET' ? {} : await corpoJson(req);
  // si ricarica dopo aver ricevuto il corpo: nel frattempo può essere stata salvata un'altra modifica
  return rispondi(res, await API[chiave]({ r: r && carica(r.id), b }));
}

const server = http.createServer((req, res) => gestisci(req, res).catch((e) => {
  if (res.headersSent) return res.destroy();
  return rispondi(res, { errore: e.message }, e.status || 500);
}));
const apri = () => {
  if (process.argv.includes('--apri')) spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
};
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log('Verbali Riunioni 2 è già aperto.');
  apri();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Verbali Riunioni 2: http://localhost:${PORT}\nChiudi questa finestra per terminare.`);
  apri();
});
process.on('exit', () => processo?.kill());
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit());
