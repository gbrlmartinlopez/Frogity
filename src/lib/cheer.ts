// Short, human messages for the streak bubble. They react to today's minutes, the week, the streak,
// the time of day, and (sometimes) to the user's own name, authors and words.
import { loc, tr } from './i18n';
import { COUNT_MS, dayKey } from './store';
import type { DocMeta } from './types';
import { isGuide, type Harvest } from './harvest';

export interface CheerCtx {
  name: string;
  todayMs: number;
  goalMs: number;
  days: Record<string, number>;
  streak: number;
  docs: DocMeta[];
  harvest: Record<string, Harvest>;
  now?: Date;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const rng = (seed: string) => {
  let a = hash(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
/** a line in the reader's language, with its numbers and names put in */
export const say = (line: string, v: Record<string, string | number> = {}) => tr(line).replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

/** "1 document", "3 documents" */
export const docsWord = (n: number) => say(n === 1 ? '{n} document' : '{n} documents', { n });

export const displayName = (name: string) => {
  const n = name.trim();
  if (!n || n.toLowerCase() === 'reader') return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
};

export function cheer(ctx: CheerCtx): { main: string; fun?: string } {
  const now = ctx.now ?? new Date();
  const m = Math.floor(ctx.todayMs / 60000);
  const goalM = Math.max(1, Math.round(ctx.goalMs / 60000));
  const left = Math.max(0, goalM - m);
  const rand = rng(`${dayKey(now)}|${Math.floor(m / 3)}|${ctx.streak}`);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const hour = now.getHours();

  // the last 7 days
  const week: { k: string; ms: number; dow: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    week.push({ k: dayKey(d), ms: ctx.days[dayKey(d)] ?? 0, dow: d.getDay() });
  }
  const weekMin = Math.round(week.reduce((a, d) => a + d.ms, 0) / 60000);
  const daysRead = week.filter((d) => d.ms >= COUNT_MS).length;
  const yesterday = week[1].ms;
  const best = [...week.slice(1)].sort((a, b) => b.ms - a.ms)[0];

  // ---- practical line
  const weighted: [string, number][] = [];
  const add = (s: string, w: number) => weighted.push([s, w]);
  if (m === 0) {
    if (ctx.streak > 0) add(say('Read for a minute and your {n}-day streak lives on.', { n: ctx.streak }), 4);
    else add(say('A page a day. Start with one minute.'), 4);
    if (hour >= 20) add(say('A few pages before sleep?'), 2);
    if (hour < 10) add(say('Morning pages: the quiet hours are the best ones.'), 2);
    if (daysRead >= 2) add(say('{n} of the last 7 days so far. Make it {m}.', { n: daysRead, m: Math.min(7, daysRead + 1) }), 2);
  } else if (m < goalM) {
    if (left <= 5) add(say('{n} min from today’s goal.', { n: left }), 5);
    if (m >= 45 && m < 60) add(say('{n} min away from an hour. Hours add up.', { n: 60 - m }), 5);
    if (m >= 10) add(say('{n} min today. Ready for the next stretch?', { n: m }), 4);
    add(say('{n} min in, {m} to go.', { n: m, m: left }), 3);
    if (yesterday > 0 && ctx.todayMs > yesterday) add(say('Already more than yesterday.'), 3);
    if (weekMin >= 30) add(say('{n} minutes this week and counting.', { n: weekMin }), 2);
  } else {
    add(say('Goal reached, {n} min today.', { n: m }), 4);
    add(say('{n} min. Anything more is a bonus.', { n: m }), 3);
    if (m >= 60) add(say('{n} hours today. That’s a real session.', { n: (m / 60).toFixed(1) }), 5);
    if (yesterday > 0 && ctx.todayMs > yesterday) add(say('A bigger day than yesterday.'), 2);
  }
  if (best && best.ms >= 10 * 60000 && ctx.todayMs < best.ms) add(say('Your best day this week was {day}.', { day: new Date(`${best.k}T12:00`).toLocaleDateString(loc(), { weekday: 'long' }) }), 1.5);
  if (daysRead >= 4) add(say('{n} reading days in the last 7.', { n: daysRead }), 2);
  if ([3, 7, 14, 21, 30, 50, 100, 200, 365].includes(ctx.streak)) add(say('{n}-day streak. Quietly impressive.', { n: ctx.streak }), 6);

  const total = weighted.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  let main = weighted[0][0];
  for (const [s, w] of weighted) {
    if ((r -= w) <= 0) {
      main = s;
      break;
    }
  }
  const nm = displayName(ctx.name);
  if (nm && rand() < 0.24) main = `${nm}, ${main.charAt(0).toLowerCase()}${main.slice(1)}`;

  // ---- sometimes a playful line drawn from the user's own library
  let fun: string | undefined;
  const reached = m >= goalM;
  if (rand() < (reached ? 1 : 0.38)) {
    const authors = [...new Set(ctx.docs.map((d) => d.author).filter((a): a is string => !!a && a.length > 3 && a.length < 38 && !/[0-9@]|\.(com|org|net)|arxiv|unknown|admin|user/i.test(a)))];
    const words = ctx.docs.filter((d) => !isGuide(d)).flatMap((d) => (ctx.harvest[d.id]?.words ?? []).slice(0, 6));
    const unread = ctx.docs.filter((d) => !d.finished && d.progress > 0.02).sort((a, b) => b.openedAt - a.openedAt)[0];
    const dusty = ctx.docs.find((d) => Date.now() - d.openedAt > 3 * 864e5 && d.progress > 0.02 && !d.finished);
    const pool: string[] = [];
    if (authors.length) {
      const a = pick(authors).replace(/\s*,.*$/, '');
      pool.push(say('{a} would be proud of you.', { a }), say('{a} is glad someone is still reading.', { a }));
    }
    if (words.length) {
      const w = pick(words);
      if (hour >= 19 || hour < 5) pool.push(say('Nothing like a big bag of “{w}” before sleep.', { w }));
      else pool.push(say('Today’s word: “{w}”.', { w }), say('A little “{w}” goes a long way.', { w }));
    }
    if (dusty) pool.push(say('“{t}” misses you.', { t: dusty.name.length > 36 ? dusty.name.slice(0, 36) + '…' : dusty.name }));
    if (unread && unread.progress > 0.05) pool.push(say('{n}% through “{t}”.', { n: Math.round(unread.progress * 100), t: unread.name.length > 30 ? unread.name.slice(0, 30) + '…' : unread.name }));
    if (ctx.docs.length >= 5) pool.push(say('{n} documents on the shelf. No pressure.', { n: ctx.docs.length }));
    if (pool.length) fun = pick(pool);
  }
  return { main, fun };
}
