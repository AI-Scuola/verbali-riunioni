// Compone il verbale finale in Word: intestazione e firme dai dati locali, corpo dal Markdown.
import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

const LARGHEZZA = 9638; // area utile di un A4 con margini di 2 cm, in ventesimi di punto

function righe(testo) { // **grassetto** e *corsivo*
  return testo.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((p) => {
    if (/^\*\*.+\*\*$/.test(p)) return new TextRun({ text: p.slice(2, -2), bold: true });
    if (/^\*.+\*$/.test(p)) return new TextRun({ text: p.slice(1, -1), italics: true });
    return new TextRun(p);
  });
}

function tabella(linee) {
  const celle = linee.map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
    .filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
  const n = Math.max(1, ...celle.map((r) => r.length));
  const largh = Math.floor(LARGHEZZA / n);
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: Array(n).fill(largh),
    rows: celle.map((r, i) => new TableRow({
      tableHeader: i === 0,
      cantSplit: true,
      children: Array.from({ length: n }, (_, k) => new TableCell({
        width: { size: largh, type: WidthType.DXA },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: [new Paragraph({ children: i ? righe(r[k] || '') : [new TextRun({ text: r[k] || '', bold: true })] })],
      })),
    })),
  });
}

function corpo(md) {
  const out = [];
  const linee = md.replace(/\r/g, '').split('\n');
  let elenco = 0;
  let inElenco = false;
  for (let i = 0; i < linee.length; i++) {
    const l = linee[i];
    if (!l.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(l)) continue;
    if (/^\s*\|/.test(l)) {
      const t = [];
      while (i < linee.length && /^\s*\|/.test(linee[i])) t.push(linee[i++]);
      i--;
      out.push(tabella(t), new Paragraph(''));
      continue;
    }
    const num = l.match(/^\s*\d+[.)]\s+(.*)/);
    const titolo = l.match(/^(#{1,6})\s+(.*)/);
    const punto = l.match(/^(\s*)[-*•]\s+(.*)/);
    if (!num) inElenco = false;
    if (titolo) {
      out.push(new Paragraph({ heading: titolo[1].length > 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1, children: righe(titolo[2].replace(/\*\*/g, '')) }));
    } else if (punto) {
      out.push(new Paragraph({ numbering: { reference: 'punti', level: punto[1].length > 1 ? 1 : 0 }, children: righe(punto[2]) }));
    } else if (num) {
      if (!inElenco) { elenco++; inElenco = true; }
      out.push(new Paragraph({ numbering: { reference: 'numeri', level: 0, instance: elenco }, children: righe(num[1]) }));
    } else {
      out.push(new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: righe(l.trim()) }));
    }
  }
  return out;
}

const dataLunga = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '________');
const elencoNomi = (t) => t.trim().replace(/\s*\r?\n\s*/g, ', ');

export function creaWord(r) {
  const P = (t, o = {}) => new Paragraph({ children: righe(t), ...o });
  const centro = { alignment: AlignmentType.CENTER };
  const punti = (r.odg || '').split(/\r?\n/).map((s) => s.trim().replace(/^\d+[.)]\s*/, '')).filter(Boolean);
  const apertura = `Il giorno ${dataLunga(r.data)}, alle ore ${r.oraInizio || '____'}${r.luogo ? `, presso ${r.luogo}` : ''}, si riunisce ${r.organo || r.tipo}`;
  const nessuno = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const senzaBordi = { top: nessuno, bottom: nessuno, left: nessuno, right: nessuno };
  const firma = (ruolo, nome) => new TableCell({
    borders: senzaBordi,
    width: { size: LARGHEZZA / 2, type: WidthType.DXA },
    children: [P(ruolo, centro), P(nome || '', { ...centro, spacing: { after: 480 } }), P('______________________', centro)],
  });
  const livello = (level, format, text) => ({
    level, format, text, alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 425 * (level + 1), hanging: 340 } } },
  });
  const chi = [r.presidente && `Presiede ${r.presidente}.`, r.segretario && `Verbalizza ${r.segretario}.`].filter(Boolean).join(' ');

  const doc = new Document({
    creator: r.scuola || '',
    title: r.titolo,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22, language: { value: 'it-IT' } }, paragraph: { spacing: { after: 120, line: 276 } } },
        heading1: { run: { size: 25, bold: true, color: '0F2F45' }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true } },
        heading2: { run: { size: 23, bold: true, color: '0F2F45' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
        title: { run: { size: 34, bold: true, color: '0F2F45' }, paragraph: { spacing: { before: 120, after: 280 }, alignment: AlignmentType.CENTER } },
      },
    },
    numbering: {
      config: [
        { reference: 'punti', levels: [livello(0, LevelFormat.BULLET, '•'), livello(1, LevelFormat.BULLET, '–')] },
        { reference: 'numeri', levels: [livello(0, LevelFormat.DECIMAL, '%1.')] },
      ],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: {
        default: new Footer({ children: [new Paragraph({ ...centro, children: [new TextRun({ size: 18, children: ['Pagina ', PageNumber.CURRENT, ' di ', PageNumber.TOTAL_PAGES] })] })] }),
      },
      children: [
        ...(r.scuola ? [P(r.scuola, centro)] : []),
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(r.titolo || 'Verbale')] }),
        P(punti.length ? `${apertura} per discutere il seguente ordine del giorno:` : `${apertura}.`),
        ...punti.map((t) => P(t, { numbering: { reference: 'numeri', level: 0, instance: 0 } })),
        ...(chi ? [P(chi)] : []),
        ...(r.presenti?.trim() ? [P(`**Presenti:** ${elencoNomi(r.presenti)}`)] : []),
        ...(r.assenti?.trim() ? [P(`**Assenti:** ${elencoNomi(r.assenti)}`)] : []),
        ...corpo(r.verbale || ''),
        P(`La seduta è tolta alle ore ${r.oraFine || '____'}. Letto, approvato e sottoscritto.`, { spacing: { before: 320, after: 480 } }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          columnWidths: [LARGHEZZA / 2, LARGHEZZA / 2],
          borders: { ...senzaBordi, insideHorizontal: nessuno, insideVertical: nessuno },
          rows: [new TableRow({ cantSplit: true, children: [firma('Il segretario', r.segretario), firma('Il presidente', r.presidente)] })],
        }),
      ],
    }],
  });
  return Packer.toBuffer(doc);
}
