// Collega lo pseudonimizzatore esistente (Anonimizzatore_Studenti.html) senza modificarlo:
// ne carica il motore e lo usa fuori dal browser. Stessa password = stessi codici, e
// l'archivio ha lo stesso formato del suo "backup cifrato", quindi si scambia nei due sensi.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const INIZIO = /<script>\s*"use strict";/;
const FINE = 'const $=id=>document.getElementById(id);'; // qui comincia l'interfaccia
const APP = 'anonimizzatore-studenti';

export function caricaMotore(file) {
  const html = fs.readFileSync(file, 'utf8');
  const da = html.search(INIZIO);
  const a = html.indexOf(FINE, da);
  if (da < 0 || a < 0) throw new Error('Versione dello pseudonimizzatore non riconosciuta.');
  const motore = html.slice(html.indexOf('"use strict"', da), a);
  return vm.runInThisContext(`(function(){${motore}
    return {
      deriveKeys, encryptVault, decryptVault, emptyVault, personCode, csvRoster, transformText, residualCheck, reindex,
      apri(k,v){K1=k.k1;AESK=k.aes;VID=k.vid;vault=v;reindex();permCache.clear();},
      chiudi(){K1=AESK=VID=vault=idx=matchers=null;permCache.clear();},
      opzioni(o){OPT=o;resetStats();}, conteggi(){return ST;},
      get vault(){return vault;}, get vid(){return VID;}
    };})()`, { filename: 'pseudonimizzatore' });
}

export class Pseudonimi {
  constructor(fileMotore, cartella) {
    this.m = caricaMotore(fileMotore);
    this.cartella = cartella;
    fs.mkdirSync(cartella, { recursive: true });
  }

  get aperto() { return !!this.m.vault; }
  get persone() { return this.aperto ? Object.keys(this.m.vault.persons).length : 0; }
  #file(vid) { return path.join(this.cartella, `${vid}.json`); }
  #serveAperto() { if (!this.aperto) throw Object.assign(new Error('Archivio bloccato: inserisci la password.'), { status: 423 }); }

  /** Ritorna false se per questa password non c'è un archivio e `crea` non è attivo. */
  async sblocca(password, crea = false) {
    const k = await this.m.deriveKeys(password);
    const f = this.#file(k.vid);
    if (fs.existsSync(f)) {
      this.m.apri(k, await this.m.decryptVault(JSON.parse(fs.readFileSync(f, 'utf8')), k.aes, k.vid));
      return true;
    }
    if (!crea) return false;
    if (password.length < 8) throw new Error('Usa una password di almeno 8 caratteri.');
    this.m.apri(k, this.m.emptyVault());
    await this.salva();
    return true;
  }

  blocca() { this.m.chiudi(); }

  async backup() {
    this.#serveAperto();
    return { app: APP, v: 1, id: this.m.vid, exported: new Date().toISOString(), ...await this.m.encryptVault(this.m.vault) };
  }

  async salva() {
    const f = this.#file(this.m.vid);
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(await this.backup()));
    fs.renameSync(`${f}.tmp`, f); // mai un archivio scritto a metà
  }

  /** Importa il backup esportato dallo pseudonimizzatore; se l'archivio è aperto lo unisce. */
  async importa(j) {
    if (j?.app !== APP || !/^[0-9a-f]{24}$/.test(j.id) || !j.iv || !j.ct) throw new Error('Il file non è un backup dello pseudonimizzatore.');
    if (!this.aperto) {
      if (fs.existsSync(this.#file(j.id))) throw new Error('Questo archivio esiste già: accedi con la sua password e poi importa il backup per unirlo.');
      fs.writeFileSync(this.#file(j.id), JSON.stringify(j));
      return null;
    }
    if (j.id !== this.m.vid) throw new Error('Il backup è stato creato con una password diversa.');
    const altro = await this.m.decryptVault(j);
    const v = this.m.vault;
    let nuove = 0;
    for (const t of ['persons', 'tokens', 'items']) {
      for (const [c, x] of Object.entries(altro[t] || {})) {
        if (!v.persons[c] && !v.tokens[c] && !v.items[c]) { v[t][c] = x; nuove++; }
      }
    }
    this.m.reindex();
    await this.salva();
    return nuove;
  }

  /** Nomi uno per riga: "Cognome;Nome", "Cognome<Tab>Nome" (incollato da Excel) o "Nome Cognome". */
  async aggiungiNomi(righe) {
    this.#serveAperto();
    let n = 0;
    for (const r of leggiNomi(righe)) { this.m.personCode(r); n++; }
    if (n) await this.salva();
    return n;
  }

  async pseudonimizza(testo, { date = true } = {}) {
    this.#serveAperto();
    this.m.opzioni({ dates: date, lone: true, cf: true, email: true, phone: true });
    const out = this.m.transformText(testo, 'anon');
    const s = this.m.conteggi();
    await this.salva();
    return { testo: out, conteggi: { nomi: s.names + s.lone, date: s.dates, contatti: s.cf + s.email + s.phone } };
  }

  ripristina(testo, { date = true } = {}) {
    this.#serveAperto();
    this.m.opzioni({ restoreDates: date });
    const out = this.m.transformText(testo, 'deanon');
    const s = this.m.conteggi();
    const rotti = out.match(/(?<![\p{L}\p{N}])(?:STU|NOM|CF|MAIL|TEL)[-‐‑–—_][A-Z0-9]{3,8}(?![\p{L}\p{N}])/gu) || [];
    return { testo: out, ripristinati: s.restored, sconosciuti: [...new Set([...s.unknown, ...rotti])] };
  }

  /** Singole parole dei nomi in archivio, per riconoscere quelli trascritti male. */
  paroleNomi() {
    this.#serveAperto();
    const out = new Set();
    for (const p of Object.values(this.m.vault.persons)) {
      for (const t of (p.display || '').split(/\s+/)) if (t.length >= 4) out.add(t);
    }
    return [...out];
  }

  /** Cifra un segreto (la chiave API) con la stessa chiave dell'archivio. */
  cifra(o) { this.#serveAperto(); return this.m.encryptVault(o); }
  decifra(r) { this.#serveAperto(); return this.m.decryptVault(r); }
}

const TITOLI = /(?<![\p{L}])(?:prof|dott|dr|sig|ing|avv|arch)(?:\.?ssa|\.?ra)?(?:\.|(?=\s))|(?<![\p{L}])(?:professore|professoressa|dottore|dottoressa|signora?)(?=\s)|\([^)]*\)/giu;

export function leggiNomi(righe) {
  return String(righe || '').split(/\r?\n/).flatMap((riga) => {
    const l = riga.replace(TITOLI, ' ').replace(/ +/g, ' ').trim();
    const p = l.split(/[;\t]/).map((s) => s.trim()).filter(Boolean);
    if (p.length > 1) return [{ last: p[0], first: p.slice(1).join(' ') }];
    const v = l.split(',').map((s) => s.trim()).filter(Boolean);
    // "Rossi Mario, Bianchi Anna" sono due persone; "Rossi, Mario" una sola
    if (v.length === 2 && v.every((s) => !s.includes(' '))) return [{ last: v[0], first: v[1] }];
    return v.map((full) => ({ full }));
  });
}
