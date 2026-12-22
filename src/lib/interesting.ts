// "Interesting": today's things worth knowing, all free and shared by everyone, so it stays free however many people use it.
//   • one static file, rebuilt a few times a day for every reader (news from public broadcasters worldwide, a figure,
//     a picture, an article, this day in history) — see scripts/build-feed.mjs
//   • a fact of the day, kept in the app
//   • one article a week that has to do with the book you are reading, from Wikipedia (two small requests, then remembered)
// Whatever is fetched is remembered on the phone, so opening the tab again costs nothing, and without a connection the
// last copy (or the one inside the app) is shown.
import * as db from './db';
import { FEED_URLS } from './config';
import { FACTS, FAVOURITE_TOPICS, type Fact } from '../data/facts';
import type { DocMeta } from './types';

/** an outlet: who it is, who pays for it, roughly where it stands (−2 left … 0 centre … +2 right; null = not a political outlet) */
export interface Outlet {
  name: string;
  region: string;
  domain: string;
  kind: string;
  lean: number | null;
  about: string;
  logo?: string;
}
export interface NewsSource {
  id?: string; // key into Daily.sources (older files carry the name instead)
  name?: string;
  region?: string;
  title: string;
  url: string;
}
export type Topic = 'world' | 'science' | 'tech' | 'health' | 'culture' | 'environment' | 'sport' | 'business' | 'good';
export interface Story {
  id: string;
  title: string;
  summary: string;
  image: string;
  imageFrom: string;
  iw?: number;
  ih?: number;
  time: number;
  topic?: Topic;
  tone?: 'heavy' | 'neutral' | 'light';
  /** names in the story that have a Wikipedia article */
  terms?: { t: string; w: string }[];
  sources: NewsSource[];
  /** from the reader's own country */
  local?: boolean;
}
export interface Read {
  id: string;
  kind: 'article' | 'curious' | 'long';
  subject?: 'wildlife' | 'history';
  source: string;
  title: string;
  summary: string;
  image: string;
  iw?: number;
  ih?: number;
  time?: number;
  url: string;
}
export interface Card {
  title: string;
  description?: string;
  extract?: string;
  image?: string;
  iw?: number;
  ih?: number;
  url?: string;
  year?: number;
  credit?: string;
  /** for pictures from the free libraries: which library, under what licence, and what to call the card */
  library?: string;
  license?: string;
  tag?: string;
}
export interface HistoryEvent {
  year: number;
  text: string;
  pages?: Card[];
}
export interface Daily {
  v: number;
  sources?: Record<string, Outlet>;
  reads?: Read[];
  mostread?: Card[];
  date: string;
  generated: string;
  news: Story[];
  /** the country's own stories, by ISO code (lower case) */
  local?: Record<string, Story[]>;
  /** pictures from free public-domain libraries */
  photos?: { wildlife?: Card[]; history?: Card[] };
  figure?: Card & { year: number };
  picture?: Card;
  featured?: Card;
  history?: HistoryEvent[];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * A story's summary as a reader should see it: without what feeds tack on ("Continue reading…", "The post … appeared first on …"),
 * without leftover markup, and ending on a whole sentence (a summary cut mid-word is taken back to its last full stop, or ends in "…").
 */
export function cleanSummary(t: string): string {
  let s = t
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;/g, '’')
    .replace(/\s*(The post .* appeared first on .*|Continue reading.*|Read more.*|Keep reading.*|Seguir leyendo.*|Leer más.*|Lire la suite.*|Weiterlesen.*|Leia mais.*)$/i, '')
    .replace(/\s*(\[…\]|\[\.\.\.\]|\(…\))\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[.!?…”"’)]$/.test(s)) {
    const cut = Math.max(s.lastIndexOf('. '), s.lastIndexOf('? '), s.lastIndexOf('! '));
    s = cut > s.length * 0.55 ? s.slice(0, cut + 1) : s.replace(/[\s,;:–—-]+\S*$/, '') + '…';
  }
  return s;
}
/** one entry per story id, and one card per summary (two stories that came with the same text are one story: their outlets are joined) */
/**
 * Shopping and sponsored pieces are not news: deals ("Black Friday de MediaMarkt, en directo: hasta un 50 %"), discount codes,
 * product round-ups and paid content are left out of the stories, in every language the app reads.
 */
const AD_WORDS = new RegExp(
  [
    'black friday', 'cyber monday', 'prime day', 'singles day', 'd[ií]a sin iva',
    // plural "deals" words only (a job offer, a public offering or tax cuts are news), and never followed by work or housing
    'ofertas(?! (de )?(empleo|trabajo|p[uú]blicas?|vivienda|pisos))', 'chollos?', 'hasta (un )?-?\\d+ ?%', '\\d+ ?% de descuento', 'c[oó]digos? (de )?descuento', 'cupones', 'precio m[ií]nimo hist[oó]rico', 'a mitad de precio', 'mejores? (precios|compras|regalos)', 'qu[eé] comprar',
    'bons? plans?', 'codes? promo', 'meilleures? affaires',
    'angebote(?! (f[üu]r|an) (arbeit|jobs?))', 'gutscheine?', 'schn[äa]ppchen',
    'offerte(?! di lavoro)', 'codice sconto',
    'promo[cç][oõ]es', 'cupom',
    'best deals', 'deals? of the day', 'daily deals', 'discount codes?', 'coupon codes?', 'promo codes?', 'buying guide', 'gift guide', 'on sale now',
    'patrocinad[oa]', 'publirreportaje', 'contenido (de )?marca', 'en colaboraci[oó]n con', 'sponsored', 'paid content', 'partner content', 'branded content', 'contenu sponsoris[ée]', '\\banzeige\\b', 'publi-?redazionale',
  ].join('|'),
  'i',
);
const AD_LINK = /\/(ofertas|compras|shopping|escaparate|recomendados|promociones|branded|patrocinado|bons-plans|angebote|offerte|deals|coupons|codigos-descuento|cupones)\b/i;
/** a shop's name with a cut price */
const SHOPS = /\b(media ?markt|amazon|el corte ingl[eé]s|carrefour|lidl|aldi|ikea|primark|decathlon|pccomponentes|fnac|worten|aliexpress|shein|temu)\b/i;
export function isAd(s: { title: string; summary?: string; sources?: { url?: string }[] }): boolean {
  const t = `${s.title} ${s.summary ?? ''}`;
  if (AD_WORDS.test(s.title)) return true;
  if ((s.sources ?? []).some((x) => x.url && AD_LINK.test(x.url))) return true;
  if (SHOPS.test(t) && /(rebaja|descuento|oferta|chollo|discount|deal|promo|-\d+ ?%)/i.test(s.title)) return true;
  return false;
}

function tidy(d: Daily): Daily {
  const seen = new Set<string>();
  const bySummary = new Map<string, Story>();
  const news: Story[] = [];
  for (const s0 of d.news) {
    if (seen.has(s0.id) || isAd(s0)) continue;
    seen.add(s0.id);
    const s = { ...s0, summary: cleanSummary(s0.summary) };
    const k = s.summary.toLowerCase().slice(0, 120);
    const same = bySummary.get(k);
    if (same && k.length > 40) {
      for (const x of s.sources) if (!same.sources.some((y) => (y.id ?? y.name) === (x.id ?? x.name))) same.sources.push(x);
      continue;
    }
    bySummary.set(k, s);
    news.push(s);
  }
  const local = d.local ? Object.fromEntries(Object.entries(d.local).map(([cc, l]) => [cc, l.filter((s) => !isAd(s)).map((s) => ({ ...s, summary: cleanSummary(s.summary) }))])) : d.local;
  return { ...d, news, local };
}
const timed = async (url: string, ms = 9000) => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { signal: c.signal, cache: 'no-cache' });
  } finally {
    clearTimeout(t);
  }
};
const valid = (d: unknown): d is Daily => !!d && typeof d === 'object' && Array.isArray((d as Daily).news) && ((d as Daily).v === 1 || (d as Daily).v === 2);

export type Loaded = { data: Daily; fresh: boolean; offline: boolean };

/** The newest feed there is, straight from the network. */
export const refreshDaily = () => fetchDaily();
/** The first of the shared addresses to answer (all asked at once), saved on the phone. */
async function fetchDaily(): Promise<Daily> {
  const data = await Promise.any(
    FEED_URLS.map(async (url) => {
      const r = await timed(url, 7000);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!valid(d) || d.news.length < 3) throw new Error('not a feed');
      return d;
    }),
  );
  const clean = tidy(data);
  await db.put('kv', 'daily', { at: Date.now(), data: clean }).catch(() => {});
  return clean;
}

/**
 * The day's feed, without ever making the reader wait: what is saved (or the copy inside the app) is returned at once, and
 * when a newer one arrives from the network `onNewer` is called. A saved copy under three hours old needs no request at all.
 */
/**
 * Is the copy on the phone due for a new one? The feed is rebuilt early in the morning (before 08:00 local) and through the day, so a
 * copy is stale when it is more than 3 hours old, or when the last 08:00 has passed since it was made.
 */
export function isStale(savedAt: number, data?: { generated?: string }, now = new Date()): boolean {
  const made = data?.generated ? new Date(data.generated).getTime() : savedAt;
  if (now.getTime() - savedAt > 3 * 3600e3) return true;
  const eight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0).getTime();
  const lastEight = now.getTime() >= eight ? eight : eight - 864e5;
  return savedAt < lastEight || made < lastEight - 3 * 3600e3;
}

export async function loadDaily(onNewer: (d: Loaded) => void, force = false): Promise<Loaded> {
  const saved = await db.get<{ at: number; data: Daily }>('kv', 'daily').catch(() => undefined);
  if (saved && !force && !isStale(saved.at, saved.data)) return { data: tidy(saved.data), fresh: true, offline: false };
  const net = fetchDaily().then(
    (data) => ({ data, fresh: true, offline: false }) as Loaded,
    () => null,
  );
  let first: Loaded | null = saved ? { data: tidy(saved.data), fresh: false, offline: true } : null;
  if (!first) {
    const r = await fetch('./feed/daily.json').catch(() => null);
    const data = r?.ok ? await r.json().catch(() => null) : null;
    if (valid(data)) first = { data: tidy(data), fresh: false, offline: true };
  }
  if (!first) {
    const n = await net; // nothing at all on the phone: wait for the network
    if (n) return n;
    throw new Error('Nothing to show yet — connect once and Froggy will fetch today.');
  }
  net.then((n) => {
    if (n) onNewer(n);
    else onNewer({ ...first!, offline: true });
  });
  return first;
}

const dayNumber = (d = new Date()) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1970, 0, 1)) / 864e5);
/** The fact for today: a different one each day, the same one for everybody. */
export const factOfDay = (d = new Date()): Fact => {
  // three days in four a fact about wildlife or history (the two kinds most people find the most interesting), one in four anything else
  const n = dayNumber(d);
  const fav = FACTS.filter((f) => FAVOURITE_TOPICS.has(f.topic));
  const rest = FACTS.filter((f) => !FAVOURITE_TOPICS.has(f.topic));
  return n % 4 === 3 ? rest[Math.floor(n / 4) % rest.length] : fav[(n - Math.floor(n / 4)) % fav.length];
};
export const wikiUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

export const isoWeek = (d = new Date()) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${Math.ceil(((t.getTime() - y0.getTime()) / 864e5 + 1) / 7)}`;
};
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

// ---------------------------------------------------------------------------------------------- the article of the week
export interface WeekPick {
  because: string; // the book it has to do with
  article: Card;
  more: Card[];
}
const REST = 'https://en.wikipedia.org/api/rest_v1';
const wikiJson = async <T>(url: string): Promise<T> => {
  for (let i = 0; i < 3; i++) {
    const r = await timed(url, 10000);
    if (r.status === 429 || r.status >= 500) {
      await wait(900 * (i + 1) + Math.random() * 400);
      continue;
    }
    if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
    return r.json() as Promise<T>;
  }
  throw new Error('Wikipedia is busy');
};
interface Summary {
  title: string;
  description?: string;
  extract?: string;
  type?: string;
  thumbnail?: { source: string };
  originalimage?: { source: string; width?: number; height?: number };
  content_urls?: { desktop?: { page?: string } };
}
/** the largest standard Wikimedia size the original can fill sharply (never a small picture stretched) */
const bestThumb = (p: Summary) => {
  const src = p.thumbnail?.source;
  if (!src) return p.originalimage?.source;
  const max = Math.min(960, p.originalimage?.width ?? 320);
  const w = [1280, 960, 500, 320].find((x) => x <= max) ?? 320;
  return src.replace(/\/\d+px-/, `/${w}px-`);
};
const asCard = (p: Summary): Card => ({
  title: p.title,
  description: p.description,
  extract: p.extract,
  image: bestThumb(p),
  iw: p.originalimage?.width,
  ih: p.originalimage?.height,
  url: p.content_urls?.desktop?.page ?? wikiUrl(p.title),
});

/** Words that say what a book is about: its title without volume numbers and subtitles, and its author. */
const subjects = (d: DocMeta): string[] => {
  const t = d.name
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[_\-–—]+/g, ' ')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(pdf|epub|vol(?:ume)?\.?\s*\d+|edition|ed\.|draft|final|copy|scan(?:ned)?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const main = t.split(/[:.|]/)[0].trim();
  return [...new Set([main, d.author?.trim() ?? '', t].filter((x) => x.length > 2))];
};

/**
 * One article a week that relates to what the reader has been reading: the book's title and author are searched on
 * Wikipedia, and a different good result is chosen each week (so the week has a theme: the author, the place, the idea).
 * Two small requests, then it is remembered for the week.
 */
export async function articleOfWeek(doc: DocMeta | undefined): Promise<WeekPick | null> {
  const week = isoWeek();
  const key = `week:${week}:${doc?.id ?? 'none'}`;
  const hit = await db.get<WeekPick | null>('kv', key).catch(() => undefined);
  if (hit) return hit;
  let pick: WeekPick | null = null;
  const seed = hash(week + (doc?.id ?? ''));
  if (doc) {
    const seen = new Set<string>();
    const pool: Summary[] = [];
    for (const q of subjects(doc).slice(0, 2)) {
      try {
        const j = await wikiJson<{ pages?: { key: string; title: string; description?: string; thumbnail?: { url: string } | null }[] }>(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=10`);
        for (const p of j.pages ?? []) {
          if (seen.has(p.key) || /disambiguation|list of/i.test(`${p.title} ${p.description ?? ''}`)) continue;
          seen.add(p.key);
          pool.push({ title: p.title, description: p.description, thumbnail: p.thumbnail ? { source: p.thumbnail.url.startsWith('//') ? `https:${p.thumbnail.url}` : p.thumbnail.url } : undefined });
        }
      } catch {
        /* the next query */
      }
    }
    // a different one each week; pictures first, so the card is never bare
    const ranked = [...pool.filter((p) => p.thumbnail), ...pool.filter((p) => !p.thumbnail)].slice(0, 8);
    const order = ranked.map((_, i) => ranked[(i + seed) % Math.max(1, ranked.length)]);
    for (const c of order) {
      try {
        const s = await wikiJson<Summary>(`${REST}/page/summary/${encodeURIComponent(c.title.replace(/ /g, '_'))}`);
        if (s.type === 'disambiguation' || (s.extract?.length ?? 0) < 120) continue;
        const more = order
          .filter((o) => o.title !== c.title)
          .slice(0, 4)
          .map((o) => ({ title: o.title, description: o.description, image: o.thumbnail?.source, url: wikiUrl(o.title) }) as Card);
        pick = { because: doc.name, article: asCard(s), more };
        break;
      } catch {
        /* the next candidate */
      }
    }
  }
  if (pick) await db.put('kv', key, pick).catch(() => {});
  return pick;
}

/** "3 h ago", "yesterday" */
export function agoShort(t: number) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

/** who a news source is, whether the feed is new (a registry with logos) or an older one (just a name) */
export function outletOf(d: Daily, x: NewsSource): Outlet & { id: string } {
  const o = x.id ? d.sources?.[x.id] : undefined;
  if (o) return { ...o, id: x.id! };
  return { id: x.id ?? x.name ?? '?', name: x.name ?? x.id ?? 'Source', region: x.region ?? '', domain: '', kind: '', lean: null, about: '' };
}
const LEAN_WORDS: [number, string][] = [[-1.75, 'left'], [-0.75, 'centre-left'], [-0.3, 'centre, leaning left'], [0.3, 'centre'], [0.75, 'centre, leaning right'], [1.75, 'centre-right'], [3, 'right']];
export const leanWord = (l: number | null) => (l === null ? 'not a political outlet' : LEAN_WORDS.find(([m]) => l < m)?.[1] ?? 'right');
export const KIND_WORD: Record<string, string> = { public: 'public broadcaster', 'state-funded': 'state-funded', independent: 'independent', commercial: 'commercial', agency: 'agency', journal: 'journal', cooperative: 'reader-owned', curious: 'curiosities', long: 'long reads', article: 'articles' };

/** the share of the outlets on each side, for the "who covers this" bar */
export function coverage(d: Daily, s: Story) {
  const o = s.sources.map((x) => outletOf(d, x)).filter((x) => x.lean !== null);
  const left = o.filter((x) => x.lean! < -0.4).length;
  const right = o.filter((x) => x.lean! > 0.4).length;
  return { left, right, centre: o.length - left - right, total: o.length };
}
