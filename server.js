import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Pseudonimi } from './pseudonimi.js';
import { trovaSospetti } from './sospetti.js';
import { gemini, leggiSkill, modelli, richiesta } from './ai.js';
import { creaWord } from './documento.js';
import { controlla, pythonAudio, trovaMotore } from './controlli.js';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const DATI = process.env.VERBALI_DATI || path.join(QUI, 'dati-locali');
const RIUNIONI = path.join(DATI, 'riunioni');
const PORT = Number(process.env.PORT) || 4330;
const SKILL = path.join(QUI, 'skill', 'verbale-scuola', 'SKILL.md');
const IMPOSTAZIONI = path.join(DATI, 'impostazioni.json');
fs.mkdirSync(RIUNIONI, { recursive: true });

const leggi = (f, altrimenti) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return altrimenti; } };
const scrivi = (f, o) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(o, null, 1)); fs.renameSync(`${f}.tmp`, f); };
const errore = (status, testo) => Object.assign(new Error(testo), { status });

const impostazioni = { scuola: '', modello: 'gemini-flash-latest', ...leggi(IMPOSTAZIONI, {}) };

/* ---------- pseudonimizzatore ---------- */
let pseudonimi = null;
let problemi = [];
/** Ripete i controlli; se lo pseudonimizzatore è stato aggiunto nel frattempo, lo carica. */
async function verifica() {
  problemi = await controlla(QUI, DATI);
  if (!pseudonimi && !problemi.some((p) => p.id === 'pseudonimizzatore')) pseudonimi = new Pseudonimi(trovaMotore(QUI, DATI), path.join(DATI, 'archivi'));
}
const spiega = (id) => { const p = problemi.find((x) => x.id === id); return p && `${p.testo} ${p.rimedio}`; };
await verifica();
const ps = () => { if (!pseudonimi) throw errore(503, spiega('pseudonimizzatore') || 'Pseudonimizzatore non disponibile.'); return pseudonimi; };
let inattivo;
const tieniAperto = () => { // dopo un'ora senza attività serve di nuovo la password
  clearTimeout(inattivo);
  inattivo = setTimeout(() => pseudonimi?.blocca(), 60 * 60_000);
  inattivo.unref();
};

/* ---------- riunioni ---------- */
const CAMPI = ['titolo', 'tipo', 'organo', 'data', 'oraInizio', 'oraFine', 'luogo', 'presidente', 'segretario', 'presenti', 'assenti', 'odg', 'nomi', 'numeroVoci', 'spostaDate', 'verbale', 'voci'];
const VERSO_AI = ['tipo', 'odg', 'nomi', 'spostaDate', 'voci']; // se cambiano, il testo già controllato non vale più
const cartella = (id) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw errore(404, 'Riunione non trovata.');
  return path.join(RIUNIONI, id);
};
const carica = (id) => {
  const r = leggi(path.join(cartella(id), 'riunione.json'), null);
  if (!r) throw errore(404, 'Riunione non trovata.');
  return r;
};
const salva = (r) => scrivi(path.join(cartella(r.id), 'riunione.json'), r);
const fileAudio = (id) => {
  const f = fs.readdirSync(cartella(id)).find((n) => n.startsWith('registrazione.'));
  return f ? path.join(cartella(id), f) : null;
};
const lavori = new Map(); // id -> {fase, avanzamento, errore, processo}
const nonInTrascrizione = (id) => { if (lavori.get(id)?.processo) throw errore(409, 'Attendi la fine della trascrizione.'); };
const perUi = (r) => {
  const l = lavori.get(r.id);
  return {
    ...r,
    audio: !!fileAudio(r.id),
    ascolto: fs.existsSync(path.join(cartella(r.id), 'audio.wav')),
    lavoro: l && { fase: l.fase, avanzamento: l.avanzamento, errore: l.errore },
  };
};

const MESI = 'gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre';
const RE_DATE = new RegExp(`\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}°?\\s+(?:${MESI})(?:\\s+\\d{4})?`, 'g');
const dateIn = (t) => new Set(t.toLowerCase().match(RE_DATE) || []);

function testoTrascrizione(r) {
  const out = [];
  for (const b of r.battute || []) {
    if (!b.testo) continue;
    const v = r.voci?.[b.voce] || {};
    const chi = (v.nome?.trim() || `Voce ${b.voce}`) + (v.ruolo?.trim() ? ` (${v.ruolo.trim()})` : '');
    const u = out.at(-1);
    if (u?.chi === chi) u.testo += ` ${b.testo}`; else out.push({ chi, testo: b.testo });
  }
  return out.map((o) => `${o.chi}: ${o.testo}`).join('\n\n');
}

function trascrivi(r) {
  nonInTrascrizione(r.id);
  if ([...lavori.values()].some((l) => l.processo)) throw errore(409, 'È in corso la trascrizione di un\'altra riunione: attendi che finisca.');
  const audio = fileAudio(r.id);
  if (!audio) throw errore(400, 'Non c\'è una registrazione da trascrivere.');
  const p = spawn(pythonAudio(QUI), [path.join(QUI, 'audio', 'trascrivi.py')], { windowsHide: true });
  const l = { fase: 'avvio', avanzamento: 0, errore: '', processo: p };
  lavori.set(r.id, l);
  let resto = '';
  let finito = false;
  const fallito = (t) => { l.errore = t; l.processo = null; };
  p.stdout.setEncoding('utf8').on('data', (d) => {
    const linee = (resto + d).split('\n');
    resto = linee.pop();
    for (const s of linee) {
      let e;
      try { e = JSON.parse(s); } catch { continue; }
      if (e.errore) fallito(e.errore);
      else if (e.risultato) {
        const ora = carica(r.id); // i dati della riunione possono essere cambiati nel frattempo
        Object.assign(ora, { battute: e.risultato.battute, durata: e.risultato.durata, voci: {} });
        delete ora.pseudo;
        salva(ora);
        finito = true;
      } else Object.assign(l, { fase: e.fase, avanzamento: e.avanzamento });
    }
  });
  p.stderr.resume();
  p.stdin.on('error', () => {});
  p.on('error', () => fallito('Impossibile avviare la trascrizione: chiudi il programma e riaprilo con "Avvia Verbali.bat".'));
  p.on('close', () => {
    if (finito) lavori.delete(r.id);
    else if (!l.errore) fallito('La trascrizione si è interrotta.');
  });
  const nomi = [r.nomi, r.presenti].filter(Boolean).join('\n').split(/\r?\n/)
    .map((s) => s.replace(/[;\t]+/g, ' ').trim()).filter(Boolean).join(', ');
  p.stdin.end(JSON.stringify({
    audio, wav: path.join(cartella(r.id), 'audio.wav'), voci: Number(r.numeroVoci) || 0, nomi, lingua: process.env.VERBALI_LINGUA || 'it',
  }));
}

async function pseudonimizza(r) {
  if (!r.battute?.length) throw errore(400, 'Prima serve una trascrizione.');
  const p = ps();
  await p.aggiungiNomi([r.nomi, r.presenti, r.assenti, r.presidente, r.segretario, ...Object.values(r.voci || {}).map((v) => v.nome)].filter(Boolean).join('\n'));
  const date = r.spostaDate !== false;
  // L'ordine del giorno esce insieme alla trascrizione, quindi segue lo stesso percorso.
  const t = await p.pseudonimizza(testoTrascrizione(r), { date });
  const o = await p.pseudonimizza(r.odg || '', { date });
  r.pseudo = { testo: t.testo, odg: o.testo, conteggi: t.conteggi, date };
  salva(r);
}
const conSospetti = (r) => ({
  ...perUi(r),
  sospetti: trovaSospetti([r.pseudo.odg, r.pseudo.testo].filter(Boolean).join('\n\n'), ps().paroleNomi(), r.ignorati),
});

function ripristina(r, risposta) {
  const testo = risposta.trim().replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, '$1');
  const esito = ps().ripristina(testo, { date: r.pseudo?.date !== false });
  const dette = dateIn(`${testoTrascrizione(r)}\n${r.odg || ''}`);
  r.verbale = esito.testo;
  r.controlli = {
    ripristinati: esito.ripristinati,
    sconosciuti: esito.sconosciuti,
    dateNuove: [...dateIn(esito.testo)].filter((d) => !dette.has(d)),
    daCompletare: (esito.testo.match(/\[DA (?:VERIFICARE|COMPLETARE)[^\]]*\]/g) || []).length,
  };
  salva(r);
}

async function chiaveApi() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (!impostazioni.chiave) throw errore(400, 'Manca la chiave API di Gemini: inseriscila nelle impostazioni oppure usa copia e incolla.');
  try { return (await ps().decifra(impostazioni.chiave)).chiave; } catch (e) {
    if (e.status) throw e;
    throw errore(400, 'La chiave API è stata salvata con un\'altra password: inseriscila di nuovo.');
  }
}

/* ---------- API ---------- */
const API = {
  'GET stato': () => ({
    motore: !!pseudonimi, problemi, aperto: !!pseudonimi?.aperto, persone: pseudonimi?.persone || 0,
    scuola: impostazioni.scuola, modello: impostazioni.modello, chiave: !!(impostazioni.chiave || process.env.GEMINI_API_KEY),
  }),
  'POST controlla': async () => { await verifica(); return {}; },

  // Pseudonimizzatore: queste chiamate sono pensate anche per altri software.
  'POST sblocca': async ({ b }) => ({ aperto: await ps().sblocca(String(b.password || ''), b.crea === true) }),
  'POST blocca': () => { ps().blocca(); return {}; },
  'POST nomi': async ({ b }) => ({ aggiunti: await ps().aggiungiNomi(b.nomi) }),
  'POST pseudonimizza': async ({ b }) => {
    if (b.nomi) await ps().aggiungiNomi(b.nomi);
    return ps().pseudonimizza(String(b.testo || ''), { date: b.date !== false });
  },
  'POST ripristina': ({ b }) => ps().ripristina(String(b.testo || ''), { date: b.date !== false }),
  'GET backup': () => ps().backup(),
  'POST backup': async ({ b }) => ({ unite: await ps().importa(b) }),

  'POST impostazioni': async ({ b }) => {
    if (typeof b.scuola === 'string') impostazioni.scuola = b.scuola.trim();
    if (typeof b.modello === 'string' && b.modello.trim()) impostazioni.modello = b.modello.trim();
    if (typeof b.chiave === 'string') {
      if (b.chiave.trim()) impostazioni.chiave = await ps().cifra({ chiave: b.chiave.trim() });
      else delete impostazioni.chiave;
    }
    scrivi(IMPOSTAZIONI, impostazioni);
    return {};
  },
  'GET modelli': async () => ({ modelli: await modelli(await chiaveApi()) }),

  'GET riunioni': () => fs.readdirSync(RIUNIONI).map((id) => leggi(path.join(RIUNIONI, id, 'riunione.json'), null)).filter(Boolean)
    .sort((a, b) => b.creata.localeCompare(a.creata))
    .map((r) => ({ id: r.id, titolo: r.titolo, data: r.data, pronta: !!r.verbale })),
  'POST riunioni': () => {
    const ora = new Date();
    const r = {
      id: randomUUID(), creata: ora.toISOString(), titolo: 'Verbale del Consiglio di classe', tipo: 'Consiglio di classe',
      organo: 'il Consiglio di classe', data: ora.toLocaleDateString('sv-SE'), spostaDate: true, ignorati: [],
    };
    fs.mkdirSync(cartella(r.id));
    salva(r);
    return perUi(r);
  },
  'GET riunioni/:id': ({ r }) => perUi(r),
  'PATCH riunioni/:id': ({ r, b }) => {
    for (const c of CAMPI) if (c in b) r[c] = b[c];
    if (VERSO_AI.some((c) => c in b)) delete r.pseudo;
    salva(r);
    return perUi(r);
  },
  'DELETE riunioni/:id': ({ r }) => {
    nonInTrascrizione(r.id);
    lavori.delete(r.id);
    fs.rmSync(cartella(r.id), { recursive: true });
    return {};
  },
  'DELETE riunioni/:id/audio': ({ r }) => {
    nonInTrascrizione(r.id);
    for (const f of fs.readdirSync(cartella(r.id))) {
      if (f.startsWith('registrazione.') || f === 'audio.wav') fs.rmSync(path.join(cartella(r.id), f));
    }
    return perUi(r);
  },
  'POST riunioni/:id/trascrivi': async ({ r }) => {
    await verifica();
    if (spiega('audio')) throw errore(503, spiega('audio'));
    trascrivi(r);
    return perUi(r);
  },
  'PATCH riunioni/:id/battuta': ({ r, b }) => {
    const x = r.battute?.[b.indice];
    if (!x) throw errore(404, 'Battuta non trovata.');
    if (typeof b.testo === 'string') x.testo = b.testo.trim();
    if (Number.isInteger(b.voce) && b.voce > 0) x.voce = b.voce;
    delete r.pseudo;
    salva(r);
    return perUi(r);
  },

  'POST riunioni/:id/pseudonimizza': async ({ r }) => { await pseudonimizza(r); return conSospetti(r); },
  'POST riunioni/:id/sospetto': async ({ r, b }) => {
    const parola = String(b.parola || '').trim();
    if (!parola) throw errore(400, 'Parola mancante.');
    if (b.azione === 'persona') r.nomi = [r.nomi?.trim(), parola].filter(Boolean).join('\n');
    else if (b.azione === 'ignora') {
      r.ignorati = [...new Set([...(r.ignorati || []), parola])];
      salva(r);
      if (r.pseudo) return conSospetti(r);
    } else if (b.azione === 'correggi' && b.con) {
      const re = new RegExp(`(?<![\\p{L}])${parola.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu');
      for (const x of r.battute || []) x.testo = x.testo.replace(re, () => b.con);
      if (r.odg) r.odg = r.odg.replace(re, () => b.con);
    } else throw errore(400, 'Azione non valida.');
    await pseudonimizza(r);
    return conSospetti(r);
  },
  'PUT riunioni/:id/pseudo': async ({ r, b }) => { // modifiche a mano, per esempio per togliere un passaggio delicato
    if (!r.pseudo) throw errore(409, 'Pseudonimizza di nuovo il testo.');
    // date: false perché quelle presenti sono già state spostate una volta
    r.pseudo.testo = (await ps().pseudonimizza(String(b.testo || ''), { date: false })).testo;
    salva(r);
    return conSospetti(r);
  },

  'GET riunioni/:id/prompt': ({ r }) => {
    if (!r.pseudo) throw errore(409, 'Prima pseudonimizza e controlla il testo.');
    return { testo: `${leggiSkill(SKILL)}\n\n---\n\n${richiesta({ tipo: r.tipo, ...r.pseudo })}` };
  },
  'POST riunioni/:id/gemini': async ({ r, b }) => {
    if (!r.pseudo || b.controllato !== true) throw errore(409, 'Prima controlla il testo pseudonimizzato.');
    const e = await gemini({ chiave: await chiaveApi(), modello: impostazioni.modello, istruzioni: leggiSkill(SKILL), messaggio: richiesta({ tipo: r.tipo, ...r.pseudo }) });
    const ora = carica(r.id);
    ripristina(ora, e.testo);
    return { ...perUi(ora), troncato: e.troncato };
  },
  'POST riunioni/:id/risposta': ({ r, b }) => {
    if (!String(b.testo || '').trim()) throw errore(400, 'Incolla la risposta dell\'AI.');
    ripristina(r, b.testo);
    return perUi(r);
  },
};

/* ---------- HTTP ---------- */
const TIPI = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };
const rispondi = (res, o, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(o));
};
async function corpoJson(req) {
  const pezzi = [];
  let n = 0;
  for await (const p of req) {
    n += p.length;
    if (n > 30e6) throw errore(413, 'Contenuto troppo grande.');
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
  fs.createReadStream(f, { start: da, end: a }).on('error', () => res.destroy()).pipe(res);
}
const salvaFlusso = (req, f, flags) => new Promise((ok, no) => {
  const w = fs.createWriteStream(f, { flags });
  req.on('error', no);
  w.on('error', no).on('finish', ok);
  req.pipe(w);
});

async function gestisci(req, res) {
  // Solo questo computer, e mai da altri siti aperti nel browser.
  const host = req.headers.host || '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)
    || (req.headers.origin && req.headers.origin !== `http://${host}`)
    || req.headers['sec-fetch-site'] === 'cross-site') throw errore(403, 'Accesso non consentito.');
  const url = new URL(req.url, `http://${host}`);

  if (!url.pathname.startsWith('/api/')) {
    const nome = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
    const f = nome === 'font.woff2'
      ? path.join(QUI, 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2')
      : path.join(QUI, 'public', nome);
    if (req.method !== 'GET' || !fs.existsSync(f)) throw errore(404, 'Pagina non trovata.');
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'");
    return inviaFile(req, res, f, TIPI[path.extname(f)] || 'application/octet-stream');
  }

  // Un'intestazione personalizzata non può essere inviata da un altro sito senza permesso.
  if (req.method !== 'GET' && !req.headers['x-verbali']) throw errore(403, 'Manca l\'intestazione X-Verbali.');
  const parti = url.pathname.slice(5).split('/');
  const r = parti[0] === 'riunioni' && parti[1] ? carica(parti[1]) : null;

  if (r && parti[2] === 'audio' && req.method === 'PUT') {
    nonInTrascrizione(r.id);
    const prima = url.searchParams.get('parte') === '0';
    const est = /^[a-z0-9]{2,4}$/.test(url.searchParams.get('est') || '') ? url.searchParams.get('est') : 'webm';
    if (prima) { const v = fileAudio(r.id); if (v) fs.rmSync(v); lavori.delete(r.id); }
    // a pezzi: se il computer si blocca, resta quanto già registrato
    await salvaFlusso(req, path.join(cartella(r.id), `registrazione.${est}`), prima ? 'w' : 'a');
    return rispondi(res, {});
  }
  if (r && parti[2] === 'audio' && req.method === 'GET') {
    const wav = path.join(cartella(r.id), 'audio.wav');
    if (!fs.existsSync(wav)) throw errore(404, 'Audio non disponibile.');
    return inviaFile(req, res, wav, 'audio/wav');
  }
  if (r && parti[2] === 'word' && req.method === 'GET') {
    const dati = await creaWord({ ...r, scuola: impostazioni.scuola });
    const nome = `${r.titolo} ${r.data || ''}`.trim().replace(/[\\/:*?"<>|\r\n]/g, '-');
    res.writeHead(200, {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nome)}.docx`, 'cache-control': 'no-store',
    });
    return res.end(dati);
  }

  const chiave = `${req.method} ${r ? ['riunioni', ':id', ...parti.slice(2)].join('/') : parti.join('/')}`;
  if (!Object.hasOwn(API, chiave)) throw errore(404, 'Operazione non trovata.');
  const b = req.method === 'GET' ? {} : await corpoJson(req);
  const esito = await API[chiave]({ r, b });
  if (chiave !== 'GET stato') tieniAperto();
  rispondi(res, esito);
}

const server = http.createServer((req, res) => gestisci(req, res).catch((e) => {
  if (res.headersSent) return res.destroy();
  return rispondi(res, { errore: e.message }, e.status || 400);
}));
const apri = () => {
  if (process.argv.includes('--apri')) spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
};
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log('Verbali Riunioni è già aperto.');
  apri();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Verbali Riunioni: http://localhost:${PORT}\nChiudi questa finestra per terminare.`);
  apri();
});
process.on('exit', () => { for (const l of lavori.values()) l.processo?.kill(); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit());
