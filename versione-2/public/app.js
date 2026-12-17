const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const vista = $('#vista');
const lettore = $('#lettore');
let r = null; // registrazione aperta
let registrazione = null; // registrazione in corso dal microfono
let attesa;
let salvataggio = Promise.resolve(); // ultima nota inviata: l'esportazione la aspetta

/* ---------- utilità ---------- */
let timerAvviso;
function avvisa(testo, ok = false) {
  const a = $('#avviso');
  a.textContent = testo;
  a.className = `nr-messaggio ${ok ? 'riuscito' : 'errore'}`;
  a.hidden = false;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => { a.hidden = true; }, ok ? 3000 : 8000);
}
async function chiama(percorso, opzioni) {
  let risposta;
  try { risposta = await fetch(`/api/${percorso}`, opzioni); } catch { throw new Error('Il programma non risponde: riapri "Avvia Verbali 2.bat".'); }
  const j = await risposta.json();
  if (!risposta.ok) throw Object.assign(new Error(j.errore), { status: risposta.status });
  return j;
}
const api = (metodo, percorso, dati) => chiama(percorso, {
  method: metodo, headers: { 'x-verbali': '1', 'content-type': 'application/json' }, body: metodo === 'GET' ? undefined : JSON.stringify(dati || {}),
});
const diR = (metodo, coda = '', dati = undefined) => api(metodo, `riunioni/${r.id}${coda}`, dati);
/** Esegue un'azione con il pulsante disattivato e mostra l'eventuale errore. */
async function fai(bottone, azione, testo) {
  const prima = bottone?.textContent;
  if (bottone) { bottone.disabled = true; if (testo) bottone.textContent = testo; }
  try { await azione(); } catch (e) { avvisa(e.message); } finally {
    if (bottone?.isConnected) { bottone.disabled = false; if (testo) bottone.textContent = prima; }
  }
}
const orario = (s) => [s / 3600, (s % 3600) / 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
const aParole = (s) => (s < 60 ? `${Math.round(s)} secondi` : `${Math.round(s / 60)} min`);
const STATI = { lavoro: 'trascrizione in corso', audio: 'da trascrivere' };

let veloce = true; // il modello veloce è presente
const MOTORI = { veloce: 'Veloce', accurata: 'Accurata' };
const motoreScelto = () => (veloce && localStorage.motore !== 'accurata' ? 'veloce' : 'accurata');
const sceltaMotore = () => `<label class="nr-campo">Modalità di trascrizione<small>Veloce: pochi minuti per un'ora di riunione. Accurata: può durare quasi quanto la riunione.</small>
  <select data-motore>${Object.entries(MOTORI).map(([k, n]) => `<option value="${k}" ${k === motoreScelto() ? 'selected' : ''} ${k === 'veloce' && !veloce ? 'disabled' : ''}>${n}${k === 'veloce' && !veloce ? ' (modello non ancora scaricato)' : ''}</option>`).join('')}</select></label>`;
vista.addEventListener('change', (e) => { if (e.target.matches('[data-motore]')) localStorage.motore = e.target.value; });

const passi = (ora) => `<ol class="nr-passi" aria-label="Fasi">${['Registra', 'Trascrivi', 'Controlla ed esporta'].map((t, i) => `<li ${i + 1 < ora ? 'class="fatto"' : i + 1 === ora ? 'aria-current="step"' : ''}>${t}</li>`).join('')}</ol>`;

/* ---------- pagina iniziale ---------- */
async function casa() {
  if (registrazione) return avvisa('Termina prima la registrazione.');
  clearTimeout(attesa);
  lettore.pause();
  r = null;
  const [s, elenco] = await Promise.all([api('GET', 'stato'), api('GET', 'riunioni')]);
  const { problemi } = s;
  veloce = s.veloce;
  vista.innerHTML = `
    ${passi(1)}
    ${problemi.map((p) => `<div class="nr-messaggio errore"><strong>${esc(p.testo)}</strong>${esc(p.rimedio)}</div>`).join('')}
    <section><h1>Registra la riunione</h1>
      <div id="registratore"><div id="tempo">00:00:00</div>
        <small id="etichettaMicrofono" hidden>Microfono</small><div class="barra" aria-hidden="true"><i id="livello"></i></div>
        <div id="barraComputer" hidden><small>Audio del computer</small><div class="barra" aria-hidden="true"><i id="livelloComputer"></i></div></div>
        <div class="riga"><button id="avvia" class="nr-bottone primario">Registra</button><button id="pausa" class="nr-bottone" hidden>Pausa</button>
          <label class="nr-campo">Riunione <select id="luogo"><option value="presenza">In presenza: microfono</option><option value="online">Online: microfono e computer</option></select></label>
          <label class="nr-campo">Microfono <select id="microfono"><option value="">Predefinito</option></select></label></div>
        <p id="guidaOnline" hidden>Usa le cuffie. Quando premi Registra il browser chiede cosa condividere: scegli <b>Schermo intero</b>, oppure la scheda della riunione, e attiva <b>la condivisione dell'audio</b>. Viene salvato solo l'audio, non le immagini.</p></div>
      <p class="nr-tenue">Informa i presenti che la riunione viene registrata. L'audio si salva su questo computer ogni pochi secondi, e quando termini parte la trascrizione.</p>
      ${sceltaMotore()}
      <button id="scegli" class="nr-bottone">Usa un file audio</button><input type="file" id="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.ogg,.opus,.webm,.mp4" hidden></section>
    <section><h2>Registrazioni</h2>
      ${elenco.length ? `<ul id="riunioni">${elenco.map((x) => `<li><button data-id="${x.id}"><b>${esc(x.titolo)}</b><span>${STATI[x.stato] || aParole(x.durata)}</span></button></li>`).join('')}</ul>` : '<p class="nr-tenue">Non ci sono ancora registrazioni.</p>'}</section>`;
  $$('#riunioni button').forEach((b) => { b.onclick = () => fai(b, async () => { r = await api('GET', `riunioni/${b.dataset.id}`); mostra(); scrollTo(0, 0); }); });
  $('#avvia').onclick = (e) => (registrazione ? termina() : fai(e.target, avvia));
  $('#pausa').onclick = pausa;
  $('#luogo').onchange = (e) => { $('#guidaOnline').hidden = e.target.value !== 'online'; };
  $('#scegli').onclick = () => $('#file').click();
  $('#file').onchange = (e) => {
    const f = e.target.files[0];
    if (f) fai($('#scegli'), () => carica(f), 'Caricamento...');
  };
  return elencaMicrofoni();
}
$('#casa').onclick = () => casa().catch((e) => avvisa(e.message));

async function elencaMicrofoni() {
  const d = await navigator.mediaDevices?.enumerateDevices().catch(() => []) || [];
  $('#microfono')?.insertAdjacentHTML('beforeend', d.filter((x) => x.kind === 'audioinput' && x.label && x.deviceId !== 'default').map((x) => `<option value="${esc(x.deviceId)}">${esc(x.label)}</option>`).join(''));
}

/* ---------- registrazione ---------- */
const inviaAudio = (id, blob, da, est) => chiama(`riunioni/${id}/audio?da=${da}&est=${est}`, { method: 'PUT', headers: { 'x-verbali': '1' }, body: blob });

async function carica(f) {
  const nuova = await api('POST', 'riunioni');
  try {
    await inviaAudio(nuova.id, f, 0, (f.name.match(/\.([a-z0-9]{2,4})$/i)?.[1] || 'bin').toLowerCase());
    await api('PATCH', `riunioni/${nuova.id}`, { titolo: f.name.replace(/\.[^.]+$/, '') });
  } catch (e) { await api('DELETE', `riunioni/${nuova.id}`).catch(() => {}); throw e; }
  await apriETrascrivi(nuova.id);
}
/** La pagina si apre comunque: se la trascrizione non può partire, l'audio resta salvato. */
async function apriETrascrivi(id) {
  r = await api('GET', `riunioni/${id}`);
  try { r = await diR('POST', '/trascrivi', { motore: motoreScelto() }); } finally { mostra(); }
}

/** Audio del computer, cioè le voci degli altri nelle riunioni online. Il browser lo concede solo insieme allo schermo. */
async function audioComputer() {
  let schermo;
  try {
    schermo = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 1 }, systemAudio: 'include', // le immagini non vengono usate
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    });
  } catch { throw new Error('Condivisione annullata: per registrare una riunione online serve l\'audio del computer.'); }
  if (!schermo.getAudioTracks().length) {
    schermo.getTracks().forEach((t) => t.stop());
    throw new Error('Manca l\'audio: premi di nuovo Registra e, nella finestra del browser, attiva la condivisione dell\'audio.');
  }
  return schermo;
}

async function avvia() {
  const online = $('#luogo').value === 'online';
  const schermo = online ? await audioComputer() : null; // per primo: il browser lo permette solo subito dopo il clic
  const spegni = () => [flusso, schermo].forEach((f) => f?.getTracks().forEach((t) => t.stop()));
  let flusso;
  try {
    // La riduzione del rumore taglia le voci lontane dal microfono, quindi resta spenta.
    // L'eco si toglie solo online, dove senza cuffie le voci degli altri entrerebbero due volte.
    flusso = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $('#microfono').value || undefined, echoCancellation: online, noiseSuppression: false, autoGainControl: true } });
  } catch { spegni(); throw new Error('Microfono non disponibile: collegalo e consenti al browser di usarlo.'); }
  let nuova;
  try { nuova = await api('POST', 'riunioni'); } catch (e) { spegni(); throw e; }
  const { contesto, misure, uscita } = mescola(flusso, schermo);
  const mr = new MediaRecorder(uscita, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 96000 });
  const reg = { id: nuova.id, mr, spegni, contesto, passato: 0, da: Date.now(), coda: Promise.resolve(), scritti: 0 };
  registrazione = reg;
  mr.ondataavailable = ({ data }) => {
    if (!data.size) return;
    const posizione = reg.scritti;
    reg.scritti += data.size;
    reg.coda = reg.coda.then(async () => { // i pezzi vanno scritti in ordine: si riprova prima di passare al successivo
      for (;;) {
        try { return await inviaAudio(reg.id, data, posizione, 'webm'); } catch (e) {
          if (e.status && e.status < 500) throw e;
          avvisa('Il programma non risponde. La registrazione continua: non chiudere questa pagina e riapri "Avvia Verbali 2.bat".');
          await new Promise((ok) => { setTimeout(ok, 2000); });
        }
      }
    });
    reg.coda.catch(() => {});
  };
  mr.start(5000);
  flusso.getAudioTracks()[0].onended = () => { if (registrazione === reg) { avvisa('Il microfono si è scollegato: la registrazione è stata fermata.'); termina(); } };
  schermo?.getAudioTracks()[0].addEventListener('ended', () => {
    if (registrazione === reg && !reg.chiude) avvisa('La condivisione si è interrotta: da ora viene registrato solo il microfono. Per riprendere l\'audio del computer, termina e avvia una nuova registrazione.');
  });
  const sveglia = () => navigator.wakeLock?.request('screen').then((w) => { if (registrazione === reg) reg.sveglia = w; else w.release(); }).catch(() => {});
  reg.riaccendi = () => { if (document.visibilityState === 'visible') sveglia(); }; // il browser lo toglie quando si cambia scheda
  document.addEventListener('visibilitychange', reg.riaccendi);
  sveglia();
  const campioni = new Float32Array(2048);
  reg.timer = setInterval(() => {
    const attiva = mr.state === 'recording';
    $('#tempo').textContent = orario((reg.passato + (attiva ? Date.now() - reg.da : 0)) / 1000);
    misure.forEach(([barra, analisi]) => {
      analisi.getFloatTimeDomainData(campioni);
      const rms = Math.sqrt(campioni.reduce((s, x) => s + x * x, 0) / campioni.length);
      $(barra).style.transform = `scaleX(${attiva ? Math.min(1, rms * 6) : 0})`;
    });
  }, 150);
  $('#registratore').dataset.attivo = 'si';
  $('#avvia').textContent = 'Termina e trascrivi';
  $('#pausa').hidden = false;
  $('#microfono').parentElement.hidden = true;
  $('#luogo').parentElement.hidden = true;
  $('#guidaOnline').hidden = true;
  $('#barraComputer').hidden = !schermo;
  $('#etichettaMicrofono').hidden = !schermo;
  $('#scegli').disabled = true;
}
/** Unisce microfono e audio del computer in una sola traccia. "misure" serve alle barre del volume. */
function mescola(flusso, schermo) {
  const contesto = new AudioContext();
  const misura = (f) => {
    const analisi = contesto.createAnalyser();
    const sorgente = contesto.createMediaStreamSource(f);
    sorgente.connect(analisi);
    return { analisi, sorgente };
  };
  const microfono = misura(flusso);
  if (!schermo) return { contesto, misure: [['#livello', microfono.analisi]], uscita: flusso };
  const computer = misura(new MediaStream(schermo.getAudioTracks()));
  const limite = new DynamicsCompressorNode(contesto, { threshold: -6, knee: 0, ratio: 20, attack: 0.003 }); // due voci insieme non distorcono
  const uscita = contesto.createMediaStreamDestination();
  microfono.sorgente.connect(limite);
  computer.sorgente.connect(limite);
  limite.connect(uscita);
  contesto.resume();
  return { contesto, misure: [['#livello', microfono.analisi], ['#livelloComputer', computer.analisi]], uscita: uscita.stream };
}
function pausa() {
  const { mr } = registrazione;
  if (mr.state === 'recording') { mr.pause(); registrazione.passato += Date.now() - registrazione.da; } else { mr.resume(); registrazione.da = Date.now(); }
  $('#pausa').textContent = mr.state === 'paused' ? 'Riprendi' : 'Pausa';
}
async function termina() {
  const reg = registrazione;
  if (!reg || reg.chiude) return;
  reg.chiude = true;
  $('#pausa').hidden = true;
  await fai($('#avvia'), async () => {
    await new Promise((ok) => { if (reg.mr.state === 'inactive') ok(); else { reg.mr.onstop = ok; reg.mr.stop(); } });
    clearInterval(reg.timer);
    reg.spegni();
    reg.contesto.close();
    document.removeEventListener('visibilitychange', reg.riaccendi);
    reg.sveglia?.release();
    try { await reg.coda; } finally { registrazione = null; }
    await apriETrascrivi(reg.id);
  }, 'Salvataggio...');
  if (!r) casa().catch((e) => avvisa(e.message));
}
addEventListener('beforeunload', (e) => { if (registrazione) e.preventDefault(); });

/* ---------- pagina di una registrazione ---------- */
const FASI = { attesa: 'In attesa di un\'altra trascrizione', lettura: 'Lettura dell\'audio', voci: 'Riconoscimento degli speaker', trascrizione: 'Trascrizione' };

function mostra() {
  clearTimeout(attesa);
  vista.innerHTML = `${passi(r.stato === 'pronta' ? 3 : 2)}
    <h1><textarea id="titolo" rows="1" aria-label="Titolo">${esc(r.titolo)}</textarea></h1>
    ${{ lavoro: avanzamento, audio: daTrascrivere, pronta: trascrizione }[r.stato]()}
    <section><h2>Elimina</h2><p class="nr-tenue">La registrazione contiene le voci dei presenti: eliminala quando non serve più.</p>
      <div class="riga">${r.stato === 'pronta' && r.audio ? '<button id="viaAudio" class="nr-bottone">Elimina solo l\'audio</button>' : ''}<button class="nr-bottone grave" id="viaTutto" ${r.stato === 'lavoro' ? 'disabled' : ''}>Elimina tutto</button></div></section>`;
  $('#titolo').onchange = (e) => fai(null, async () => { r = await diR('PATCH', '', { titolo: e.target.value.replace(/\s+/g, ' ') }); e.target.value = r.titolo; });
  $('#titolo').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }; // va a capo da solo, ma resta una riga
  $('#viaTutto').onclick = (e) => {
    if (confirm('Eliminare definitivamente audio, trascrizione e note?')) fai(e.target, async () => { chiudiAudio(); await diR('DELETE'); await casa(); });
  };
  $('#viaAudio')?.addEventListener('click', (e) => {
    if (confirm('Eliminare definitivamente l\'audio? Trascrizione e note restano, ma non potrai più riascoltare né ricalcolare gli speaker.')) fai(e.target, async () => { chiudiAudio(); r = await diR('DELETE', '/audio'); mostra(); });
  });
  $('#trascrivi')?.addEventListener('click', (e) => {
    if (r.battute && !confirm('Il testo e gli speaker verranno sostituiti. Le note restano, agganciate allo stesso momento. Continuare?')) return;
    fai(e.target, async () => { await salvataggio; r = await diR('POST', '/trascrivi', { motore: motoreScelto() }); mostra(); });
  });
  if (r.stato === 'lavoro') segui();
  if (r.stato === 'pronta') collega();
}
const avanzamento = () => `<section><h2 id="fase"></h2><div class="barra"><i></i></div><p id="percento"></p>
  <p class="nr-tenue">${r.lavoro?.motore === 'accurata' ? 'In modalità accurata può durare quasi quanto la riunione.' : 'Di solito bastano pochi minuti per ogni ora di riunione.'} Puoi tornare alla pagina iniziale, ma non chiudere il programma.</p></section>`;
const daTrascrivere = () => `<section><h2>Da trascrivere</h2>${r.lavoro?.errore ? `<p class="nr-messaggio errore">${esc(r.lavoro.errore)}</p>` : ''}
  ${r.audio ? `<p class="nr-tenue">La registrazione è salvata.</p>${sceltaMotore()}<button id="trascrivi" class="nr-bottone primario">Trascrivi</button>` : '<p class="nr-tenue">La registrazione è vuota.</p>'}</section>`;

/** Aggiorna solo la barra, così il titolo si può modificare durante il lavoro. */
function segui() {
  const { fase, avanzamento: a } = r.lavoro;
  $('#fase').textContent = FASI[fase] || fase;
  $('.barra i').style.transform = `scaleX(${a})`;
  $('#percento').textContent = `${Math.round(a * 100)}%`;
  const { id } = r;
  attesa = setTimeout(async () => {
    try {
      const x = await api('GET', `riunioni/${id}`);
      if (r?.id !== id) return;
      r = x;
      if (r.stato === 'lavoro') segui(); else mostra();
    } catch (e) { avvisa(e.message); if (r?.id === id) attesa = setTimeout(segui, 3000); }
  }, 1500);
}

function trascrizione() {
  const tempi = new Map();
  for (const b of r.battute) tempi.set(b.voce, (tempi.get(b.voce) || 0) + b.fine - b.inizio);
  const voci = [...tempi.keys()].sort((a, b) => a - b);
  const uniti = (v) => Object.entries(r.unioni).filter(([, u]) => u === v).map(([x]) => x);
  return `
    ${r.lavoro?.errore ? `<p class="nr-messaggio errore">La nuova trascrizione non è riuscita, resta la precedente. ${esc(r.lavoro.errore)}</p>` : ''}
    <section><div class="riga"><button class="nr-bottone primario" data-esporta="word">Esporta in Word</button><button class="nr-bottone" data-esporta="testo">Esporta come testo</button></div>
      <label class="nr-campo">Note generali<small>Compaiono all'inizio del documento esportato.</small><textarea id="generali" rows="4">${esc(r.noteGenerali)}</textarea></label></section>
    <section><h2>${voci.length === 1 ? 'Un solo speaker' : `${voci.length} speaker`}</h2>
      ${r.raggruppabile ? `<p class="nr-tenue">Se il numero non torna, indica quante persone hanno parlato: il testo e le note non cambiano.</p>
      <form class="riga" id="ricalcola"><label class="nr-campo">Persone<input type="number" id="quante" min="1" max="60" value="${r.voci || ''}" placeholder="auto"></label><button class="nr-bottone">Ricalcola</button></form>` : ''}
      ${voci.map((v) => `<div class="speaker" data-voce="${v}"><div><b>Speaker ${v}</b><small>${aParole(tempi.get(v))}${uniti(v).length ? `, comprende ${uniti(v).join(', ')}` : ''}</small></div>
        ${r.ascolto ? '<button class="nr-bottone" data-esempio>Ascolta</button>' : '<span></span>'}
        ${uniti(v).length ? '<button class="nr-bottone" data-separa>Separa</button>' : voci.length > 1 ? `<span class="nr-campo"><select aria-label="Unisci Speaker ${v}"><option value="">È la stessa persona di...</option>${voci.filter((x) => x !== v).map((x) => `<option value="${x}">Speaker ${x}</option>`).join('')}</select></span>` : ''}</div>`).join('')}</section>
    <section><h2>Trascrizione</h2>${r.battute.some((b) => b.incerta) ? '<p class="nr-tenue">(?) indica un intervento breve o poco chiaro, attribuito allo speaker più simile.</p>' : ''}
      ${r.battute.map((b, i) => `<div class="battuta" data-i="${i}"><div class="chi"><b>Speaker ${b.voce}${b.incerta ? ' (?)' : ''}</b>
        ${r.ascolto ? `<button class="nr-bottone lieve" data-ascolta aria-label="Ascolta da ${orario(b.inizio)}">${orario(b.inizio)}</button>` : `<small>${orario(b.inizio)}</small>`}</div>
        <p>${esc(b.testo)}</p><button class="nr-bottone lieve" data-nota ${b.nota ? 'hidden' : ''}>Nota</button>
        <label class="nr-campo" ${b.nota ? '' : 'hidden'}>Nota<textarea>${esc(b.nota)}</textarea></label></div>`).join('')}</section>
    ${r.audio ? `<section><h2>Ripeti la trascrizione</h2><p class="nr-tenue">Questo testo è in modalità ${MOTORI[r.motore || 'accurata'].toLowerCase()}. Se contiene molti errori, prova l'altra.</p>${sceltaMotore()}<button id="trascrivi" class="nr-bottone">Ripeti</button></section>` : ''}`;
}
/** Ridisegna senza perdere il punto in cui si stava leggendo. */
function aggiorna(nuova) { const y = scrollY; r = nuova; mostra(); scrollTo(0, y); }

function collega() {
  $('#generali').onchange = (e) => { salvataggio = fai(null, async () => { r = await diR('PATCH', '', { noteGenerali: e.target.value }); }); };
  $$('[data-esporta]').forEach((b) => { b.onclick = () => fai(b, async () => { await salvataggio; location.href = `/api/riunioni/${r.id}/${b.dataset.esporta}`; }); });
  $('#ricalcola')?.addEventListener('submit', (e) => {
    e.preventDefault();
    fai(e.submitter, async () => aggiorna(await diR('POST', '/voci', { quante: Number($('#quante').value) || 0 })), 'Ricalcolo...');
  });
  $$('.speaker').forEach((d) => {
    const voce = Number(d.dataset.voce);
    let n = 0;
    $('[data-esempio]', d)?.addEventListener('click', () => { // le frasi più lunghe sono le più riconoscibili
      const esempi = r.battute.filter((b) => b.voce === voce).sort((a, b) => (b.fine - b.inizio) - (a.fine - a.inizio)).slice(0, 4);
      const b = esempi[n++ % esempi.length];
      ascolta(b.inizio, Math.min(b.fine, b.inizio + 10));
    });
    $('select', d)?.addEventListener('change', (e) => fai(null, async () => aggiorna(await diR('PATCH', '/speaker', { voce, con: Number(e.target.value) }))));
    $('[data-separa]', d)?.addEventListener('click', (e) => fai(e.target, async () => aggiorna(await diR('PATCH', '/speaker', { voce }))));
  });
  $$('.battuta').forEach((d) => {
    const b = r.battute[d.dataset.i];
    const nota = $('textarea', d);
    const campo = nota.parentElement;
    const apri = $('[data-nota]', d);
    $('[data-ascolta]', d)?.addEventListener('click', () => ascolta(b.inizio, b.fine));
    apri.onclick = () => { campo.hidden = false; apri.hidden = true; nota.focus(); };
    nota.onchange = () => { salvataggio = fai(null, async () => { r = await diR('PATCH', '/nota', { inizio: b.inizio, testo: nota.value }); }); };
    nota.onblur = () => { if (!nota.value.trim()) { campo.hidden = true; apri.hidden = false; } };
  });
}

/* ---------- ascolto ---------- */
let fineAscolto = 0;
function ascolta(da, a) {
  const src = `/api/riunioni/${r.id}/audio`;
  if (!lettore.src.endsWith(src)) lettore.src = src;
  if (!lettore.paused && fineAscolto === a) return lettore.pause();
  fineAscolto = a;
  lettore.currentTime = da;
  return lettore.play().catch(() => avvisa('Audio non disponibile.'));
}
function chiudiAudio() { lettore.removeAttribute('src'); lettore.load(); } // altrimenti Windows non lascia eliminare il file
lettore.ontimeupdate = () => { if (lettore.currentTime >= fineAscolto + 0.2) lettore.pause(); };

casa().catch((e) => avvisa(e.message));
