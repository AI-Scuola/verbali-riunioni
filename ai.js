// Passaggio all'AI esterna. Da qui transita solo testo già pseudonimizzato.
import fs from 'node:fs';

const BASE = process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta';

export function leggiSkill(file) {
  return fs.readFileSync(file, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
}

export function richiesta({ tipo, odg, testo }) {
  return [`Tipo di riunione: ${tipo}`, odg?.trim() ? `Ordine del giorno:\n${odg.trim()}` : 'Ordine del giorno: non fornito',
    `Trascrizione:\n<trascrizione>\n${testo.trim()}\n</trascrizione>`].join('\n\n');
}

async function chiama(percorso, chiave, corpo) {
  let r;
  try {
    r = await fetch(`${BASE}/${percorso}`, {
      method: corpo ? 'POST' : 'GET',
      headers: { 'x-goog-api-key': chiave, 'content-type': 'application/json' },
      body: corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(5 * 60_000),
    });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Gemini non ha risposto entro 5 minuti.' : 'Gemini non è raggiungibile: controlla la connessione.');
  }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if (r.status === 429) throw new Error('Limite di utilizzo di Gemini raggiunto: riprova più tardi.');
  throw new Error(`Gemini ha rifiutato la richiesta (${r.status}): ${j.error?.message || 'nessun dettaglio'}`);
}

export async function modelli(chiave) {
  const j = await chiama('models?pageSize=200', chiave);
  return (j.models || []).filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name.replace('models/', '')).filter((n) => n.startsWith('gemini'));
}

export async function gemini({ chiave, modello, istruzioni, messaggio }) {
  if (!/^[\w.-]+$/.test(modello)) throw new Error('Nome del modello non valido.');
  const j = await chiama(`models/${modello}:generateContent`, chiave, {
    systemInstruction: { parts: [{ text: istruzioni }] },
    contents: [{ role: 'user', parts: [{ text: messaggio }] }],
  });
  const c = j.candidates?.[0];
  const testo = (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  if (!testo) throw new Error(`Gemini non ha prodotto testo (${j.promptFeedback?.blockReason || c?.finishReason || 'motivo non indicato'}).`);
  return { testo, troncato: c.finishReason === 'MAX_TOKENS' };
}
