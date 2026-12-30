// "Who is this?" for the people (and places) of a book. Words the book uses as a name are looked up in the book itself, not the
// dictionary: how often the name has come up so far, the other names it goes by, where it first appears, its latest mentions, and,
// if the reader has given Froggy an AI key, a short summary (from those passages only). Everything stops at the
// place the reader has reached: nothing ahead is ever shown or sent.
//
// A name is recognised in any of the ways a reader would select it:
//   · one word the book writes as a name: capitalised in the middle of sentences, hardly ever written small ("Darcy", "Ahab")
//   · a full name or a name with its title ("Elizabeth Bennet", "Mr. Darcy", "Captain Ahab"): counted together with the shorter
//     forms the book uses for the same person ("Elizabeth"; "Darcy")
//   · a phrase that names someone over and over, even in small letters ("the little prince", "the fox", "the Scarecrow")
// and a selected possessive ("Darcy's") or a leading article ("the little prince") is the same name.

export interface CharInfo {
  name: string;
  /** the other names the book has used for them so far ("Mr. Darcy", "Fitzwilliam Darcy") */
  aka: string[];
  /** mentions up to where the reader is */
  count: number;
  /** mentions in the whole book (only the number is shown) */
  total: number;
  first?: string;
  recent: string[];
  /** the passages a summary would be made from */
  passages: string[];
}

/** A name, as found in the book: what to show, and the forms that count as a mention of it. */
export interface NameRef {
  name: string;
  /** the words matched in the text (each form is a mention); case is ignored only for a name the book writes small */
  forms: string[];
  icase: boolean;
  /** false: maybe a figure of the story, maybe a plain word ("the fox", "the house"): the book's tab is offered, not opened first */
  strong: boolean;
}

const COMMON = new Set(
  'I The A An And But Or So Then When Where What Who Why How This That These Those It He She They We You His Her Their Our My Your Its Yes No Oh Well Now Here There Not All Some One Two Three Chapter Part Book Volume Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December English French Spanish German God Heaven'.split(
    ' ',
  ),
);
/** titles before a name: "Mr. Darcy" is Darcy */
const TITLES = new Set(
  'mr mrs miss ms mx dr doctor sir dame lady lord captain capt colonel col general gen major lieutenant lt sergeant sgt uncle aunt auntie king queen prince princess duke duchess count countess baron baroness professor prof father mother brother sister saint st madame madam mme mademoiselle mlle monsieur m señor senor señora senora señorita don doña dona herr frau fräulein signor signora master mistress'.split(
    ' ',
  ),
);
const ARTICLES = new Set('the a an el la los las le les l der die das den il lo gli o os as'.split(' '));
const SMALL = new Set('of and the a an to in on at for with by from or as is was de del da di du von van y e et und'.split(' '));

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isCap = (w: string) => /^\p{Lu}/u.test(w);
/** a form as a pattern: whole words only, any spacing between them, a title's full stop optional */
const formRe = (f: string) =>
  f
    .split(' ')
    .map((w) => esc(w.replace(/\.$/, '')) + (TITLES.has(w.replace(/\.$/, '').toLowerCase()) ? '\\.?' : ''))
    .join('\\s+');
function count(text: string, forms: string[], icase: boolean): number[] {
  if (!forms.length) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...forms].sort((a, b) => b.length - a.length).map(formRe).join('|')})(?![\\p{L}\\p{N}])`, icase ? 'giu' : 'gu');
  const at: number[] = [];
  for (const m of text.matchAll(re)) at.push(m.index ?? 0);
  return at;
}
const n = (text: string, word: string, flags = 'gu') => (text.match(new RegExp(`(?<![\\p{L}\\p{N}])${esc(word)}(?![\\p{L}\\p{N}])`, flags)) ?? []).length;

/** Is this one word written as a name in the book (not a word that merely starts a sentence)? */
function nameWord(text: string, w: string): boolean {
  if (!/^\p{Lu}[\p{L}’'-]{1,30}$/u.test(w) || COMMON.has(w) || TITLES.has(w.toLowerCase())) return false;
  const all = n(text, w);
  if (all < 2) return false;
  // capitalised after a small word, a comma or a title: not the start of a sentence, so a name
  const mid = (text.match(new RegExp(`(?<=[\\p{Ll},;:]\\s|\\b(?:${[...TITLES].map(esc).join('|')})\\.?\\s)${esc(w)}(?![\\p{L}])`, 'giu')) ?? []).length;
  const small = n(text, w.toLowerCase());
  return mid >= 1 && small < all * 0.34 && (all >= 3 || mid >= 2);
}

/** Cleans a selection the way a reader means it: no possessive, no quotes or full stops round it, single spaces. */
function clean(sel: string): string[] {
  const words = sel
    .replace(/[“”"‘«»()[\]¡¿!?;:,]/g, ' ')
    .replace(/[’']s\b/g, '')
    .replace(/[’']$/g, '')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, '').replace(/(?<!^\p{Lu})\.$/u, ''))
    .filter(Boolean);
  return words.length > 5 ? [] : words;
}

/**
 * The name a selection stands for in this book (its forms), or null when it is an ordinary word or phrase (then the dictionary
 * is the right answer). `text` is the book's text.
 */
export function findName(text: string, sel: string): NameRef | null {
  let words = clean(sel);
  if (!words.length) return null;
  // "the little prince" is "little prince"
  const article = words.length > 1 && ARTICLES.has(words[0].toLowerCase());
  if (article) words = words.slice(1);
  const bare = (w: string) => w.replace(/\.$/, '').toLowerCase();
  // "Mr. Darcy", "Captain Ahab": the person is the name after the title (the title is one of the ways the book says it)
  const titled = words.length > 1 && TITLES.has(bare(words[0])) && isCap(words[1]);
  const core = titled ? words.slice(1) : words;
  const caps = core.filter(isCap);
  const phrase = words.join(' ');

  if (core.length === 1) {
    const w = core[0];
    if (nameWord(text, w)) return { name: titled ? phrase : w, forms: [w], icase: false, strong: true };
    // a title with a name the book writes otherwise only rarely ("Mr. Bumble" twice) is still that person
    if (titled && n(text, phrase.replace(/\./g, ''), 'gu') + n(text, phrase, 'gu') >= 2) return { name: phrase, forms: [w], icase: false, strong: true };
    // "the fox", "the rose": a figure of the story, or just a word; the book's tab is there, the dictionary still comes first
    if (!isCap(w) && w.length >= 3 && !SMALL.has(w.toLowerCase())) {
      const the = n(text, `the ${w.toLowerCase()}`, 'giu');
      if (the >= (article ? 5 : 8)) return { name: `The ${w.toLowerCase()}`, forms: [w.toLowerCase()], icase: true, strong: false };
    }
    return null;
  }

  // a full name, every word written as a name: "Elizabeth Bennet" is also "Elizabeth" (a family name alone may be anyone in the
  // family, so only the whole name and the given name count); "Mr. Fitzwilliam Darcy" also "Darcy"
  const allCaps = core.every((w) => isCap(w) || SMALL.has(w.toLowerCase()));
  if (allCaps && caps.length >= 1) {
    const full = n(text, core.join(' '));
    const given = caps[0];
    const family = caps[caps.length - 1];
    const forms = [core.join(' ')];
    if (titled) forms.push(family);
    else if (caps.length > 1) {
      // whichever the book calls them by: the given name (Elizabeth) or the family name (Bloom, Mulligan)
      const alone = (w: string) => (nameWord(text, w) ? n(text, w) - full : 0);
      const g = alone(given);
      const f = alone(family);
      if (g > 0 && g >= f * 0.3) forms.push(given);
      else if (f > 0) forms.push(family);
    }
    if (full >= 2 || forms.length > 1) return { name: phrase, forms, icase: false, strong: true };
    return null;
  }

  // a phrase the book keeps naming someone (or something) by: "little prince", "white rabbit", "the Scarecrow"
  const meaningful = core.filter((w) => w.length >= 3 && !SMALL.has(w.toLowerCase()));
  if (!meaningful.length) return null;
  const times = n(text, core.join(' '), 'giu');
  if (times >= 5 || (times >= 3 && caps.length > 0)) {
    // the way the book writes it most often is the way it is shown
    const shown = new Map<string, number>();
    for (const m of text.matchAll(new RegExp(`(?<![\\p{L}])${core.map(esc).join('\\s+')}(?![\\p{L}])`, 'giu'))) shown.set(m[0].replace(/\s+/g, ' '), (shown.get(m[0].replace(/\s+/g, ' ')) ?? 0) + 1);
    const best = [...shown].sort((a, b) => b[1] - a[1])[0]?.[0] ?? core.join(' ');
    return { name: best.charAt(0).toUpperCase() + best.slice(1), forms: [core.join(' ')], icase: true, strong: true };
  }
  return null;
}

/** Kept for the tests and callers that only need a yes or no. */
export const isName = (text: string, word: string) => !!findName(text, word);

/** the sentence around a place in the text (a full stop after "Mr", "Mrs", "St" or an initial does not end it) */
/**
 * Is this a sentence of the story, fit to quote? Not a title line ("Project Gutenberg's Alice's Adventures in Wonderland, by
 * Lewis Carroll"), a heading, a list of contents or the licence: those come first in many books but say nothing of anyone.
 */
export function storySentence(s: string): boolean {
  const t = s.trim();
  if (t.length < 24) return false;
  if (/project gutenberg|gutenberg\.org|e-?book|copyright|all rights reserved|\b(chapter|cap[ií]tulo|chapitre)\s+[\divxlc]+\b/i.test(t)) return false;
  const words = t.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  if (words.length < 5) return false;
  // mostly capitalised words: a title or a heading
  const caps = words.filter((w) => /^\p{Lu}/u.test(w)).length;
  if (caps / words.length > 0.55) return false;
  // a short line with no full stop and several capitals: a title ("El ingenioso hidalgo don Quijote de la Mancha")
  if (!/[.!?…:;,]["”’»)]?$/.test(t) && t.length < 80 && caps / words.length > 0.3) return false;
  return true;
}

/** The first (or last) of these places whose sentence is one of the story's own; the plain first (last) one otherwise. */
function quoteAt(text: string, at: number[], last = false): string | undefined {
  if (!at.length) return undefined;
  const order = last ? [...at].reverse() : at;
  for (const i of order.slice(0, 30)) {
    const q = sentenceAt(text, i);
    if (storySentence(q)) return q;
  }
  return sentenceAt(text, order[0]);
}

function sentenceAt(text: string, i: number) {
  const abbrev = (k: number) => {
    const w = text.slice(Math.max(0, k - 12), k).match(/([\p{L}]+)$/u)?.[1] ?? '';
    return TITLES.has(w.toLowerCase()) || /^\p{Lu}$/u.test(w);
  };
  let a = Math.max(0, text.lastIndexOf('\n', i) + 1);
  for (const re of [/[.!?…]["”’»]?\s/gu]) {
    re.lastIndex = a;
    for (let m = re.exec(text); m && m.index < i; m = re.exec(text)) if (!(m[0][0] === '.' && abbrev(m.index))) a = m.index + m[0].length;
  }
  let b = text.indexOf('\n', i);
  if (b < 0) b = text.length;
  const re = /[.!?…]["”’»]?(?=\s|$)/gu;
  re.lastIndex = i;
  for (let m = re.exec(text); m && m.index < b; m = re.exec(text)) {
    if (m[0][0] === '.' && abbrev(m.index)) continue;
    b = m.index + m[0].length;
    break;
  }
  const s = text.slice(a, b).replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
  return s.length > 260 ? s.slice(0, 257).replace(/\s+\S*$/, '') + '…' : s;
}

/** the longer names the book gives the same person, up to `upTo` ("Mr. Darcy", "Fitzwilliam Darcy" for "Darcy") */
function akaOf(text: string, ref: NameRef, upTo: number): string[] {
  if (ref.icase) return [];
  const before = text.slice(0, upTo);
  const out = new Map<string, number>();
  for (const f of ref.forms) {
    if (f.includes(' ')) continue;
    const titles = [...TITLES].map((t) => esc(t.charAt(0).toUpperCase() + t.slice(1))).join('|');
    const re = new RegExp(`(?<![\\p{L}])(?:(?:${titles})\\.?\\s+(?:\\p{Lu}[\\p{L}’'-]+\\s+)?${esc(f)}|\\p{Lu}[\\p{L}’'-]+\\s+${esc(f)}|${esc(f)}\\s+\\p{Lu}[\\p{L}’'-]+)(?![\\p{L}])`, 'gu');
    for (const m of before.matchAll(re)) {
      const s = m[0].replace(/\s+/g, ' ').replace(/[’']s$/, '');
      const ws = s.split(' ');
      // not a sentence that happens to start with a capital ("When Darcy…") or a name that follows another ("Darcy Elizabeth")
      if (ws.some((w) => COMMON.has(w))) continue;
      out.set(s, (out.get(s) ?? 0) + 1);
    }
  }
  return [...out]
    .filter(([s, k]) => k >= 2 && s !== ref.name && !ref.forms.includes(s))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([s]) => s);
}

/** What the book has said about a name, up to `upTo` (a place in the text). */
export function charInfo(text: string, ref: NameRef, upTo: number): CharInfo {
  const at = count(text, ref.forms, ref.icase);
  const sofar = at.filter((i) => i <= upTo);
  // the passages a summary is made from: the first mentions, then evenly spread, then the latest (all before the reader's place)
  const pick = new Set<number>();
  sofar.slice(0, 3).forEach((i) => pick.add(i));
  const step = Math.max(1, Math.floor(sofar.length / 10));
  for (let k = 3; k < sofar.length; k += step) pick.add(sofar[k]);
  sofar.slice(-5).forEach((i) => pick.add(i));
  const passages = [...new Set([...pick].sort((a, b) => a - b).map((i) => sentenceAt(text, i)))].slice(0, 24);
  const first = quoteAt(text, sofar);
  return {
    name: ref.name,
    aka: akaOf(text, ref, upTo),
    count: sofar.length,
    total: at.length,
    first,
    recent: [...new Set(sofar.slice(-6).reverse().map((i) => sentenceAt(text, i)))].filter((s) => s !== first && storySentence(s)).slice(0, 2),
    passages,
  };
}

/** Froggy's few lines on them, from the passages so far only (with the reader's own AI key) */
export async function charSummary(info: CharInfo, title: string, docId: string, lang?: string): Promise<string> {
  const { ask } = await import('../lib/ai');
  const names = [info.name, ...info.aka].map((s) => `“${s}”`).join(', ');
  const r = await ask({
    title,
    docId,
    text: info.passages.join('\n\n'),
    lang,
    history: [],
    question: `Who is ${info.name} in “${title}”, as far as the reader has got? (The book calls them ${names}.) In two or three short sentences: who they are (or what it is, if a place or thing), who they are to the others, and what has happened with them so far. Use only the excerpts; say nothing about what comes later, and do not explain what the word means in general.`,
  });
  if (r.here) throw new Error(r.note?.replace(/: answered on the phone\.$/, '.') ?? 'Froggy could not be reached.');
  return r.text;
}

// ------------------------------------------------------------------ everyone in the book (so far)

export interface CharEntry {
  name: string;
  /** the words that count as a mention of them */
  forms: string[];
  aka: string[];
  /** mentions up to where the reader is */
  count: number;
  first?: string;
  recent?: string;
  /** what the book says they are like ("proud", "a young man of large fortune"), most said first */
  traits: string[];
  /** the people they appear with most */
  with: string[];
}

/** words that a person does (after the name) or that are said of them, in the languages the app reads */
const PERSON_AFTER = new RegExp(
  `^\\s*(?:,\\s*)?(?:${'said says asked replied answered cried exclaimed whispered shouted thought looked smiled laughed turned felt knew went came had was is would could did sat stood began continued added observed remarked dijo preguntó respondió contestó exclamó gritó pensó miró sonrió era estaba tenía dit demanda répondit s’écria cria pensa regarda sourit était avait'.split(' ').join('|')})\\b`,
  'iu',
);
const PERSON_BEFORE = /(?:said|asked|replied|answered|cried|dijo|preguntó|respondió|dit|demanda|répondit)\s*$/iu;
const PLACE_BEFORE = /(?:\b(?:in|at|to|from|into|near|towards|en|a|de|desde|hacia|à|au|vers|dans))\s+$/iu;
/** words that may follow "was" and are not something a person is like */
const NOT_TRAIT = new Set(
  'muy tan más bien mal said neither either bid a an the not in at to on of for by with from there here so very quite rather too also still now then never always all no one his her their its that this what which who as more most less much soon gone come going about over out up down off only just again already sure able obliged going been being half quiet'.split(' '),
);
const NUMBERS = new Set('one two three four five six seven eight nine ten eleven twelve hundred thousand uno dos tres cuatro cinco seis siete ocho nueve diez un deux trois quatre cinq sept huit neuf dix'.split(' '));
const MALE = /^(mr|sir|lord|king|prince|duke|count|baron|captain|colonel|uncle|father|brother|monsieur|m|señor|senor|don|herr|signor|master)$/i;
const FEMALE = /^(mrs|miss|ms|lady|dame|queen|princess|duchess|countess|baroness|aunt|mother|sister|madame|mme|mademoiselle|mlle|señora|senora|señorita|doña|dona|frau|fräulein|signora|mistress)$/i;
const ADJ = /(?:ful|ous|ive|able|ible|ish|less|ent|ant|al|ic|ary|ory|y|le|id|ed|est|er|oso|osa|ivo|iva|ble|ente|ante|eux|euse|if|ive|ique)$/u;

/**
 * The characters of a book, from what has been read so far (`upTo`): names the book writes as names and that act like people
 * (they speak, they are spoken to, they have titles) rather than places, with how often they come up, the other names they go by,
 * what the book says they are like, and who they are seen with. Everything is found in the text itself, offline.
 */
export function listCharacters(text: string, upTo: number, max = 40): CharEntry[] {
  const before = text.slice(0, Math.min(text.length, upTo));
  if (before.length < 1500) return [];
  const freq = new Map<string, number>();
  // a name: "Darcy", "O’Brien", "Jean-Paul" (not "I’ll", not "Sancho-" from a dash)
  for (const m of before.matchAll(/(?<![\p{L}\p{N}’'-])\p{Lu}\p{Ll}+(?:[-’']\p{Lu}\p{Ll}+)?(?![\p{L}’'])/gu)) freq.set(m[0], (freq.get(m[0]) ?? 0) + 1);
  const cands = [...freq]
    .filter(([w, k]) => k >= 3 && !COMMON.has(w) && !NUMBERS.has(w.toLowerCase()) && !TITLES.has(w.toLowerCase()) && !SMALL.has(w.toLowerCase()))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 90)
    .map(([w]) => w);
  const titleAlt = [...TITLES].map((t) => esc(t.charAt(0).toUpperCase() + t.slice(1))).join('|');
  type Cand = { w: string; at: number[]; person: number; place: number; titles: Map<string, number>; next: Map<string, number>; prev: Map<string, number> };
  const found: Cand[] = [];
  for (const w of cands) {
    if (!nameWord(before, w)) continue;
    const at = count(before, [w], false);
    const c: Cand = { w, at, person: 0, place: 0, titles: new Map(), next: new Map(), prev: new Map() };
    for (const i of at) {
      const pre = before.slice(Math.max(0, i - 24), i);
      const post = before.slice(i + w.length, i + w.length + 30);
      const t = pre.match(new RegExp(`(?:^|[^\\p{L}])(${titleAlt})\\.?\\s+$`, 'u'));
      if (t) c.titles.set(t[1], (c.titles.get(t[1]) ?? 0) + 1);
      if (t || /^[’']s\b/.test(post) || PERSON_AFTER.test(post) || PERSON_BEFORE.test(pre) || /[“"«—]\s*$/.test(pre.trimEnd().slice(-2)) || /^\s*[,!?]\s*[”"»]/.test(post)) c.person++;
      if (PLACE_BEFORE.test(pre)) c.place++;
      const nx = post.match(/^\s+(\p{Lu}[\p{Ll}’'-]+)/u);
      if (nx) c.next.set(nx[1], (c.next.get(nx[1]) ?? 0) + 1);
      const pv = pre.match(/(\p{Lu}[\p{Ll}’'-]+)\s+$/u);
      if (pv) c.prev.set(pv[1], (c.prev.get(pv[1]) ?? 0) + 1);
    }
    if (c.person >= 2 && c.person >= c.place * 0.8) found.push(c);
  }
  const byW = new Map(found.map((c) => [c.w, c]));
  const entries: { name: string; forms: string[]; key: string; g: string }[] = [];
  const merged = new Set<string>();
  for (const c of found) {
    // "Fitzwilliam" is nearly always "Fitzwilliam Darcy": part of Darcy's name, not someone else
    const [nb, nk] = [...c.next].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (nb && byW.has(nb) && nk >= c.at.length * 0.6) {
      merged.add(c.w);
      continue;
    }
    // "Carrasco" is nearly always "Sansón Carrasco": the same person as Sansón
    const [pb, pk] = [...c.prev].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (pb && byW.has(pb) && !merged.has(pb) && pk >= c.at.length * 0.6 && byW.get(pb)!.at.length >= c.at.length) {
      merged.add(c.w);
      continue;
    }
    // "Mr. Bennet" and "Mrs. Bennet" (and "Miss Bennet") are different people
    const titled = [...c.titles].filter(([, k]) => k >= Math.max(2, c.at.length * 0.15));
    const genders = new Set(titled.map(([t]) => (MALE.test(t) ? 'm' : FEMALE.test(t) ? 'f' : 'x')));
    if (titled.length > 1 && genders.size > 1) {
      for (const [t] of titled) entries.push({ name: `${t}${/^(Mr|Mrs|Ms|Dr|St)$/.test(t) ? '.' : ''} ${c.w}`, forms: [`${t}. ${c.w}`, `${t} ${c.w}`], key: `${t} ${c.w}`, g: MALE.test(t) ? 'm' : FEMALE.test(t) ? 'f' : '' });
      continue;
    }
    const top = [...c.titles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    entries.push({ name: c.w, forms: [c.w], key: c.w, g: MALE.test(top) ? 'm' : FEMALE.test(top) ? 'f' : '' });
  }
  // the fuller names the book uses (as other names), the sentences, what they are like, and who they are with
  const sentenceOf = (i: number) => sentenceAt(text, i); // (the whole sentence, even when the reader's place cuts it)
  const out: CharEntry[] = [];
  const atOf = new Map<string, number[]>();
  for (const e of entries) atOf.set(e.key, count(before, e.forms, false));
  for (const e of entries) {
    const at = atOf.get(e.key)!;
    if (at.length < 3) continue;
    const ref: NameRef = { name: e.name, forms: e.forms, icase: false, strong: true };
    // other names: made only of names and titles ("Mr. Darcy", "Fitzwilliam Darcy"; not "Even Elizabeth"), and not someone of
    // the other sex with the same family name ("Miss Darcy" is his sister)
    const aka = akaOf(before, ref, before.length).filter((a) => {
      const ws = a.split(' ');
      const t = ws[0].replace(/\.$/, '');
      if (e.g && ((e.g === 'm' && FEMALE.test(t)) || (e.g === 'f' && MALE.test(t)))) return false;
      return ws.every((x) => byW.has(x) || merged.has(x) || TITLES.has(x.replace(/\.$/, '').toLowerCase()));
    });
    const traits = new Map<string, number>();
    const formAlt = e.forms.map(formRe).join('|');
    const add = (t: string) => {
      const k = t.trim().replace(/\s+/g, ' ').toLowerCase();
      if (k.length < 3 || k.length > 48 || NOT_TRAIT.has(k) || /ly$/.test(k) || /\b(said|says|que|quien|cual|qui|which|who|whom|le|se|lo)\b/.test(k) || k.split(' ').length > 6) return;
      traits.set(k, (traits.get(k) ?? 0) + 1);
    };
    // "Darcy was proud", "Elizabeth seemed very glad", "Darcy, a tall young man," "the proud Darcy", "Sancho era gordo"
    const reWas = new RegExp(`(?<![\\p{L}])(?:${formAlt})\\s+(?:was|is|seemed|looked|appeared|became|grew|era|estaba|parecía|était|semblait|paraissait)\\s+(?:(?:very|so|quite|rather|too|most|really|muy|tan|bastante|très|si|fort|bien)\\s+)?(\\p{Ll}{3,})(?![\\p{L}])`, 'gu');
    const was = new Map<string, number>();
    for (const m of before.matchAll(reWas)) if (ADJ.test(m[1]) && !/ing$/.test(m[1]) && !NOT_TRAIT.has(m[1])) was.set(m[1], (was.get(m[1]) ?? 0) + 1);
    // "was surprised" once is something that happened, not what they are like: a word ending in -ed counts when it comes back
    for (const [w, k] of was) if (!/ed$/.test(w) || k >= 2) for (let j = 0; j < k; j++) add(w);
    // (in Spanish "a" is "to": only the English articles, and the others that cannot be mistaken)
    const reApp = new RegExp(`(?<![\\p{L}])(?:${formAlt}),\\s+((?:${/\b(el|que|los|las|una)\b/.test(before.slice(0, 4000)) ? 'un|una' : /\b(les|une|des|est)\b/.test(before.slice(0, 4000)) ? 'un|une' : 'a|an|the'})\\s+[^,.;:!?“”"]{3,40}?),`, 'gu');
    for (const m of before.matchAll(reApp)) if (!/\b(said|replied|asked|dijo|dit)\b/i.test(m[1])) add(m[1]);
    const reBefore = new RegExp(`(?<![\\p{L}])(?:the|el|la|le)\\s+(\\p{Ll}{4,})\\s+(?:${formAlt})(?![\\p{L}])`, 'gu');
    for (const m of before.matchAll(reBefore)) if (ADJ.test(m[1]) && !NOT_TRAIT.has(m[1])) add(m[1]);
    // who they are with: other characters in the same sentence
    const near = new Map<string, number>();
    for (const i of at.length > 400 ? at.filter((_, k) => k % Math.ceil(at.length / 400) === 0) : at) {
      const s = sentenceOf(i);
      for (const o of entries) if (o.key !== e.key && o.forms.some((f) => s.includes(f))) near.set(o.name, (near.get(o.name) ?? 0) + 1);
    }
    out.push({
      name: e.name,
      forms: e.forms,
      aka: aka.slice(0, 3),
      count: at.length,
      first: quoteAt(text, at),
      recent: at.length > 1 ? quoteAt(text, at, true) : undefined,
      traits: [...traits].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t),
      with: [...near].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n),
    });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, max);
}

/** a quote without the quotation marks around it (the page puts its own: no “"doubled" marks) */
export const bareQuote = (t: string) => t.replace(/^\s*["“”«»„]\s*/, '').replace(/\s*["“”«»]\s*$/, '');
