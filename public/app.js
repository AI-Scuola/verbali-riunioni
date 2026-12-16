const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const vista = $('#vista');
const lettore = $('#lettore');
let stato = {};
let r = null; // riunione aperta
let passo = 'riunione';

const PASSI = [['riunione', 'Riunione'], ['trascrizione', 'Trascrizione'], ['nomi', 'Nomi protetti'], ['ai', 'AI'], ['verbale', 'Verbale']];
const TIPI = {
  'Consiglio di classe': ['Verbale del Consiglio di classe', 'il Consiglio di classe'],
  Scrutinio: ['Verbale dello scrutinio', 'il Consiglio di classe'],
  'Collegio docenti': ['Verbale del Collegio dei docenti', 'il Collegio dei docenti'],
  GLO: ['Verbale del GLO', 'il Gruppo di lavoro operativo per l\'inclusione'],
  'Consiglio d\'istituto': ['Verbale del Consiglio d\'istituto', 'il Consiglio d\'istituto'],
  Dipartimento: ['Verbale della riunione di dipartimento', 'il dipartimento'],
  Altro: ['Verbale della riunione', 'il gruppo di lavoro'],
};

let timerAvviso;
function avvisa(testo, ok = false) {
  const a = $('#avviso');
  a.textContent = testo;
  a.className = ok ? 'ok' : '';
  a.hidden = false;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => { a.hidden = true; }, ok ? 3000 : 8000);
}
async function api(metodo, percorso, dati) {
  let risposta;
  try {
    risposta = await fetch(`/api/${percorso}`, {
      method: metodo, headers: { 'x-verbali': '1', 'content-type': 'application/json' },
      body: metodo === 'GET' ? undefined : JSON.stringify(dati || {}),
    });
  } catch { throw new Error('Il programma non risponde: riapri "Avvia Verbali.bat".'); }
  const j = await risposta.json();
  if (!risposta.ok) throw Object.assign(new Error(j.errore), { status: risposta.status });
  return j;
}
const diR = (metodo, coda, dati) => api(metodo, `riunioni/${r.id}${coda}`, dati);
/** Esegue un'azione con il pulsante disattivato e mostra l'eventuale errore. */
async function fai(bottone, azione, attesa) {
  const prima = bottone?.textContent;
  if (bottone) { bottone.disabled = true; if (attesa) bottone.textContent = attesa; }
  try { await azione(); } catch (e) {
    avvisa(e.message);
    if (e.status === 423) { await aggiornaStato(); mostra(); }
  } finally { if (bottone?.isConnected) { bottone.disabled = false; if (attesa) bottone.textContent = prima; } }
}
async function aggiornaStato() {
  stato = await api('GET', 'stato');
  $('#stato').textContent = stato.aperto ? `Archivio aperto, ${stato.persone} persone` : 'Archivio bloccato';
}
const minuti = (s) => {
  const t = Math.floor(s);
  return [t / 3600, (t % 3600) / 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
};
const dataIt = (iso) => (iso ? new Date(`${iso}T12:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
function scaricaJson(o, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- file mancanti ---------- */
const avvisiFile = (id) => (stato.problemi || []).filter((p) => !id || p.id === id).map((p) => `<div class="nota male"><b>${esc(p.testo)}</b><p>${esc(p.rimedio)}</p>
  ${p.manca.length ? `<details><summary>File mancanti (${p.manca.length})</summary><ul>${p.manca.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : ''}
  <button class="piccolo" data-ricontrolla>Controlla di nuovo</button></div>`).join('');
vista.addEventListener('click', (e) => {
  if (e.target.matches('[data-ricontrolla]')) {
    fai(e.target, async () => {
      await api('POST', 'controlla');
      await aggiornaStato();
      if (!stato.problemi.length) avvisa('Tutti i file necessari sono presenti.', true);
      if (r) mostra(); else await casa();
    }, 'Controllo...');
  }
});

/* ---------- elenco ---------- */
async function casa() {
  if (registrazione) return avvisa('Termina prima la registrazione.');
  r = null;
  const elenco = await api('GET', 'riunioni');
  vista.innerHTML = `
    ${avvisiFile()}
    <section><h1>Dalla registrazione al verbale</h1>
      <p class="aiuto">Audio, trascrizione e nomi restano su questo computer. All'AI esterna arriva solo un testo con i codici al posto dei nomi.</p>
      <button class="primario" id="nuova">Nuova riunione</button></section>
    <section><h2>Riunioni</h2>
      ${elenco.length ? `<ul id="riunioni">${elenco.map((x) => `<li><button data-id="${x.id}"><b>${esc(x.titolo)}</b><span>${dataIt(x.data)}${x.pronta ? ', verbale pronto' : ''}</span></button></li>`).join('')}</ul>` : '<p class="aiuto">Non ci sono ancora riunioni.</p>'}
    </section>`;
  $('#nuova').onclick = (e) => fai(e.target, async () => { r = await api('POST', 'riunioni'); passo = 'riunione'; mostra(); });
  $$('#riunioni button').forEach((b) => {
    b.onclick = () => fai(b, async () => {
      r = await api('GET', `riunioni/${b.dataset.id}`);
      passo = r.verbale ? 'verbale' : r.battute || r.lavoro ? 'trascrizione' : 'riunione';
      mostra();
    });
  });
}
$('#casa').onclick = () => casa().catch((e) => avvisa(e.message));

/* ---------- cornice della riunione ---------- */
function mostra() {
  if (!r) return;
  clearTimeout(attesaLavoro);
  vista.innerHTML = `<h1>${esc(r.titolo)}</h1>
    <nav aria-label="Passaggi"><ol>${PASSI.map(([k, n], i) => `<li><button data-passo="${k}" ${k === passo ? 'aria-current="step"' : ''}>${i + 1}. ${n}</button></li>`).join('')}</ol></nav>
    <div id="passo"></div>`;
  $$('nav button').forEach((b) => {
    b.onclick = () => {
      if (registrazione) return avvisa('Termina prima la registrazione.');
      passo = b.dataset.passo;
      return mostra();
    };
  });
  ({ riunione: passoRiunione, trascrizione: passoTrascrizione, nomi: passoNomi, ai: passoAi, verbale: passoVerbale })[passo]($('#passo'));
}
function vai(p) { passo = p; mostra(); scrollTo(0, 0); }

/** Ogni campo con data-campo si salva da solo quando si esce dal campo. */
function collegaCampi(el) {
  $$('[data-campo]', el).forEach((c) => {
    c.onchange = () => fai(null, async () => {
      const valore = c.type === 'checkbox' ? c.checked : c.value;
      const dati = { [c.dataset.campo]: valore };
      if (c.dataset.campo === 'tipo') {
        const standard = Object.values(TIPI).some(([t]) => t === r.titolo);
        dati.organo = TIPI[valore][1];
        if (standard || !r.titolo) dati.titolo = TIPI[valore][0];
      }
      r = await diR('PATCH', '', dati);
      if (dati.titolo !== undefined) { $('h1').textContent = r.titolo; const t = $('[data-campo=titolo]'); if (t) t.value = r.titolo; }
    });
  });
}
const campo = (nome, etichetta, { tipo = 'text', aiuto = '', largo = false, area = false } = {}) => `
  <label class="campo${largo ? ' largo' : ''}">${etichetta}${aiuto ? `<small>${aiuto}</small>` : ''}
  ${area ? `<textarea data-campo="${nome}">${esc(r[nome])}</textarea>` : `<input type="${tipo}" data-campo="${nome}" value="${esc(r[nome])}">`}</label>`;

/* ---------- 1. riunione e registrazione ---------- */
let registrazione = null;

function passoRiunione(el) {
  el.innerHTML = `
    <section><h2>Registrazione</h2>
      <p class="aiuto">Prima di iniziare, informa i presenti che la riunione viene registrata per redigere il verbale.</p>
      <div id="registratore"><div id="tempo">00:00:00</div>
        <div class="barra" aria-hidden="true"><i id="livello"></i></div>
        <div class="riga"><button id="avvia" class="primario">Registra</button><button id="pausa" hidden>Pausa</button>
          <select id="microfono" aria-label="Microfono"><option value="">Microfono predefinito</option></select></div></div>
      <div class="riga"><button id="scegli">Usa un file audio</button><input type="file" id="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.ogg,.opus,.webm,.mp4" hidden>
        <span id="esitoAudio" class="aiuto"></span></div>
      <button class="primario" id="prosegui" ${r.audio ? '' : 'hidden'}>Vai alla trascrizione</button></section>
    <section><h2>Dati della riunione</h2>
      <p class="aiuto">Titolo, luogo, presenti e firme non vengono inviati all'AI: il programma li aggiunge al documento finale.</p>
      <div class="griglia">
        <label class="campo">Tipo<select data-campo="tipo">${Object.keys(TIPI).map((t) => `<option ${t === r.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${campo('titolo', 'Titolo')}${campo('data', 'Data', { tipo: 'date' })}${campo('oraInizio', 'Ora di inizio', { tipo: 'time' })}${campo('oraFine', 'Ora di fine', { tipo: 'time' })}
        ${campo('luogo', 'Luogo')}${campo('presidente', 'Presidente')}${campo('segretario', 'Segretario')}
        ${campo('presenti', 'Presenti', { area: true, aiuto: 'Un nome per riga.' })}${campo('assenti', 'Assenti', { area: true, aiuto: 'Un nome per riga.' })}
        ${campo('odg', 'Ordine del giorno', { area: true, largo: true, aiuto: 'Un punto per riga. Viene inviato all\'AI con i nomi protetti.' })}
        ${campo('nomi', 'Persone che verranno citate', { area: true, largo: true, aiuto: 'Uno per riga: "Cognome;Nome" o "Nome Cognome". Puoi incollare l\'elenco della classe da Excel. Aiuta a trascrivere bene i nomi e a proteggerli.' })}
      </div></section>`;
  collegaCampi(el);
  $('#esitoAudio').textContent = r.audio ? 'Registrazione salvata.' : '';
  $('#prosegui').onclick = () => vai('trascrizione');
  $('#scegli').onclick = () => $('#file').click();
  $('#file').onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || (r.audio && !confirm('Sostituire la registrazione già salvata?'))) return;
    fai($('#scegli'), async () => {
      await inviaAudio(f, 0, (f.name.match(/\.([a-z0-9]{2,4})$/i)?.[1] || 'bin').toLowerCase());
      r = await diR('GET', '');
      $('#esitoAudio').textContent = `${f.name} caricato.`;
      $('#prosegui').hidden = false;
    }, 'Caricamento...');
  };
  $('#avvia').onclick = (e) => (registrazione ? termina(e.target) : fai(e.target, avvia));
  $('#pausa').onclick = () => {
    const m = registrazione.mr;
    if (m.state === 'recording') { m.pause(); registrazione.passato += Date.now() - registrazione.da; $('#pausa').textContent = 'Riprendi'; } else { m.resume(); registrazione.da = Date.now(); $('#pausa').textContent = 'Pausa'; }
  };
  elencaMicrofoni();
}
async function elencaMicrofoni() {
  const s = $('#microfono');
  const d = await navigator.mediaDevices?.enumerateDevices().catch(() => []) || [];
  if (!s?.isConnected) return;
  s.innerHTML = '<option value="">Microfono predefinito</option>' + d.filter((x) => x.kind === 'audioinput' && x.label && x.deviceId !== 'default').map((x) => `<option value="${esc(x.deviceId)}">${esc(x.label)}</option>`).join('');
}
async function inviaAudio(blob, parte, est) {
  const x = await fetch(`/api/riunioni/${r.id}/audio?parte=${parte}&est=${est}`, { method: 'PUT', headers: { 'x-verbali': '1' }, body: blob });
  if (!x.ok) throw new Error((await x.json()).errore);
}
async function avvia() {
  if (r.audio && !confirm('Sostituire la registrazione già salvata?')) return;
  let flusso;
  try {
    // La riduzione del rumore taglia le voci lontane dal microfono, quindi resta spenta.
    flusso = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $('#microfono').value || undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  } catch { throw new Error('Microfono non disponibile: collegalo e consenti al browser di usarlo.'); }
  const mr = new MediaRecorder(flusso, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 });
  const contesto = new AudioContext();
  const analisi = contesto.createAnalyser();
  contesto.createMediaStreamSource(flusso).connect(analisi);
  const reg = { mr, flusso, contesto, passato: 0, da: Date.now(), coda: Promise.resolve(), parte: 0 };
  registrazione = reg;
  mr.ondataavailable = ({ data }) => {
    if (!data.size) return;
    const n = reg.parte++;
    reg.coda = reg.coda.then(async () => {
      for (let i = 0; ; i++) { // i pezzi vanno scritti in ordine: si riprova prima di passare al successivo
        try { return await inviaAudio(data, n, 'webm'); } catch (e) {
          if (i === 0) avvisa('Il salvataggio della registrazione è in ritardo: non chiudere questa pagina.');
          if (i > 60) throw e;
          await new Promise((ok) => { setTimeout(ok, 2000); });
        }
      }
    });
    reg.coda.catch(() => {});
  };
  mr.start(5000);
  flusso.getAudioTracks()[0].onended = () => { if (registrazione === reg) { avvisa('Il microfono si è scollegato: la registrazione è stata fermata.'); termina($('#avvia')); } };
  navigator.wakeLock?.request('screen').then((w) => { reg.sveglia = w; }).catch(() => {});
  const campioni = new Float32Array(analisi.fftSize);
  reg.timer = setInterval(() => {
    const t = reg.passato + (mr.state === 'recording' ? Date.now() - reg.da : 0);
    $('#tempo').textContent = minuti(t / 1000);
    analisi.getFloatTimeDomainData(campioni);
    const rms = Math.sqrt(campioni.reduce((s, x) => s + x * x, 0) / campioni.length);
    $('#livello').style.transform = `scaleX(${mr.state === 'recording' ? Math.min(1, rms * 6) : 0})`;
  }, 150);
  $('#registratore').dataset.attivo = 'si';
  $('#avvia').textContent = 'Termina';
  $('#pausa').hidden = false;
  $('#microfono').hidden = true;
  $('#scegli').disabled = true;
  $('#prosegui').hidden = true;
  const ora = new Date().toTimeString().slice(0, 5);
  if (!r.oraInizio) { r = await diR('PATCH', '', { oraInizio: ora }); $('[data-campo=oraInizio]').value = ora; }
}
async function termina(bottone) {
  const reg = registrazione;
  if (!reg || reg.chiude) return;
  reg.chiude = true;
  await fai(bottone, async () => {
    await new Promise((ok) => { if (reg.mr.state === 'inactive') ok(); else { reg.mr.onstop = ok; reg.mr.stop(); } });
    clearInterval(reg.timer);
    reg.flusso.getTracks().forEach((t) => t.stop());
    reg.contesto.close();
    reg.sveglia?.release();
    try { await reg.coda; } finally { registrazione = null; }
    const ora = new Date().toTimeString().slice(0, 5);
    r = r.oraFine ? await diR('GET', '') : await diR('PATCH', '', { oraFine: ora });
  }, 'Salvataggio...');
  mostra();
}
addEventListener('beforeunload', (e) => { if (registrazione) e.preventDefault(); });

/* ---------- 2. trascrizione e voci ---------- */
let attesaLavoro;
const FASI = { avvio: 'Preparazione', lettura: 'Lettura dell\'audio', voci: 'Riconoscimento delle voci', trascrizione: 'Trascrizione' };

function passoTrascrizione(el) {
  const l = r.lavoro;
  if (l && !l.errore) {
    el.innerHTML = `<section><h2>${FASI[l.fase] || l.fase}</h2><p class="aiuto">Il lavoro si svolge su questo computer e può durare quasi quanto la riunione. Puoi cambiare pagina, ma non chiudere il programma.</p>
      <div class="barra" role="progressbar" aria-valuenow="${Math.round(l.avanzamento * 100)}"><i></i></div><p>${Math.round(l.avanzamento * 100)}%</p></section>`;
    $('.barra i', el).style.transform = `scaleX(${l.avanzamento})`;
    const id = r.id;
    attesaLavoro = setTimeout(async () => {
      try { const x = await api('GET', `riunioni/${id}`); if (r?.id === id && passo === 'trascrizione') { r = x; mostra(); } } catch (e) { avvisa(e.message); }
    }, 1500);
    return;
  }
  const voci = [...new Set((r.battute || []).map((b) => b.voce))].sort((a, b) => a - b);
  el.innerHTML = `${avvisiFile('audio')}
    <section><h2>${r.battute ? 'Ripeti la trascrizione' : 'Trascrivi la registrazione'}</h2>
      ${l?.errore ? `<p class="nota male">${esc(l.errore)}</p>` : ''}
      ${r.audio ? `<div class="griglia"><label class="campo">Quante persone parlano?<small>Se lo sai, le voci vengono divise meglio. Lascia vuoto per il calcolo automatico.</small>
        <input type="number" min="1" max="60" data-campo="numeroVoci" value="${esc(r.numeroVoci)}"></label></div>
        <button id="trascrivi" class="${r.battute ? '' : 'primario'}">${r.battute ? 'Ripeti' : 'Trascrivi'}</button>` : `<p class="aiuto">${r.battute ? 'La registrazione è stata eliminata.' : 'Prima registra la riunione o carica un file audio.'}</p>`}</section>
    ${r.battute ? `
    <section><h2>Chi parla</h2><p class="aiuto">Ascolta un esempio e scrivi il nome. Se una persona compare come due voci, dai lo stesso nome a entrambe. Il ruolo viene inviato all'AI così com'è.</p>
      <datalist id="noti">${[...new Set([r.presidente, r.segretario, ...(r.presenti || '').split('\n')].map((s) => (s || '').trim()).filter(Boolean))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${voci.map((v) => `<div class="voce" data-voce="${v}"><b>Voce ${v}</b><input aria-label="Nome della voce ${v}" placeholder="Nome e cognome" list="noti" data-k="nome" value="${esc(r.voci?.[v]?.nome)}">
        <input aria-label="Ruolo della voce ${v}" placeholder="Ruolo, es. docente" data-k="ruolo" value="${esc(r.voci?.[v]?.ruolo)}">
        ${r.ascolto ? '<button class="piccolo" data-esempio>Ascolta</button>' : '<span></span>'}</div>`).join('')}
      <div class="riga"><button class="primario" id="avanti">Proteggi i nomi</button></div></section>
    <section><h2>Testo</h2><p class="aiuto">Clicca su una frase per correggerla.</p>
      ${r.battute.map((b, i) => `<div class="battuta" data-i="${i}"><div class="chi"><select aria-label="Voce">${voci.map((v) => `<option value="${v}" ${v === b.voce ? 'selected' : ''}>${esc(r.voci?.[v]?.nome || `Voce ${v}`)}</option>`).join('')}</select>
        ${r.ascolto ? `<button class="piccolo" data-ascolta>${minuti(b.inizio)}</button>` : `<small>${minuti(b.inizio)}</small>`}</div>
        <p contenteditable="plaintext-only" role="textbox" aria-label="Testo">${esc(b.testo)}</p></div>`).join('')}</section>` : ''}`;
  collegaCampi(el);
  $('#trascrivi')?.addEventListener('click', (e) => {
    if (r.battute && !confirm('Le correzioni e i nomi delle voci verranno persi. Continuare?')) return;
    fai(e.target, async () => { r = await diR('POST', '/trascrivi'); mostra(); });
  });
  $('#avanti')?.addEventListener('click', () => vai('nomi'));
  $$('.voce', el).forEach((d) => {
    const v = Number(d.dataset.voce);
    $$('input', d).forEach((c) => {
      c.onchange = () => fai(null, async () => {
        const nuove = structuredClone(r.voci || {});
        (nuove[v] ||= {})[c.dataset.k] = c.value;
        r = await diR('PATCH', '', { voci: nuove });
        $$(`.battuta option[value="${v}"]`).forEach((o) => { o.textContent = nuove[v].nome || `Voce ${v}`; });
      });
    });
    let n = 0;
    $('[data-esempio]', d)?.addEventListener('click', () => { // le frasi più lunghe sono le più riconoscibili
      const esempi = r.battute.filter((b) => b.voce === v).sort((a, b) => (b.fine - b.inizio) - (a.fine - a.inizio)).slice(0, 4);
      const b = esempi[n++ % esempi.length];
      ascolta(b.inizio, Math.min(b.fine, b.inizio + 10));
    });
  });
  $$('.battuta', el).forEach((d) => {
    const i = Number(d.dataset.i);
    $('[data-ascolta]', d)?.addEventListener('click', () => ascolta(r.battute[i].inizio, r.battute[i].fine));
    $('select', d).onchange = (e) => fai(null, async () => { r = await diR('PATCH', '/battuta', { indice: i, voce: Number(e.target.value) }); });
    $('p', d).onblur = (e) => {
      const t = e.target.textContent.trim();
      if (t !== r.battute[i].testo) fai(null, async () => { r = await diR('PATCH', '/battuta', { indice: i, testo: t }); });
    };
  });
}
let fineAscolto = 0;
function ascolta(da, a) {
  const src = `/api/riunioni/${r.id}/audio`;
  if (!lettore.src.endsWith(src)) lettore.src = src;
  if (!lettore.paused && fineAscolto === a) return lettore.pause();
  fineAscolto = a;
  lettore.currentTime = da;
  return lettore.play().catch(() => avvisa('Audio non disponibile.'));
}
lettore.ontimeupdate = () => { if (lettore.currentTime >= fineAscolto + 0.2) lettore.pause(); };

/* ---------- 3. nomi protetti ---------- */
function moduloSblocco(el) {
  if (!stato.motore) { el.innerHTML = `<section><h2>Pseudonimizzatore</h2>${avvisiFile('pseudonimizzatore')}</section>`; return; }
  el.innerHTML = `<section><h2>Apri l'archivio dei nomi</h2>
    <p class="aiuto">Usa la stessa password dell'Anonimizzatore Dati Studenti: i codici saranno gli stessi. Per ritrovare gli studenti già inseriti lì, importa il suo backup cifrato.</p>
    <form id="sblocco"><div class="griglia"><label class="campo">Password<input type="password" id="pw" autocomplete="current-password" required></label>
      <label class="campo" id="ripeti" hidden>Ripeti la password<input type="password" id="pw2" autocomplete="new-password"></label></div>
      <p class="nota" id="nuovo" hidden>Non c'è un archivio per questa password. Se ne hai già uno, la password è errata o devi importare il backup. Altrimenti ripetila per crearne uno nuovo. Se la dimentichi, i nomi non si possono recuperare.</p>
      <div class="riga"><button class="primario">Apri</button><button type="button" id="importa">Importa backup</button><input type="file" id="fileBackup" accept=".json" hidden></div></form></section>`;
  $('#sblocco').onsubmit = (e) => {
    e.preventDefault();
    fai(e.submitter, async () => {
      const crea = !$('#ripeti').hidden;
      if (crea && $('#pw').value !== $('#pw2').value) throw new Error('Le due password non coincidono.');
      const { aperto } = await api('POST', 'sblocca', { password: $('#pw').value, crea });
      if (!aperto) { $('#ripeti').hidden = false; $('#nuovo').hidden = false; $('#pw2').focus(); return; }
      await aggiornaStato();
      mostra();
    }, 'Apertura...');
  };
  $('#pw').oninput = () => { $('#ripeti').hidden = true; $('#nuovo').hidden = true; };
  $('#importa').onclick = () => $('#fileBackup').click();
  $('#fileBackup').onchange = (e) => importaBackup(e.target);
}
function importaBackup(input) {
  const f = input.files[0];
  input.value = '';
  if (!f) return;
  fai(null, async () => {
    let j;
    try { j = JSON.parse(await f.text()); } catch { throw new Error('Il file non è un backup dello pseudonimizzatore.'); }
    const { unite } = await api('POST', 'backup', j);
    await aggiornaStato();
    avvisa(unite === null ? 'Backup importato. Ora inserisci la sua password.' : `Backup unito: ${unite} voci nuove.`, true);
  });
}
const evidenzia = (t) => esc(t).replace(/\b(?:STU|NOM|CF|MAIL|TEL)-[A-Z0-9]{6}\b/g, '<mark>$&</mark>');

function passoNomi(el) {
  if (!stato.aperto) return moduloSblocco(el);
  if (!r.battute) { el.innerHTML = '<section><p class="aiuto">Prima serve una trascrizione.</p></section>'; return undefined; }
  if (!r.pseudo || !r.sospetti) {
    el.innerHTML = '<section><p class="aiuto">Sostituzione dei nomi...</p></section>';
    return fai(null, async () => { r = await diR('POST', '/pseudonimizza'); await aggiornaStato(); if (passo === 'nomi') mostra(); });
  }
  const c = r.pseudo.conteggi;
  const gruppo = (lista) => lista.map((s) => `<div class="sospetto" data-parola="${esc(s.parola)}"><b>${esc(s.parola)}${s.volte > 1 ? ` (${s.volte})` : ''}</b><small>${esc(s.contesto)}</small>
    <div>${s.simile ? `<button class="piccolo primario" data-az="correggi" data-con="${esc(s.simile)}">Correggi in ${esc(s.simile)}</button>` : ''}<button class="piccolo" data-az="persona">È una persona</button><button class="piccolo" data-az="ignora">Va bene così</button></div></div>`).join('');
  const probabili = r.sospetti.filter((s) => s.probabile);
  const altri = r.sospetti.filter((s) => !s.probabile);
  el.innerHTML = `
    <section><h2>Controlla prima di inviare</h2>
      <p>Sostituiti ${c.nomi} nomi, ${c.date} date e ${c.contatti} contatti o codici fiscali.</p>
      <p class="aiuto">Vengono sostituiti solo i nomi in archivio o indicati nella riunione. Per questo il programma ti mostra le parole che potrebbero essere altri nomi.</p>
      <label class="spunta"><input type="checkbox" data-campo="spostaDate" ${r.spostaDate !== false ? 'checked' : ''}>Sposta anche le date di 1 o 2 giorni (tornano esatte nel verbale)</label>
      ${probabili.length ? `<h3>Potrebbero essere nomi</h3>${gruppo(probabili)}` : '<p class="nota ok">Non risultano altri probabili nomi. Leggi comunque il testo qui sotto.</p>'}
      ${altri.length ? `<details><summary>Parole a inizio frase da controllare (${altri.length})</summary>${gruppo(altri)}</details>` : ''}</section>
    <section><h2>Testo per l'AI</h2>
      <p class="aiuto">Anche senza nomi, un fatto molto particolare può far riconoscere una persona. Con "Modifica" puoi togliere i passaggi delicati, come diagnosi e situazioni familiari.</p>
      ${r.pseudo.odg ? `<h3>Ordine del giorno</h3><div class="foglio">${evidenzia(r.pseudo.odg)}</div><h3>Trascrizione</h3>` : ''}
      <div class="foglio" id="anteprima" tabindex="0">${evidenzia(r.pseudo.testo)}</div>
      <textarea id="modifica" hidden aria-label="Testo per l'AI"></textarea>
      <div class="riga"><button id="edita">Modifica</button></div>
      <label class="spunta"><input type="checkbox" id="controllato">Ho controllato il testo: non contiene nomi</label>
      <button class="primario" id="avanti" disabled>Continua</button></section>`;
  const casella = $('[data-campo=spostaDate]');
  casella.onchange = () => fai(null, async () => { r = await diR('PATCH', '', { spostaDate: casella.checked }); mostra(); });
  $$('.sospetto button', el).forEach((b) => {
    b.onclick = () => fai(b, async () => {
      const y = scrollY;
      const aperto = $('details', el)?.open;
      r = await diR('POST', '/sospetto', { parola: b.closest('.sospetto').dataset.parola, azione: b.dataset.az, con: b.dataset.con });
      mostra();
      if (aperto && $('details')) $('details').open = true;
      scrollTo(0, y);
    });
  });
  $('#edita').onclick = (e) => {
    const m = $('#modifica');
    if (m.hidden) {
      m.value = r.pseudo.testo;
      m.hidden = false;
      $('#anteprima').hidden = true;
      $('#controllato').disabled = true;
      $('#avanti').disabled = true;
      m.style.height = '480px';
      e.target.textContent = 'Salva le modifiche';
    } else fai(e.target, async () => { r = await diR('PUT', '/pseudo', { testo: m.value }); mostra(); });
  };
  $('#controllato').onchange = (e) => { $('#avanti').disabled = !e.target.checked; };
  $('#avanti').onclick = () => { r.controllato = true; vai('ai'); };
  return undefined;
}

/* ---------- 4. AI ---------- */
function passoAi(el) {
  if (!stato.aperto) return moduloSblocco(el);
  if (!r.pseudo || !r.controllato) {
    el.innerHTML = '<section><h2>Manca il controllo dei nomi</h2><p class="aiuto">Prima di usare l\'AI controlla il testo e conferma che non contiene nomi.</p><button class="primario" id="torna">Vai al controllo</button></section>';
    $('#torna').onclick = () => vai('nomi');
    return undefined;
  }
  el.innerHTML = `
    <section><h2>Copia e incolla</h2><p class="aiuto">Funziona con Gemini dell'account scolastico e con qualsiasi altra AI. Le istruzioni per scrivere il verbale sono già comprese.</p>
      <div class="riga"><button class="primario" id="copia">Copia istruzioni e testo</button><a class="bottone" href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Apri Gemini</a></div>
      <label class="campo">Risposta dell'AI<textarea id="risposta"></textarea></label>
      <div class="riga"><button id="usa">Rimetti i nomi</button></div></section>
    <section><h2>Invio diretto a Gemini</h2>
      ${stato.chiave ? `<p class="aiuto">Usa il modello ${esc(stato.modello)}. Con il piano gratuito dell'API Google può usare i testi inviati per migliorare i suoi prodotti.</p><button id="invia">Invia a Gemini</button>`
    : '<p class="aiuto">Serve una chiave API, da inserire nelle impostazioni.</p><button id="chiave">Apri impostazioni</button>'}</section>`;
  $('#copia').onclick = (e) => fai(e.target, async () => {
    await navigator.clipboard.writeText((await diR('GET', '/prompt')).testo);
    avvisa('Copiato: incollalo nell\'AI.', true);
  });
  $('#usa').onclick = (e) => fai(e.target, async () => { r = await diR('POST', '/risposta', { testo: $('#risposta').value }); vai('verbale'); });
  $('#chiave')?.addEventListener('click', apriImpostazioni);
  $('#invia')?.addEventListener('click', (e) => {
    if (r.verbale && !confirm('Sostituire il verbale già scritto?')) return;
    fai(e.target, async () => {
      r = await diR('POST', '/gemini', { controllato: true });
      if (r.troncato) avvisa('La risposta di Gemini è incompleta: ha raggiunto la lunghezza massima.');
      vai('verbale');
    }, 'Gemini sta scrivendo...');
  });
  return undefined;
}

/* ---------- 5. verbale ---------- */
function passoVerbale(el) {
  if (!r.verbale) { el.innerHTML = '<section><p class="aiuto">Il verbale comparirà qui dopo il passaggio all\'AI.</p></section>'; return; }
  const c = r.controlli || {};
  const note = [
    c.sconosciuti?.length && `Codici che non corrispondono a nessuno, forse alterati dall'AI: ${esc(c.sconosciuti.join(', '))}`,
    c.dateNuove?.length && `Date che non compaiono nella trascrizione, da verificare: ${esc(c.dateNuove.join(', '))}`,
    c.daCompletare && `Punti segnati come DA VERIFICARE o DA COMPLETARE: ${c.daCompletare}.`,
  ].filter(Boolean);
  el.innerHTML = `
    <section><h2>Verbale con i nomi originali</h2>
      ${note.length ? `<div class="nota"><b>Da controllare</b><ul>${note.map((n) => `<li>${n}</li>`).join('')}</ul></div>` : `<p class="nota ok">Ripristinati ${c.ripristinati ?? 0} codici, senza anomalie.</p>`}
      <p class="aiuto">Rileggi e correggi: l'AI può sbagliare. Nel documento Word vengono aggiunti intestazione, presenti e firme.</p>
      <textarea id="verbale" data-campo="verbale" aria-label="Testo del verbale">${esc(r.verbale)}</textarea>
      <div class="riga"><button class="primario" id="word">Scarica in Word</button></div></section>
    <section><h2>Dopo l'approvazione</h2><p class="aiuto">La registrazione contiene le voci di tutti i presenti: eliminala quando non serve più.</p>
      <div class="riga">${r.audio ? '<button id="viaAudio">Elimina la registrazione</button>' : '<span class="aiuto">Registrazione eliminata.</span>'}<button class="grave" id="viaTutto">Elimina la riunione</button></div></section>`;
  collegaCampi(el);
  $('#word').onclick = (e) => fai(e.target, async () => {
    r = await diR('PATCH', '', { verbale: $('#verbale').value });
    location.href = `/api/riunioni/${r.id}/word`;
  });
  $('#viaAudio')?.addEventListener('click', (e) => {
    if (confirm('Eliminare definitivamente la registrazione? Trascrizione e verbale restano.')) fai(e.target, async () => { lettore.removeAttribute('src'); lettore.load(); r = await diR('DELETE', '/audio'); mostra(); });
  });
  $('#viaTutto').onclick = (e) => {
    if (confirm('Eliminare definitivamente registrazione, trascrizione e verbale?')) fai(e.target, async () => { lettore.removeAttribute('src'); lettore.load(); await diR('DELETE', ''); await casa(); });
  };
}

/* ---------- impostazioni ---------- */
function apriImpostazioni() {
  const d = $('#impostazioni');
  d.innerHTML = `<h2>Impostazioni</h2><form method="dialog" id="modulo"><div class="griglia">
      <label class="campo largo">Nome della scuola<input id="iScuola" value="${esc(stato.scuola)}"></label>
      <label class="campo largo">Modello Gemini<input id="iModello" list="modelli" value="${esc(stato.modello)}"><datalist id="modelli"></datalist></label>
      ${stato.aperto ? `<label class="campo largo">Chiave API di Gemini<small>${stato.chiave ? 'Già salvata. Scrivi qui solo per cambiarla.' : 'Viene salvata cifrata con la password dell\'archivio.'}</small><input id="iChiave" type="password" autocomplete="off"></label>` : '<p class="aiuto largo">Per inserire la chiave API apri prima l\'archivio dei nomi, nel passaggio "Nomi protetti".</p>'}</div>
      <div class="riga"><button class="primario" id="iSalva">Salva</button><button type="button" id="iChiudi">Annulla</button></div></form>
    ${stato.aperto ? `<h3>Archivio dei nomi</h3><p class="aiuto">Il backup si può importare nell'Anonimizzatore Dati Studenti e viceversa.</p>
      <div class="riga"><button id="iEsporta">Esporta backup</button><button id="iImporta">Importa backup</button><input type="file" id="iFile" accept=".json" hidden><button id="iBlocca">Blocca archivio</button></div>` : ''}`;
  d.showModal();
  if (stato.aperto && stato.chiave) api('GET', 'modelli').then(({ modelli }) => { $('#modelli').innerHTML = modelli.map((m) => `<option value="${esc(m)}">`).join(''); }).catch(() => {});
  $('#iChiudi').onclick = () => d.close();
  $('#modulo').onsubmit = (e) => {
    e.preventDefault();
    fai($('#iSalva'), async () => {
      const dati = { scuola: $('#iScuola').value, modello: $('#iModello').value };
      if ($('#iChiave')?.value) dati.chiave = $('#iChiave').value;
      await api('POST', 'impostazioni', dati);
      await aggiornaStato();
      d.close();
      if (passo === 'ai') mostra();
    });
  };
  $('#iEsporta')?.addEventListener('click', (e) => fai(e.target, async () => scaricaJson(await api('GET', 'backup'), `archivio-anonimizzatore-${new Date().toLocaleDateString('sv-SE')}.json`)));
  $('#iImporta')?.addEventListener('click', () => $('#iFile').click());
  $('#iFile')?.addEventListener('change', (e) => importaBackup(e.target));
  $('#iBlocca')?.addEventListener('click', (e) => fai(e.target, async () => { await api('POST', 'blocca'); await aggiornaStato(); d.close(); if (passo === 'nomi' || passo === 'ai') mostra(); }));
}
$('#apriImpostazioni').onclick = apriImpostazioni;

aggiornaStato().then(casa).catch((e) => avvisa(e.message));
