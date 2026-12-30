// The day's news and articles, kept on the phone for people who are only online for part of the day. Off until turned on in Settings
// (or on the Interesting tab). When there is a connection, the day's stories are fetched in one go: the text of each, and one small
// picture. A whole day takes a few megabytes; the day before is deleted as soon as the new one is in (see newsStore.ts).
import { useEffect, useState } from 'react';
import * as db from './db';
import { readArticle } from './article';
import { isStale, loadDaily, refreshDaily, type Daily, type Story } from './interesting';
import { fetchLocal, hasOutlets } from './localnews';
import { fetchBlob } from './links';
import { clearNews, getSaved, putSaved, savedInfo, tidyNews } from './newsStore';
import { reportJob } from './scan';
import { getState, updateSettings } from './store';
import { getHome } from './worldx';

export interface DayState {
  at: number; // when it was last saved (0: never)
  articles: number;
  bytes: number;
  busy: number | null; // 0…1 while it downloads
}
let state: DayState = { at: 0, articles: 0, bytes: 0, busy: null };
let keys = new Set<string>();
const bus = new EventTarget();
const tell = (p: Partial<DayState>) => {
  state = { ...state, ...p };
  bus.dispatchEvent(new Event('ch'));
};
async function look() {
  const i = await savedInfo();
  keys = i.keys;
  tell({ at: (await db.get<number>('kv', 'news:saved').catch(() => 0)) ?? 0, articles: i.articles, bytes: i.bytes });
}
export function useOfflineNews(): DayState {
  const [s, set] = useState(state);
  useEffect(() => {
    const f = () => set(state);
    bus.addEventListener('ch', f);
    void look();
    return () => bus.removeEventListener('ch', f);
  }, []);
  return s;
}
/** can this story be read in full without a connection? */
export const isSaved = (s: Pick<Story, 'sources'>) => s.sources.some((x) => keys.has('a:' + x.url));

// ------------------------------------------------------------------ who needs it
/** The days on which the app was used without a connection (the last three weeks of them). */
const OFF = 'news:offdays';
const offDays = (): string[] => {
  try {
    return (JSON.parse(localStorage.getItem(OFF) ?? '[]') as string[]).filter((d) => Date.now() - Date.parse(d) < 21 * 864e5);
  } catch {
    return [];
  }
};
export function noteOffline() {
  if (navigator.onLine !== false) return;
  const d = new Date().toISOString().slice(0, 10);
  const l = offDays();
  if (!l.includes(d)) localStorage.setItem(OFF, JSON.stringify([...l, d]));
}
const LATER = 'news:later';
export const hideOffer = () => localStorage.setItem(LATER, String(Date.now()));
/**
 * Is saving the day worth offering at the top of the page? Only to someone it would help: the phone has been without a connection
 * lately, it is saving data, or the connection is a slow one. Whoever is always online never sees it there.
 */
export function wantsOffline(): boolean {
  const c = (navigator as unknown as { connection?: { effectiveType?: string; saveData?: boolean } }).connection;
  if (navigator.onLine === false) return true;
  if (Date.now() - Number(localStorage.getItem(LATER) ?? 0) < 30 * 864e5) return false;
  return offDays().length > 0 || !!c?.saveData || /2g|3g/.test(c?.effectiveType ?? '');
}

const onCell = () => (navigator as unknown as { connection?: { type?: string } }).connection?.type === 'cellular';

/** A picture made small enough to keep: at most 640 pixels wide, usually 20 to 50 KB. */
async function small(url: string): Promise<Blob | null> {
  const { blob } = await fetchBlob(url, 3_000_000);
  if (!blob.size || (blob.type && !blob.type.startsWith('image/'))) return null;
  const bmp = await createImageBitmap(blob, { resizeQuality: 'medium' });
  const k = Math.min(1, 640 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((r) => c.toBlob(r, 'image/webp', 0.62));
}

/** What a day holds: the country's own stories, the main ones of the world with every topic in it, and the longer reads. */
function pick(d: Daily, local: Story[]) {
  const news: Story[] = [...local.slice(0, 8), ...d.news.slice(0, 14)];
  const topics = new Set(news.map((s) => s.topic));
  for (const s of d.news) if (s.topic && !topics.has(s.topic)) (topics.add(s.topic), news.push(s));
  const seen = new Set<string>();
  const reads = [...(d.reads ?? []).filter((r) => r.kind === 'curious').slice(0, 4), ...(d.reads ?? []).filter((r) => r.kind === 'long').slice(0, 3), ...(d.reads ?? []).filter((r) => r.kind === 'article').slice(0, 4)];
  return [
    ...news.map((s) => ({ id: s.id, image: s.image, urls: s.sources.slice(0, 4).map((x) => x.url) })),
    ...reads.map((r) => ({ id: r.id, image: r.image, urls: [r.url] })),
  ].filter((x) => !seen.has(x.id) && seen.add(x.id));
}

let running: Promise<void> | null = null;
/**
 * Saves the day, if it is due: at most every three hours, never on mobile data unless allowed, one at a time. `now` is the reader
 * asking for it (then it runs whatever the network). Interrupted, it goes on from where it was the next time.
 */
export function saveDay(now = false): Promise<void> {
  if (running) return running;
  running = (async () => {
    const s = getState().settings;
    if (!now && !s.offlineNews) return;
    if (navigator.onLine === false) {
      if (now) throw new Error('No connection right now. The news is saved the next time there is one.');
      return;
    }
    if (!now && s.offlineNewsWifi !== false && onCell()) return;
    const at = (await db.get<number>('kv', 'news:saved').catch(() => 0)) ?? 0;
    if (!now && at && !isStale(at)) return;
    tell({ busy: 0 });
    const d: Daily = (await refreshDaily().catch(() => null)) ?? (await loadDaily(() => {}).then((r) => r.data));
    const home = getHome();
    const local = d.local?.[home]?.length ? d.local[home] : hasOutlets(home) ? (await fetchLocal(home).catch(() => ({ stories: [] as Story[] }))).stories : [];
    const items = pick(d, local);
    const keep = new Set<string>();
    let done = 0;
    let next = 0;
    const one = async (it: (typeof items)[number]) => {
      // the first of the story's outlets whose page can be read (some want a subscription)
      for (const url of it.urls) {
        const k = 'a:' + url;
        try {
          const a = (await getSaved(k)) ? null : await readArticle(url);
          if (a) {
            const html = a.html.replace(/<(figure|picture)\b[\s\S]*?<\/\1>|<img\b[^>]*>/gi, '');
            await putSaved(k, { ...a, html }, html.length * 2, true);
          } else {
            const had = (await getSaved(k))!;
            await putSaved(k, had.v, had.bytes, true);
          }
          keep.add(k);
          break;
        } catch {
          /* the next outlet */
        }
      }
      if (it.image) {
        const k = 'i:' + it.image;
        try {
          const had = await getSaved<Blob>(k);
          const b = had?.v ?? (await small(it.image));
          if (b) {
            await putSaved(k, b, b.size, true);
            keep.add(k);
          }
        } catch {
          /* the story is kept without its picture */
        }
      }
      done++;
      tell({ busy: done / items.length });
      reportJob('day', 'Today’s news, to read offline', 'news', done, items.length);
    };
    // a few at a time: quick, without taking the whole connection
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (next < items.length) await one(items[next++]);
    }));
    // the connection went half way: what there is stays beside yesterday's, and the next time goes on from here
    const enough = [...keep].filter((k) => k.startsWith('a:')).length >= items.length * 0.3;
    await tidyNews(enough ? keep : undefined);
    if (enough) await db.put('kv', 'news:saved', Date.now());
    else if (now) throw new Error('The news could not be saved. Check the connection and try again.');
  })().finally(() => {
    running = null;
    reportJob('day', '', 'news', 1, 1, true);
    tell({ busy: null });
    void look();
  });
  return running;
}

export async function setOfflineNews(on: boolean) {
  await updateSettings({ offlineNews: on });
  if (on) return saveDay(true);
  await clearNews();
  await db.del('kv', 'news:saved').catch(() => {});
  await look();
}

/** Saves the day whenever there is a chance: when the app opens or comes back, when the connection does, and every so often. */
export function watchOfflineNews(): () => void {
  noteOffline();
  window.addEventListener('offline', noteOffline);
  const go = () => void saveDay().catch((e) => console.warn('the day was not saved', e));
  const back = () => document.visibilityState === 'visible' && (noteOffline(), go());
  const t = window.setTimeout(() => (void sweepOld(), go()), 5000);
  const iv = window.setInterval(go, 20 * 60_000);
  window.addEventListener('online', go);
  document.addEventListener('visibilitychange', back);
  return () => {
    clearTimeout(t);
    clearInterval(iv);
    window.removeEventListener('online', go);
    window.removeEventListener('offline', noteOffline);
    document.removeEventListener('visibilitychange', back);
  };
}
/** Articles used to be kept for ever among the app's settings: those copies are removed, once; the news store looks after itself. */
async function sweepOld() {
  await tidyNews().catch(() => {});
  if (await db.get('kv', 'news:swept').catch(() => true)) return;
  await db.delPrefix('kv', 'article:').catch(() => {});
  await db.put('kv', 'news:swept', 1).catch(() => {});
}

/** The kept copy of a picture, when the real one cannot be reached. */
export async function savedPicture(url: string): Promise<string | null> {
  const b = (await getSaved<Blob>('i:' + url))?.v;
  return b ? URL.createObjectURL(b) : null;
}
