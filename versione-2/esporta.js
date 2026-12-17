// Trascrizione con speaker e note, per la pagina e per i file Word e testo.
import fs from 'node:fs';
import { AlignmentType, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, TextRun } from 'docx';

/** Posizione della frase in corso a un dato momento. Il margine serve quando si ripete la trascrizione: gli inizi cambiano di poco. */
export function fraseA(battute, t) {
  const esatta = battute.findIndex((x) => x.inizio === t);
  return esatta >= 0 ? esatta : Math.max(0, battute.findLastIndex((x) => x.inizio <= t + 0.5));
}

/** Applica le unioni fra speaker e aggancia ogni nota alla frase in corso in quel momento. */
export function componi(r) {
  const fuori = r.battute.map((b) => ({ ...b, voce: r.unioni?.[b.voce] || b.voce, nota: '' }));
  for (const n of [...(r.note || [])].sort((a, b) => a.t - b.t)) {
    const b = fuori[fraseA(fuori, n.t)];
    if (b) b.nota += (b.nota ? '\n' : '') + n.testo;
  }
  return fuori;
}

export const orario = (s) => [s / 3600, (s % 3600) / 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
const chi = (b) => `Speaker ${b.voce}${b.incerta ? ' (?)' : ''}`;
const LEGENDA = '(?) indica un intervento breve o poco chiaro, attribuito allo speaker più simile.';

export function creaTesto(r) {
  const battute = componi(r);
  const blocchi = [r.titolo, `Durata: ${orario(r.durata)}`];
  if (battute.some((b) => b.incerta)) blocchi.push(LEGENDA);
  if (r.noteGenerali?.trim()) blocchi.push(`NOTE\n${r.noteGenerali.trim()}`);
  for (const b of battute) blocchi.push(`[${orario(b.inizio)}] ${chi(b)}: ${b.testo}${b.nota ? `\n  Nota: ${b.nota.replace(/\n/g, '\n  ')}` : ''}`);
  // il segno iniziale (BOM) fa riconoscere le lettere accentate anche ai programmi Windows meno recenti
  return `﻿${blocchi.join('\n\n').replace(/\r?\n/g, '\r\n')}\r\n`;
}

// Immagine coordinata, "Documenti Word e PDF": valori di public/immagine-coordinata/stile.css
const PETROLIO = '105D71';
const TESTO = '17324D';
const TENUE = '455B71';
const LOGO = fs.readFileSync(new URL('./public/immagine-coordinata/logo/logo.png', import.meta.url));
const ALTO = (15 / 25.4) * 96; // 15 mm, in pixel
const logo = () => new ImageRun({
  type: 'png',
  data: LOGO,
  transformation: { width: Math.round((ALTO * LOGO.readUInt32BE(16)) / LOGO.readUInt32BE(20)), height: Math.round(ALTO) }, // proporzioni dall'intestazione del PNG
  altText: { name: 'Logo', title: 'Logo', description: 'Liceo Norberto Rosa' },
});

export function creaWord(r) {
  const battute = componi(r);
  const righe = (t, stile = {}) => t.split(/\r?\n/).map((text, i) => new TextRun({ text, break: i ? 1 : 0, ...stile }));
  const P = (children, o = {}) => new Paragraph({ children, ...o });
  return Packer.toBuffer(new Document({
    title: r.titolo,
    creator: '',
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22, color: TESTO, language: { value: 'it-IT' } }, paragraph: { spacing: { after: 140, line: 276 } } },
        title: { run: { font: 'Century Gothic', size: 32, bold: true, color: PETROLIO }, paragraph: { spacing: { after: 80 } } },
        heading1: { run: { font: 'Century Gothic', size: 26, bold: true, color: PETROLIO }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true } },
      },
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: { default: new Footer({ children: [P([new TextRun({ size: 18, children: ['Pagina ', PageNumber.CURRENT, ' di ', PageNumber.TOTAL_PAGES] })], { alignment: AlignmentType.CENTER })] }) },
      children: [
        P([logo()], { spacing: { after: 240 } }),
        P(righe(r.titolo), { heading: HeadingLevel.TITLE }),
        P(righe(`Durata: ${orario(r.durata)}${battute.some((b) => b.incerta) ? `\n${LEGENDA}` : ''}`, { color: TENUE })),
        ...(r.noteGenerali?.trim() ? [P(righe('Note'), { heading: HeadingLevel.HEADING_1 }), P(righe(r.noteGenerali.trim()))] : []),
        P(righe('Trascrizione'), { heading: HeadingLevel.HEADING_1 }),
        ...battute.flatMap((b) => [
          P([new TextRun({ text: `${chi(b)}  `, bold: true }), new TextRun({ text: orario(b.inizio), color: TENUE, size: 18 }), ...righe(`\n${b.testo}`)]),
          ...(b.nota ? [P([new TextRun({ text: 'Nota: ', bold: true, italics: true }), ...righe(b.nota, { italics: true })], { indent: { left: 425 } })] : []),
        ]),
      ],
    }],
  }));
}
