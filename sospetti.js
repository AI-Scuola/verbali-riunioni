// Cerca nel testo già pseudonimizzato le parole che potrebbero essere nomi sfuggiti.
// Lo pseudonimizzatore trova solo i nomi che conosce: qui si segnala il resto a chi controlla.
const NOMI = new Set(`alberto alessandra alessandro alessia alessio alice amina andrea angela angelo anita anna antonella antonio arianna aurora beatrice benedetta bianca bruno camilla carla carlo carlotta carmen caterina cecilia chiara christian claudia claudio cristian cristiano cristina daniel daniela daniele dario davide debora denise diego domenico edoardo elena eleonora elia elisa elisabetta emanuele emma enrico erica eva fabio fatima federica federico filippo flavia francesca francesco franco gabriel gabriele gaia giacomo giada gianluca gianni ginevra gioele giorgia giorgio giovanna giovanni giulia giulio giuseppe gloria greta ilaria irene isabella ivan jacopo kevin khadija laura leonardo letizia lisa lorenzo luca lucia luciano ludovica luigi luisa manuel manuela marco margherita maria mariam marianna mario marta martina massimo matilde matteo mattia mauro michela michele mirko mohamed mohammed monica nadia nicola nicole nicolo nicolò niccolò noemi nora omar paola paolo patrizia pietro rachele raffaele rebecca riccardo rita roberta roberto salvatore samuel samuele sara serena sergio silvia simona simone sofia stefania stefano susanna teresa thomas tommaso umberto valentina valeria valerio vanessa veronica vincenzo viola vittoria vittorio yasmine youssef`.split(' '));

// Parole che a scuola hanno spesso la maiuscola ma non identificano una persona.
const NOTE = new Set(`gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre lunedì martedì mercoledì giovedì venerdì sabato domenica natale pasqua italia europa italiano italiana inglese francese tedesco spagnolo latino greco storia geografia matematica fisica chimica scienze informatica religione filosofia arte disegno tecnologia musica diritto economia educazione civica motoria pei pdp glo bes dsa pcto ptof rav pdm invalsi ata dsga dirigente preside vicepreside docente docenti professore professoressa prof coordinatore coordinatrice segretario segretaria collegio consiglio consigli classe istituto scuola ministero usr asl miur mim teams google meet classroom excel word registro voce stu nom cf mail tel pon pnrr fis rsu erasmus aula lim buongiorno buonasera grazie`.split(' '));

// Inizi di frase comuni: qui la maiuscola non dice nulla.
const INIZI = new Set(`a ad al alla alle allora altri anche ancora anzi appunto bene beh c'è chi ci cioè come comunque con così cosa da dal dalla dato davvero del della dei dobbiamo dopo dove due e è ecco ed era essendo esatto forse fra già gli ha hanno ho i il in infatti inoltre intanto invece io l la le lei li lo loro lui ma magari me mi nel nella nessuno no noi non nostro o oggi ogni ok okay oltre oppure ora per perché perciò perfetto però poi posso possiamo prima propongo può purtroppo qualcuno quale quando quanto questa queste questi questo quella quelle quelli quello quindi ragazzi se secondo sempre senza si sì siamo sono sta stiamo su sulla tra tre tutta tutte tutti tutto un una uno va vediamo vi vorrei ieri domani stamattina stasera adesso finora finalmente spesso talvolta qui lì là nonostante malgrado pure purché poiché siccome mentre finché appena riguardo rispetto verso circa solo soltanto proprio abbiamo avete era erano è' sarebbe sarà saranno potremmo potrebbe dovrebbe dovremmo bisogna serve credo penso direi secondo`.split(' '));

const CODICE = /(?:STU|NOM|CF|MAIL|TEL)-[A-Z0-9]{6}/g;

function distanza1(a, b) { // vero se differiscono per un solo inserimento, taglio o scambio di lettera
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let x = a.length - 1, y = b.length - 1;
  while (x >= i && y >= i && a[x] === b[y]) { x--; y--; }
  return x - i < 1 && y - i < 1;
}
const semplice = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ'’]/g, '');

export function trovaSospetti(testo, nomiNoti = [], ignorati = []) {
  const ign = new Set(ignorati.map((s) => s.toLowerCase()));
  const pulito = testo.replace(CODICE, (c) => '#'.repeat(c.length));
  const minuscole = new Set(pulito.match(/(?<![\p{L}])\p{Ll}[\p{Ll}'’]+/gu) || []);
  const noti = nomiNoti.map((n) => [n, semplice(n)]);
  const trovati = new Map();
  const re = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}]*(?:['’]\p{L}+)?(?:[ ](?:(?:de|di|del|della|la|lo)[ ])?\p{Lu}[\p{L}]+(?:['’]\p{L}+)?)*/gu;
  for (const m of pulito.matchAll(re)) {
    const prima = pulito.slice(Math.max(0, m.index - 3), m.index);
    let inizio = m.index === 0 || /(?:^|[.!?:…\n])["«“(]?\s*$/.test(prima);
    let parole = m[0].split(' ');
    // "Ieri Verdi ha detto": si toglie solo la parola che apre la frase
    while (parole.length && (NOTE.has(parole[0].toLowerCase()) || (inizio && INIZI.has(parole[0].toLowerCase())))) { parole.shift(); inizio = false; }
    while (parole.length && NOTE.has(parole.at(-1).toLowerCase())) parole.pop();
    if (!parole.length) continue;
    const p = parole.join(' ');
    const k = p.toLowerCase();
    if (p.length < 3 || ign.has(k)) continue;
    const nomeComune = parole.some((w) => NOMI.has(w.toLowerCase()));
    const simile = parole.length === 1 && p.length >= 5
      ? noti.find(([, s]) => s.length >= 5 && s !== semplice(p) && distanza1(s, semplice(p)))?.[0] : undefined;
    const probabile = nomeComune || !!simile || parole.length > 1 || !inizio;
    if (!probabile && (INIZI.has(k) || minuscole.has(k))) continue;
    const v = trovati.get(k) || { parola: p, volte: 0, probabile: false, contesto: '' };
    v.volte++;
    if (probabile && !v.probabile) { v.probabile = true; v.contesto = ''; }
    if (simile) v.simile = simile;
    v.contesto ||= testo.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ').trim();
    trovati.set(k, v);
  }
  return [...trovati.values()].sort((a, b) => b.probabile - a.probabile || b.volte - a.volte);
}
