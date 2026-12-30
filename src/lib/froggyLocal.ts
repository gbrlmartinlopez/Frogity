// Froggy's answers, made on the phone from the text itself: the sentences that carry a book, what it says about a question, its hard
// words from the dictionary, cards and a quiz. Nothing is sent anywhere, it works without a connection and it cannot be busy. It
// quotes; it does not make sentences up, so what it says is always in the book (and it says so when it is not).
import { commonness, isDictLang } from './dicts';
import { define } from './lookup';
import { detectLanguage } from './tts';
import { getLang } from './i18n';

export interface Quiz {
  items: { s: string; answer: string; options: string[] }[];
  at: number;
  right: number;
}
export interface LocalAnswer {
  text: string;
  sources: string[];
  quiz?: Quiz;
}

const L = () => ({ en: 0, es: 1, fr: 2 })[getLang()] ?? 0;
const T: Record<string, [string, string, string]> = {
  sum: ['In its own words:', 'En sus propias palabras:', 'Avec ses propres mots :'],
  ideas: ['What it comes back to most:', 'Lo que más se repite:', 'Ce qui revient le plus :'],
  ideasMore: ['The sentences that carry it:', 'Las frases que lo sostienen:', 'Les phrases qui le portent :'],
  simple: ['Its plainest sentences on the subject:', 'Sus frases más claras sobre el tema:', 'Ses phrases les plus claires sur le sujet :'],
  words: ['Words worth knowing here:', 'Palabras que conviene conocer aquí:', 'Des mots à connaître ici :'],
  noWords: ['No hard words here that I can explain with the dictionaries on this phone.', 'Aquí no hay palabras difíciles que pueda explicar con los diccionarios de este móvil.', 'Aucun mot difficile ici que je puisse expliquer avec les dictionnaires de ce téléphone.'],
  start: ['It begins', 'Empieza', 'Au début'],
  mid: ['It goes on', 'Continúa', 'Ensuite'],
  end: ['It arrives at', 'Llega a', 'Il en arrive à'],
  doubt: ['I will not argue for you, but here is where the text itself hesitates or turns:', 'No discutiré por ti, pero aquí es donde el propio texto duda o da un giro:', 'Je ne débattrai pas à ta place, mais voici où le texte lui-même hésite ou change de cap :'],
  noDoubt: ['The text never says “but” to itself. That is worth asking about: what does it leave out?', 'El texto nunca se lleva la contraria. Eso ya es una buena pregunta: ¿qué deja fuera?', 'Le texte ne se contredit jamais. C’est déjà une bonne question : que laisse-t-il de côté ?'],
  think: ['Three things to think about:', 'Tres cosas en las que pensar:', 'Trois choses à méditer :'],
  t1: ['Why does **{a}** matter so much here? What would be left without it?', '¿Por qué importa tanto **{a}** aquí? ¿Qué quedaría sin ello?', 'Pourquoi **{a}** compte-t-il autant ici ? Que resterait-il sans cela ?'],
  t2: ['How are **{a}** and **{b}** connected, and does the text show it or only say it?', '¿Cómo se relacionan **{a}** y **{b}**? ¿El texto lo muestra o solo lo dice?', 'Quel lien entre **{a}** et **{b}** ? Le texte le montre-t-il ou l’affirme-t-il ?'],
  t3: ['Do you agree with this, and why?', '¿Estás de acuerdo con esto? ¿Por qué?', 'Es-tu d’accord avec ceci, et pourquoi ?'],
  found: ['Here is what the text says:', 'Esto es lo que dice el texto:', 'Voici ce que dit le texte :'],
  maybe: ['Not said in so many words. The closest I found:', 'No lo dice exactamente. Lo más parecido que he encontrado:', 'Ce n’est pas dit tel quel. Ce que j’ai trouvé de plus proche :'],
  none: ['I could not find that in this text. Try a word or a name that appears in it.', 'No he encontrado eso en este texto. Prueba con una palabra o un nombre que aparezca en él.', 'Je n’ai pas trouvé cela dans ce texte. Essaie un mot ou un nom qui y figure.'],
  empty: ['There is no text here I can read yet.', 'Aquí todavía no hay texto que pueda leer.', 'Il n’y a pas encore de texte que je puisse lire ici.'],
  fill: ['Fill the gap:', 'Completa el hueco:', 'Complète le trou :'],
  yes: ['Right!', '¡Correcto!', 'Exact !'],
  no: ['Not quite. It was', 'Casi. Era', 'Pas tout à fait. C’était'],
  done: ['That is all three:', 'Ya están las tres:', 'Et voilà les trois :'],
  outOf: ['of', 'de', 'sur'],
  where: ['Elsewhere the text also says:', 'En otro lugar el texto también dice:', 'Ailleurs, le texte dit aussi :'],
  about: ['This passage is about', 'Este pasaje trata de', 'Ce passage parle de'],
  next: ['To go further, look for more on:', 'Para seguir, busca más sobre:', 'Pour aller plus loin, cherche du côté de :'],
  ahead: ['What the text says about what may come:', 'Lo que dice el texto sobre lo que puede venir:', 'Ce que dit le texte sur la suite :'],
  sides: ['Who says what in the text:', 'Quién dice qué en el texto:', 'Qui dit quoi dans le texte :'],
  noTr: ['I cannot translate whole sentences on the phone. These are its words, one by one:', 'No puedo traducir frases enteras en el móvil. Estas son sus palabras, una a una:', 'Je ne peux pas traduire de phrases entières sur le téléphone. Voici ses mots, un par un :'],
};
const t = (k: string) => T[k][L()];

const STOP = new Set(
  ('the a an and or of to in on for with is are was were be been it this that these those as at by from into about what which who whom how why when where does do did can could should would you your i we they he she his her their our not no yes but if so than then there here also very just more most some any all each other such only own same too will may might must shall have has had having its him them me my us upon out up down over again one said say says went come came like now still even much many well however never ever always often perhaps yes till until yet though because while again another both few less least himself herself itself themselves myself yourself something nothing anything everything thing things asked replied told tell shall let got get make made know knew think thought see saw look looked quite rather enough every cannot ' +
    'el la los las un una unos unas de del al y o u en con por para como que se su sus es son fue ser esta este esto estos estas eso ese esa pero mas más muy ya no si sí lo le les me te nos qué cuál cuáles cómo cuándo dónde quién era eran había han ha hay sin sobre entre cuando donde también porque todo todos toda todas otro otra otros ella ellos él yo tú usted mi mis tu tus nada algo así dijo vuestra vuestro vuestras vuestros quien quienes aquel aquella desde hasta cada estaba tenía don doña respondió dije aunque pues tan tanto allí aquí ahora luego entonces después antes siempre nunca mismo misma ser estar haber hacer hace hizo puede podía cosa cosas dicho porque donde mucho mucha muchos poco tal cual ' +
    'le la les des du un une et ou en dans sur avec pour par que qui est sont était être ce cette ces mais plus très ne pas se sa ses son leur leurs nous vous il elle ils elles quoi comment pourquoi quand où au aux on lui tout tous toute toutes avait ont été sans comme si dit même fait bien alors puis encore toujours jamais rien chose choses peut faire avoir aussi cet moi toi lui-même celui celle répondit demanda ' +
    'der die das und oder ein eine ist sind war nicht mit von zu auf für als auch aber wie was wer wo wann warum im den dem des sich es er sie wir ihr ich noch nur so aus bei nach').split(' '),
);
const fold = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const stem = (w: string) => {
  const f = fold(w);
  return f.replace(/(ations?|aciones|acion|iones|ion|ments?|mente|ings?|ies|ied|ed|es|s)$/u, (m) => (f.length - m.length >= 3 ? '' : m));
};
const words = (s: string) => s.match(/[\p{L}][\p{L}\p{N}'’-]*[\p{L}\p{N}]|[\p{L}\p{N}]{2,}/gu) ?? [];
/** "don’t", "it’s", "l’homme", "Darcy’s": the word itself, or nothing */
const bare = (w: string) => w.replace(/^(?:[ldjmtscn]|qu)['’](?=\p{L}{2})/iu, '').replace(/['’](?:s|t|m|re|ve|ll|d)$/i, (x) => (/^['’]s$/i.test(x) ? '' : '\u0000'));
const content = (s: string) => words(s).map(bare).filter((w) => w.length > 2 && !w.includes('\u0000') && !/^\d+$/.test(w) && !STOP.has(w.toLowerCase())).map(stem);

const NOISE = /©|\bISBN\b|all rights reserved|todos los derechos|tous droits|project gutenberg|https?:|www\.|\.{4,}|_{4,}|@\w+\.|^\s*(?:fig(?:ure|ura)?|table|tabla|tableau)\b[\s.]*\d/i;
const ABBR = /(?:\b(?:Mr|Mrs|Ms|Dr|St|Prof|Sr|Sra|Srta|Dra|Mme|Mlle|vs|etc|cf|al|e\.g|i\.e|p|pp|vol|no|fig|ch|cap|pág|núm|[A-Z]))\.$/;
/** The sentences worth quoting, in order. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\u00ad/g, '').split(/\n{2,}/)) {
    const p = para.replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim();
    if (p.length < 30) continue;
    let cur = '';
    for (const part of p.split(/(?<=[.!?…]["”»’)]?)\s+(?=["“«‘(¿¡—–-]?\s?[\p{Lu}\d])/u)) {
      cur = cur ? cur + ' ' + part : part;
      if (ABBR.test(cur)) continue;
      out.push(cur);
      cur = '';
    }
    if (cur) out.push(cur);
  }
  return out;
}
const quotable = (s: string) => {
  if (s.length < 40 || s.length > 340 || NOISE.test(s)) return false;
  const letters = (s.match(/\p{L}/gu) ?? []).length;
  if (letters / s.length < 0.68 || words(s).length < 7) return false;
  if ((s.match(/\p{Lu}/gu) ?? []).length > letters * 0.3) return false;
  return /[.!?…"”»’)]$/.test(s);
};

interface Doc {
  all: string[];
  ok: number[];
  toks: string[][];
  weight: Map<string, number>;
  /** how a stem is most often written */
  face: Map<string, string>;
  tf: Map<string, number>;
  /** words only ever seen at the start of a sentence: a name, perhaps ("Marta") */
  starts: Set<string>;
}
let last: { key: string; d: Doc } | null = null;
function read(text: string): Doc {
  const key = `${text.length}:${text.slice(0, 80)}:${text.slice(-80)}`;
  if (last?.key === key) return last.d;
  const all = sentencesOf(text);
  const toks = all.map(content);
  const tf = new Map<string, number>();
  const df = new Map<string, number>();
  for (const d of toks) {
    for (const w of d) tf.set(w, (tf.get(w) ?? 0) + 1);
    for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const weight = new Map<string, number>();
  for (const [w, n] of tf) weight.set(w, n < 2 && all.length > 12 ? 0 : Math.log(1 + n) * Math.log(1 + all.length / (df.get(w) ?? 1)));
  const onlyFirst = new Map<string, boolean>();
  const faces = new Map<string, Map<string, number>>();
  for (const s of all)
    for (const w of words(s).map(bare)) {
      if (w.length < 3 || w.includes('\u0000') || STOP.has(w.toLowerCase())) continue;
      const m = faces.get(stem(w)) ?? new Map<string, number>();
      // (a capital only counts when the word is written so in the middle of sentences)
      const f = s.startsWith(w) ? w.toLowerCase() : w;
      m.set(f, (m.get(f) ?? 0) + 1);
      faces.set(stem(w), m);
      onlyFirst.set(stem(w), (onlyFirst.get(stem(w)) ?? true) && s.startsWith(w) && /^\p{Lu}/u.test(w));
    }
  const starts = new Set<string>();
  for (const [k, m] of faces) if (onlyFirst.get(k)) starts.add(k);
  const face = new Map([...faces].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0][0]] as const));
  const d = { all, ok: all.map((_, i) => i).filter((i) => quotable(all[i])), toks, weight, face, tf, starts };
  last = { key, d };
  return d;
}

/** a sentence that leans on the one before ("He did so again.") says little alone */
const LEANS = /^["“«‘]?(?:he|she|it|they|this|that|these|those|but|and|so|then|however|thus|él|ella|ellos|esto|eso|pero|y|así|entonces|sin embargo|il|elle|ils|elles|cela|ceci|mais|et|alors|cependant)\b/i;
const score = (d: Doc, i: number) => {
  const u = [...new Set(d.toks[i])];
  if (u.length < 3) return 0;
  const sum = u.reduce((a, w) => a + (d.weight.get(w) ?? 0), 0);
  const len = d.all[i].length;
  return (sum / Math.pow(u.length, 0.55)) * (LEANS.test(d.all[i]) ? 0.72 : 1) * (len > 240 ? 0.85 : 1) * (/["“«]/.test(d.all[i]) || /\?$/.test(d.all[i]) ? 0.75 : 1);
};
const alike = (a: string[], b: string[]) => {
  const x = new Set(a);
  const n = [...new Set(b)].filter((w) => x.has(w)).length;
  return n / Math.max(1, Math.min(x.size, new Set(b).size));
};
/** The best `n` sentences, spread over the whole text and not repeating each other, in the order they come. */
function carry(d: Doc, n: number, among = d.ok, weigh = (i: number) => score(d, i)): number[] {
  const out: number[] = [];
  const parts = Math.min(n, Math.max(1, among.length));
  for (let k = 0; k < parts; k++) {
    const part = among.slice(Math.floor((k * among.length) / parts), Math.floor(((k + 1) * among.length) / parts));
    const best = part.map((i) => ({ i, s: weigh(i) })).sort((a, b) => b.s - a.s).find((x) => out.every((o) => alike(d.toks[o], d.toks[x.i]) < 0.6));
    if (best && best.s > 0) out.push(best.i);
  }
  return out.sort((a, b) => a - b);
}

/** What the text keeps coming back to. */
async function topics(d: Doc, lang: string, n: number): Promise<string[]> {
  const top = [...d.tf].filter(([w, k]) => k >= Math.min(3, 1 + d.all.length / 20) && w.length > 2).sort((a, b) => b[1] - a[1]).slice(0, 90);
  const scored: { w: string; s: number }[] = [];
  for (const [w, k] of top) {
    let f = d.face.get(w) ?? w;
    const c = isDictLang(lang) ? await commonness(f, lang) : 5000;
    if (d.starts.has(w) && c > 6000) f = f[0].toUpperCase() + f.slice(1);
    const name = /^\p{Lu}/u.test(f);
    if (!name && c < 220) continue; // ("nineteen" may stay, "good" and "then" say nothing)
    // everyday words say little about a book, however often they come ("time", "hand")
    scored.push({ w: f, s: k * (name ? 1.4 : 0.15 + Math.min(1.5, Math.log10(1 + c / 200))) });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.w);
}

const md = (s: string) => s.replace(/([*_`$\\])/g, '\\$1');
const list = (d: Doc, ids: number[], from = 1) => ids.map((i, k) => `- ${md(d.all[i])} [${from + k}]`).join('\n');

async function hardWords(text: string, lang: string, n: number): Promise<{ w: string; base?: string; def: string; at: string }[]> {
  if (!isDictLang(lang)) return [];
  const seen = new Map<string, { w: string; k: number; at: string }>();
  for (const s of sentencesOf(text).length ? sentencesOf(text) : [text])
    for (const w of words(s)) {
      if (w.length < 5 || /[\d'’-]/.test(w) || STOP.has(w.toLowerCase())) continue;
      if (/^\p{Lu}/u.test(w)) continue; // names are not hard words
      const e = seen.get(stem(w));
      if (e) e.k++;
      else if (seen.size < 6000) seen.set(stem(w), { w: w.toLowerCase(), k: 1, at: s });
    }
  const rare: { w: string; at: string; s: number }[] = [];
  for (const e of seen.values()) {
    const c = await commonness(e.w, lang);
    // rare in general, but really used here (a word outside the list and used once is more likely a slip of the scan)
    if (c > 8500 && !(lang === 'en' && /ly$/.test(e.w)) && !/mente$|[^m]ment$/.test(e.w) && (c < 48_000 || e.k > 1 || text.length < 4000)) rare.push({ w: e.w, at: e.at, s: Math.log(c) + Math.log(1 + e.k) * 1.6 });
  }
  rare.sort((a, b) => b.s - a.s);
  const out: { w: string; base?: string; def: string; at: string }[] = [];
  for (const r of rare.slice(0, n * 5)) {
    if (out.length >= n) break;
    const def = await define(r.w, lang).catch(() => null);
    const m = def?.meanings[0];
    if (!m || !m.defs[0]) continue;
    const base = m.base && m.base !== r.w ? m.base : undefined;
    // a form of an everyday word ("stood") is not a hard one
    if (base && (await commonness(base, lang)) < 7000) continue;
    out.push({ w: r.w, base, def: m.defs[0].d, at: r.at });
  }
  return out;
}

const WHO = /^\s*(?:who|whom|whose|quién|quien|quiénes|qui)\b/i;
const WHEN = /^\s*(?:when|what year|cuándo|cuando|en qué año|quand)\b/i;
const NUM = /^\s*(?:how (?:many|much|long|old|far)|cuánt[oa]s?|cuanto|combien)\b/i;
const WHY = /^\s*(?:why|por qué|porqué|pourquoi)\b/i;
const CAUSE = /\b(?:because|since|therefore|so that|due to|porque|por eso|debido|ya que|puesto que|parce que|car|puisque|afin)\b/i;
const EXAMPLE = /\b(?:for example|for instance|such as|e\.g\.|por ejemplo|par exemple|tel(?:le)?s? que|como cuando)\b/i;
const TURN = /\b(?:but|however|although|though|yet|despite|nevertheless|on the other hand|critics|unless|pero|sin embargo|aunque|no obstante|a pesar|mais|cependant|pourtant|bien que|toutefois|malgré)\b/i;

/** The sentences that best answer a question, and how sure that is. */
function find(d: Doc, q: string, n: number): { ids: number[]; sure: boolean } {
  const want = [...new Set(content(q))];
  if (!want.length) return { ids: [], sure: false };
  const N = d.all.length;
  const df = new Map(want.map((w) => [w, d.toks.reduce((a, x) => a + (x.includes(w) ? 1 : 0), 0)]));
  const idf = (w: string) => Math.log(1 + N / (1 + (df.get(w) ?? 0)));
  const known = want.filter((w) => df.get(w));
  if (!known.length) return { ids: [], sure: false };
  const full = known.reduce((a, w) => a + idf(w), 0);
  const s = d.all.map((x, i) => {
    const own = new Set(d.toks[i]);
    let v = 0;
    for (const w of known) {
      // the sentences either side help: "He was born in Dublin." after one that names him
      if (own.has(w)) v += idf(w);
      else if (d.toks[i - 1]?.includes(w)) v += idf(w) * 0.35;
      else if (d.toks[i + 1]?.includes(w)) v += idf(w) * 0.15;
    }
    if (!v) return { i, v: 0, m: 0 };
    const m = v / full;
    if (WHEN.test(q) && /\b(?:1\d{3}|20\d\d)\b|\b\d{1,2}(?:st|nd|rd|th)?\b/.test(x)) v *= 1.35;
    if (NUM.test(q) && /\d|\b(?:two|three|four|five|six|seven|ten|hundred|thousand|dos|tres|cuatro|cinco|cien|mil|deux|trois|quatre|cinq|cent|mille)\b/i.test(x)) v *= 1.35;
    if (WHO.test(q) && /(?<!^)(?<![.!?]\s)\b\p{Lu}\p{Ll}+/u.test(x)) v *= 1.15;
    if (WHY.test(q) && CAUSE.test(x)) v *= 1.4;
    // "What is a whale?": a sentence that defines it
    if (known.some((w) => new RegExp(`(?:^|\\s)${w}\\p{L}*\\s(?:is|are|was|means|es|son|era|significa|est|sont|était|désigne)\\s`, 'iu').test(fold(x)))) v *= 1.3;
    if (!quotable(x)) v *= x.length > 520 ? 0.3 : x.length > 340 ? 0.6 : 0.45;
    return { i, v, m };
  });
  const best = s.filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const ids: number[] = [];
  for (const x of best) {
    if (ids.length >= n || x.v < best[0].v * 0.5) break;
    if (ids.every((o) => alike(d.toks[o], d.toks[x.i]) < 0.75)) ids.push(x.i);
  }
  return { ids: ids.sort((a, b) => a - b), sure: best[0].m > 0.6 && known.length >= want.length * 0.5 };
}

const pickSome = <V,>(a: V[], n: number, seed: number) => {
  const x = [...a];
  const out: V[] = [];
  let r = seed || 1;
  while (x.length && out.length < n) {
    r = (r * 16807) % 2147483647;
    out.push(x.splice(r % x.length, 1)[0]);
  }
  return out;
};

/** Sentences with their most telling word taken out, and three others to choose from. */
async function makeQuiz(d: Doc, lang: string, seed: number, n = 3): Promise<Quiz['items']> {
  const tops = await topics(d, lang, 40);
  const items: Quiz['items'] = [];
  const among = pickSome(carry(d, 24), 24, seed);
  for (const i of among) {
    const s = d.all[i];
    if (s.length > 230) continue;
    const here = tops.filter((w) => new RegExp(`(?<![\\p{L}])${w.replace(/[-’']/g, '.')}(?![\\p{L}])`, 'u').test(s) && !items.some((x) => x.answer === w));
    if (!here.length) continue;
    const answer = pickSome(here.slice(0, 3), 1, seed + i)[0];
    const name = /^\p{Lu}/u.test(answer);
    const others = tops.filter((w) => w !== answer && stem(w) !== stem(answer) && /^\p{Lu}/u.test(w) === name && !s.includes(w));
    if (others.length < 2) continue;
    items.push({ s: s.replace(new RegExp(`(?<![\\p{L}])${answer.replace(/[-’']/g, '.')}(?![\\p{L}])`, 'gu'), '＿＿＿＿'), answer, options: pickSome([answer, ...pickSome(others, 3, seed + i)], 4, seed + 7 * i) });
    if (items.length >= n) break;
  }
  return items;
}
const askItem = (q: Quiz) => `**${q.at + 1} / ${q.items.length}** · ${t('fill')}\n\n> ${md(q.items[q.at].s)}\n\n${q.items[q.at].options.map((o, k) => `${'ABCD'[k]}. ${md(o)}`).join('  \n')}`;

/** What Froggy says, from the text alone. `quiz`: the one that is going on. */
export async function answerHere(o: { text: string; question: string; selection?: string; quiz?: Quiz; before?: string; seed?: number }): Promise<LocalAnswer> {
  const { question: q, quiz } = o;
  const d = read(o.text);
  const lang = detectLanguage((o.selection && o.selection.length > 200 ? o.selection : o.text).slice(0, 6000)).lang.slice(0, 2);
  const src = (ids: number[]) => ids.map((i) => d.all[i]);

  // the answer to a quiz question
  if (quiz && quiz.at < quiz.items.length) {
    const it = quiz.items[quiz.at];
    const a = q.trim().replace(/[.)\s]+$/, '');
    const said = /^[a-d]$/i.test(a) ? it.options['abcd'.indexOf(a.toLowerCase())] : a.replace(/^[a-d][.)]\s*/i, '');
    const isTry = /^[a-d]$/i.test(a) || it.options.some((x) => fold(x) === fold(said ?? '')) || words(a).length <= 2;
    if (isTry) {
      const good = fold(said ?? '') === fold(it.answer);
      const next: Quiz = { ...quiz, at: quiz.at + 1, right: quiz.right + (good ? 1 : 0) };
      const head = good ? t('yes') : `${t('no')} **${md(it.answer)}**.`;
      if (next.at < next.items.length) return { text: `${head}\n\n${askItem(next)}`, sources: [it.s.replace(/＿+/g, it.answer)], quiz: next };
      return { text: `${head}\n\n${t('done')} **${next.right} ${t('outOf')} ${next.items.length}**.`, sources: [it.s.replace(/＿+/g, it.answer)] };
    }
  }
  if (!d.all.length && !o.selection) return { text: t('empty'), sources: [] };

  // about the words selected
  if (o.selection) {
    const hard = await hardWords(o.selection, lang, 6);
    const parts: string[] = [];
    if (/translate|traduc|tradui/i.test(q)) parts.push(t('noTr'));
    else {
      const key = [...new Set(words(o.selection).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase())))].sort((a, b) => (d.weight.get(stem(b)) ?? 0) - (d.weight.get(stem(a)) ?? 0)).slice(0, 3);
      if (key.length && !/hard|technical|difíc|technique/i.test(q)) parts.push(`${t('about')} ${key.map((w) => `**${md(w)}**`).join(', ')}.`);
    }
    if (hard.length) parts.push(`${t('words')}\n${hard.map((h) => `- **${md(h.w)}**${h.base ? ` (${md(h.base)})` : ''}: ${md(h.def)}`).join('\n')}`);
    const near = find(d, o.selection.slice(0, 600), 4).ids.filter((i) => !o.selection!.includes(d.all[i].slice(0, 60)) && quotable(d.all[i])).slice(0, 2);
    if (near.length && !/translate|traduc|tradui|hard|technical|difíc/i.test(q)) parts.push(`${t('where')}\n${list(d, near)}`);
    if (parts.length <= 1 && !hard.length) parts.push(t('noWords'));
    return { text: parts.join('\n\n'), sources: src(near) };
  }

  const has = (re: RegExp) => re.test(q);
  if (has(/\bquiz|test me|examín|pregúntame|h[aá]zme (?:unas |tres )?preguntas|a prueba|interroge/i)) {
    const items = await makeQuiz(d, lang, (o.seed ?? Date.now()) % 99991);
    if (items.length) {
      const z = { items, at: 0, right: 0 };
      return { text: askItem(z), sources: [], quiz: z };
    }
  }
  if (has(/flash ?cards?|tarjetas|cartes? (?:mémoire|de révision)/i)) {
    const items = await makeQuiz(d, lang, 1 + d.all.length, 8);
    if (items.length) return { text: items.map((c) => `**Q:** ${md(c.s)}  \n**A:** ${md(c.answer)}`).join('\n\n'), sources: items.map((c) => c.s.replace(/＿+/g, c.answer)) };
  }
  if (has(/hard or technical|hard words|difficult words|palabras (?:son |más |muy )*(?:difíciles|raras|técnicas)|mots (?:sont |les plus )*(?:difficiles|techniques)/i)) {
    const hard = await hardWords(o.text.slice(0, 400_000), lang, 8);
    return hard.length ? { text: `${t('words')}\n${hard.map((h) => `- **${md(h.w)}**${h.base ? ` (${md(h.base)})` : ''}: ${md(h.def)}`).join('\n')}`, sources: hard.map((h) => h.at) } : { text: t('noWords'), sources: [] };
  }
  if (has(/objection|counter-?argument|push back|critic|objecion|contraargument/i)) {
    const ids = carry(d, 4, d.ok.filter((i) => TURN.test(d.all[i])));
    return ids.length ? { text: `${t('doubt')}\n${list(d, ids)}`, sources: src(ids) } : { text: t('noDoubt'), sources: [] };
  }
  if (has(/read next|leer después|qué (?:más )?leer|lire ensuite/i)) {
    const tops = await topics(d, lang, 4);
    if (tops.length) return { text: `${t('next')}\n${tops.map((w) => `- **${md(w)}**`).join('\n')}`, sources: [] };
  }
  if (has(/could happen next|what next|puede pasar|va a pasar|peut arriver/i)) {
    const ids = carry(d, 4, d.ok.filter((i) => /\b(?:will|may|might|could|expected|plans?|next|soon|until|podr[áí]\w*|será\w*|previsto|próxim\w+|pourr\w+|sera\w*|prochain\w*)\b/i.test(d.all[i])));
    if (ids.length) return { text: `${t('ahead')}\n${list(d, ids)}`, sources: src(ids) };
  }
  if (has(/perspectives|both sides|each side|cada parte|dos lados|chaque camp/i)) {
    const ids = carry(d, 5, d.ok.filter((i) => /\b(?:said|says|according|told|argued?|critics|supporters|dijo|según|afirm\w+|asegur\w+|crític\w+|selon|a déclaré|affirme\w*|estime\w*)\b/i.test(d.all[i]) || TURN.test(d.all[i])));
    if (ids.length) return { text: `${t('sides')}\n${list(d, ids)}`, sources: src(ids) };
  }
  if (has(/worth thinking|think about|pensar|réfléchir|méditer/i)) {
    const [a = '…', b = a] = await topics(d, lang, 2);
    const ids = carry(d, 1);
    const fill = (s: string) => s.replace('{a}', md(a)).replace('{b}', md(b));
    return { text: `${t('think')}\n\n1. ${fill(t('t1'))}\n2. ${fill(t('t2'))}\n${ids.length ? `3. ${t('t3')} “${md(d.all[ids[0]])}” [1]` : ''}`, sources: src(ids) };
  }
  if (has(/central argument|argumento|argument central|step by step/i) && d.ok.length > 5) {
    const third = (k: number) => d.ok.slice(Math.floor((k * d.ok.length) / 3), Math.floor(((k + 1) * d.ok.length) / 3));
    const ids = [0, 1, 2].map((k) => carry(d, 2, third(k)));
    let n = 1;
    return { text: ids.map((x, k) => { const r = `**${t(['start', 'mid', 'end'][k])}**\n${list(d, x, n)}`; n += x.length; return r; }).join('\n\n'), sources: ids.flatMap(src) };
  }
  if (has(/key idea|main idea|main point|takeaway|ideas? (?:clave|principal)|puntos? (?:clave|principal)|idées? (?:clé|principale)|points? clé/i)) {
    const tops = await topics(d, lang, 6);
    const ids = carry(d, Math.min(5, d.ok.length));
    return { text: `${tops.length ? `${t('ideas')} ${tops.map((w) => `**${md(w)}**`).join(', ')}.\n\n` : ''}${t('ideasMore')}\n${list(d, ids)}`, sources: src(ids) };
  }
  if (has(/simpl[ey]|twelve-year-old|sencill|fácil/i)) {
    const ease = (i: number) => (score(d, i) * 60) / (40 + d.all[i].length) / (1 + words(d.all[i]).filter((w) => w.length > 9).length * 0.35);
    const ids = carry(d, 4, d.ok, ease);
    return { text: `${t('simple')}\n${list(d, ids)}`, sources: src(ids) };
  }
  if (has(/\bsummar|overview|tl;?dr|what is (?:this|it) about|gist|two sentences|resum|de qué (?:va|trata)|résum|de quoi (?:ça )?parle|matters?\b.*\bstory|short version/i)) {
    const two = has(/two sentences|dos frases|deux phrases/i);
    const ids = carry(d, two ? 2 : has(/short|breve|corto|court/i) ? 3 : d.ok.length > 400 ? 7 : 5);
    if (ids.length) return { text: `${t('sum')}\n${list(d, ids)}`, sources: src(ids) };
  }
  if (has(/^(?:give me )?(?:a concrete |an )?example|un ejemplo|un exemple/i)) {
    const ex = d.ok.filter((i) => EXAMPLE.test(d.all[i]));
    const about = new Set(content(o.before ?? ''));
    const ids = ex.sort((a, b) => d.toks[b].filter((w) => about.has(w)).length - d.toks[a].filter((w) => about.has(w)).length).slice(0, 2).sort((a, b) => a - b);
    if (ids.length) return { text: `${t('found')}\n${list(d, ids)}`, sources: src(ids) };
  }
  // "tell me more": what comes just after what was quoted, or more on the question before
  const more = has(/^tell me more|^more\b|^más\b|cuéntame más|dis-m’en plus|^encore/i);
  const f = find(d, more ? o.before ?? q : q, more ? 7 : 4);
  const ids = more && f.ids.length > 3 ? f.ids.slice(-4) : f.ids;
  if (!ids.length) {
    if (has(/this event|afterwards|main people|involved|both sides|missing|context/i) || d.ok.length <= 12) {
      const c = carry(d, Math.min(4, d.ok.length));
      if (c.length) return { text: `${t('maybe')}\n${list(d, c)}`, sources: src(c) };
    }
    return { text: t('none'), sources: [] };
  }
  return { text: `${t(f.sure ? 'found' : 'maybe')}\n${list(d, ids)}`, sources: src(ids) };
}
