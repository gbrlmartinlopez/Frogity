import { useSyncExternalStore } from 'react';
import { restoreIfLost, startVault } from './vault';
import * as db from './db';
import { DEFAULT_SETTINGS, type DocMeta, type Settings } from './types';
import { migrateFontId } from './fonts';

interface State {
  ready: boolean;
  docs: DocMeta[];
  settings: Settings;
  days: Record<string, number>; // yyyy-mm-dd -> ms read
  hours: Record<string, number[]>; // yyyy-mm-dd -> ms read in each hour of that day
  listened: Record<string, number>; // yyyy-mm-dd -> of the time read, the ms spent listening
  freeze: FreezeState;
  /** every book finished so far (a finished book may leave the shelf; it still counts) */
  readIds: string[];
}

/** One free "freeze day" (it comes back 15 days after it is used) keeps a streak alive over a missed day; more are won in the games: five blocks make one. */
export interface FreezeState {
  used: string[]; // days a freeze was spent on (they bridge the streak without adding to it)
  paid?: string[]; // the subset of `used` that was paid for from the bonus
  bonus: number; // extra freezes earned (feedback, or five blocks from the games)
  blocks?: number; // blocks won toward the next freeze day (0–4)
  blockDay?: string; // the day the last block was won (one block a day)
  pending?: string[]; // freeze days spent that the reader has not been told about yet (said the next time the app is open)
}

let state: State = { ready: false, docs: [], settings: DEFAULT_SETTINGS, days: {}, hours: {}, listened: {}, freeze: { used: [], bonus: 0 }, readIds: [] };
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(state),
  );
}

export const getState = () => state;
/** Calls `f` after every change (used by sync to notice edits). */
export const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

export async function init() {
  // the web view's storage can be wiped by Android when the phone is short of space: put the saved copy back first
  restored = await restoreIfLost().catch((e) => (console.warn('restore failed', e), 0));
  const [docs, settings, dayEntries, hours, freeze, readIds, listened] = await Promise.all([
    db.all<DocMeta>('docs'),
    db.get<Settings>('kv', 'settings'),
    db.entries<number>('days'),
    db.get<Record<string, number[]>>('kv', 'hours'),
    db.get<FreezeState>('kv', 'freeze'),
    db.get<string[]>('kv', 'readIds'),
    db.get<Record<string, number>>('kv', 'listened'),
  ]);
  const merged: Settings = { ...DEFAULT_SETTINGS, ...settings, ...early };
  if (Object.keys(early).length) db.put('kv', 'settings', merged);
  early = {};
  merged.font = migrateFontId(merged.font);
  merged.fontFaves = (merged.fontFaves ?? DEFAULT_SETTINGS.fontFaves).map(migrateFontId);
  if (!settings || (settings.v ?? 1) < 2) {
    // v2 scaled the interface down ~9%, so nudge saved reading sizes up to look the same as before
    merged.fontSize = Math.round((settings?.fontSize ?? 19) * 1.08);
    merged.v = 2;
    db.put('kv', 'settings', merged);
  }
  if ((merged.v ?? 2) < 3) {
    // v3: opening a document in Liquid once used to make every document open that way. Pages are the default again.
    merged.defaultPdfMode = 'page';
    merged.v = 3;
    db.put('kv', 'settings', merged);
  }
  if (!merged.voiceByLang) {
    // the natural voice chosen before voices were kept per language becomes the one for its language
    const nv = merged.ttsVoice?.startsWith('neural:') ? merged.ttsVoice.slice(7).slice(0, 2) : '';
    merged.voiceByLang = nv ? { [nv]: merged.ttsVoice! } : {};
    db.put('kv', 'settings', merged);
  }
  set({
    ready: true,
    docs: sortDocs(docs),
    settings: merged,
    days: Object.fromEntries(dayEntries),
    hours: hours ?? {},
    listened: listened ?? {},
    readIds: [...new Set([...(readIds ?? []), ...docs.filter((d) => d.finished).map((d) => d.id)])],
    freeze: { used: freeze?.used ?? [], paid: freeze?.paid ?? [], bonus: freeze?.bonus ?? 0, blocks: freeze?.blocks ?? 0, blockDay: freeze?.blockDay, pending: freeze?.pending ?? [] },
  });
  applyFreeze();
  void startVault();
}

/** how many items were put back from the saved copy at start-up (0 when nothing was lost) */
export let restored = 0;

const sortDocs = (d: DocMeta[]) => [...d].sort((a, b) => b.openedAt - a.openedAt);

export async function saveDoc(doc: DocMeta) {
  const isNew = !state.docs.some((d) => d.id === doc.id);
  await db.put('docs', doc.id, doc);
  const others = state.docs.filter((d) => d.id !== doc.id);
  set({ docs: sortDocs([...others, doc]) });
  // a new PDF, picture or scan is looked at straight away: any text in it is read in the background
  if (isNew && ['pdf', 'image', 'scan'].includes(doc.kind)) import('./scan').then((m) => m.queueScan(doc));
}

/** a book counts as read once, however many times it is finished and un-finished */
function noteRead(id: string, finished: boolean) {
  const has = state.readIds.includes(id);
  if (finished === has) return;
  const readIds = finished ? [...state.readIds, id] : state.readIds.filter((x) => x !== id);
  set({ readIds });
  void db.put('kv', 'readIds', readIds);
}

export async function patchDoc(id: string, patch: Partial<DocMeta>, resort = false) {
  const next = await db.patch<DocMeta>('docs', id, patch);
  if (!next) return;
  if (patch.finished !== undefined) noteRead(id, !!patch.finished);
  const docs = state.docs.map((d) => (d.id === id ? next : d));
  set({ docs: resort ? sortDocs(docs) : docs });
}

let removed: { store: db.StoreName; key: string; value: unknown }[] = [];
let undoTimer = 0;
export async function undoRemoval() {
  const snapshot = removed; removed = []; clearTimeout(undoTimer);
  await db.batch(['docs', 'files', 'blobs', 'cache', 'marks', 'kv'], tx => { for (const r of snapshot) tx.objectStore(r.store).put(r.value, r.key); });
  await init();
}
export async function removeDoc(id: string) {
  const cur = state.docs.find(d => d.id === id);
  const snapshot: typeof removed = [];
  const capture = async (store: db.StoreName, key: string) => { const value = await db.get(store, key); if (value !== undefined) snapshot.push({ store, key, value }); };
  await capture('docs', id); await capture('files', id);
  if (cur?.coverId) await capture('blobs', cur.coverId);
  for (const key of cur?.scanPages ?? []) await capture('blobs', key);
  for (const store of ['cache', 'marks'] as const) for (const key of await db.keys(store, id + ':')) await capture(store, key);
  for (const prefix of ['froggy:', 'formoffer:']) await capture('kv', prefix + id);
  for (const key of await db.keys('kv', 'fa:' + id + ':')) await capture('kv', key);
  await db.batch(['docs', 'files', 'blobs', 'cache', 'marks', 'kv'], tx => {
    tx.objectStore('docs').delete(id);
    tx.objectStore('files').delete(id);
    if (cur?.coverId) tx.objectStore('blobs').delete(cur.coverId);
    for (const page of cur?.scanPages ?? []) tx.objectStore('blobs').delete(page);
    for (const name of ['cache', 'marks'] as const) tx.objectStore(name).delete(IDBKeyRange.bound(id + ':', id + ':\uffff'));
    for (const prefix of ['froggy:', 'formoffer:']) tx.objectStore('kv').delete(prefix + id);
    tx.objectStore('kv').delete(IDBKeyRange.bound('fa:' + id + ':', 'fa:' + id + ':\uffff'));
    // Old answer caches did not retain ownership. Purge them on deletion too.
    const cursor = tx.objectStore('kv').openCursor(IDBKeyRange.bound('fa:', 'fa:\uffff'));
    cursor.onsuccess = () => { const c = cursor.result; if (c) { c.delete(); c.continue(); } };
  });
  try { localStorage.removeItem('draft:' + id); } catch { /* optional draft store */ }
  removed.push(...snapshot); clearTimeout(undoTimer); undoTimer = window.setTimeout(() => { removed = []; }, 10000);
  void import('./pdfCache').then(m => m.forget(id));
  set({ docs: state.docs.filter(d => d.id !== id) });
}


/** Applies instantly; the disk write is debounced so dragging a slider doesn't hammer IndexedDB. */
/** changes asked for before the saved settings were read: kept aside and laid over them once they are in */
let early: Partial<Settings> = {};
export function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  // writing now would save the defaults over the reader's own settings
  if (!state.ready) return (early = { ...early, ...patch }), Promise.resolve();
  return db.put('kv', 'settings', settings);
}

// ---------- reading time / streaks ----------

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;


/** Time spent with a book (reading or listening: both count for the day). `heard`: it was spent listening. */
export async function addReading(ms: number, docId?: string, heard = false) {
  if (ms <= 0) return;
  const k = dayKey();
  const before = state.days[k] ?? 0;
  const days = { ...state.days, [k]: before + ms };
  const goalMs = state.settings.dailyGoal * 60_000;
  const reached = before < goalMs && before + ms >= goalMs;
  const h = new Date().getHours();
  const row = [...(state.hours[k] ?? new Array(24).fill(0))];
  row[h] += ms;
  set({ days, hours: { ...state.hours, [k]: row }, ...(heard ? { listened: { ...state.listened, [k]: (state.listened[k] ?? 0) + ms } } : {}) });
  // (after the day's total is saved in memory, so the reminder planned on hearing it sees the goal met and moves to tomorrow)
  if (reached) window.dispatchEvent(new CustomEvent('quire:goal'));
  await db.put('kv', 'hours', state.hours);
  if (heard) await db.put('kv', 'listened', state.listened);
  await db.put('days', k, days[k]);
  if (docId) {
    const d = state.docs.find((x) => x.id === docId);
    if (d) await patchDoc(docId, { readMs: (d.readMs ?? 0) + ms });
  }
}

/** whole minutes read, and whole minutes still to go: everywhere the same, so that "1 min read" and "none today" never meet */
export const minutesOf = (ms: number) => Math.floor(ms / 60_000);
export const minutesLeft = (ms: number, goalMin: number) => Math.max(0, goalMin - minutesOf(ms));

/** A day "counts" once you have read for at least a minute. */
export const COUNT_MS = 60_000;

export function streakInfo(days: Record<string, number>, frozen: string[] = state.freeze.used) {
  const fz = new Set(frozen);
  const counts = (k: string) => (days[k] ?? 0) >= COUNT_MS;
  const d = new Date();
  let current = 0;
  // Today not yet counted shouldn't break the streak.
  if (!counts(dayKey(d))) d.setDate(d.getDate() - 1);
  // A frozen day keeps the chain going without adding to it.
  while (counts(dayKey(d)) || fz.has(dayKey(d))) {
    if (counts(dayKey(d))) current++;
    d.setDate(d.getDate() - 1);
  }
  let longest = 0;
  let run = 0;
  const keys = Object.keys(days).filter(counts).sort();
  let prev: Date | null = null;
  for (const k of keys) {
    const [y, m, dd] = k.split('-').map(Number);
    const date = new Date(y, m - 1, dd);
    const gap = prev ? Math.round((date.getTime() - prev.getTime()) / 864e5) : 0;
    const bridged = prev && gap > 1 && Array.from({ length: gap - 1 }, (_, i) => fz.has(dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - i - 1)))).every(Boolean);
    run = prev && (gap === 1 || bridged) ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = date;
  }
  const total = Object.values(days).reduce((a, b) => a + b, 0);
  return { current, longest, total, today: days[dayKey()] ?? 0, activeDays: keys.length };
}

// ---------- freeze days ----------

const parseDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};


/** Days a free freeze takes to come back after it was used. */
export const FREEZE_DAYS = 15;
const daysBetween = (a: Date, b: Date) => Math.floor((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5);

/**
 * Is the free freeze day ready? It is used once, and comes back 15 days after that. Freezes paid for from the won bonus
 * (blocks from the games, feedback) do not count against it.
 */
export function freezeStatus(f: FreezeState = state.freeze) {
  const own = f.used.filter((k) => !(f.paid ?? []).includes(k)).map(parseDay);
  const last = own.length ? own.reduce((a, b) => (a > b ? a : b)) : null;
  const since = last ? daysBetween(new Date(), last) : Infinity;
  const weekly = since >= FREEZE_DAYS; // (kept under its old name: "the free one is ready")
  return { weekly, back: weekly ? 0 : FREEZE_DAYS - since, bonus: f.bonus, available: (weekly ? 1 : 0) + f.bonus, blocks: f.blocks ?? 0 };
}

/**
 * Winning a game level earns one block (one a day). Five blocks make a freeze day.
 * Returns what happened, so the screen can say it.
 */
export function earnBlock(): { ok: boolean; blocks: number; freeze: boolean; reason?: string } {
  const f = state.freeze;
  const today = dayKey();
  if (f.blockDay === today) return { ok: false, blocks: f.blocks ?? 0, freeze: false, reason: 'You already won today’s block: come back tomorrow for another.' };
  const blocks = (f.blocks ?? 0) + 1;
  if (blocks >= 5) {
    saveFreeze({ ...f, blocks: 0, blockDay: today, bonus: f.bonus + 1 });
    return { ok: true, blocks: 0, freeze: true };
  }
  saveFreeze({ ...f, blocks, blockDay: today });
  return { ok: true, blocks, freeze: false };
}

/**
 * Spends freeze days on the days that were missed, once, automatically. The streak has to have been alive just before the gap,
 * and there must be a freeze for every missed day (a gap of two days needs two): otherwise the streak is simply over and nothing
 * is spent. The free freeze goes first, then the ones that were won. What was spent is remembered in `pending`, so the reader is
 * told the next time the app is open even if it was closed when the day was saved.
 */
export function applyFreeze() {
  const { days, freeze } = state;
  const counts = (k: string) => (days[k] ?? 0) >= COUNT_MS;
  const live = (k: string) => counts(k) || freeze.used.includes(k);
  const d = new Date();
  d.setDate(d.getDate() - 1); // today is not over: it is never "missed" yet
  const missed: string[] = [];
  for (let i = 0; i < 14 && !live(dayKey(d)); i++) {
    missed.push(dayKey(d));
    d.setDate(d.getDate() - 1);
  }
  if (!missed.length || !live(dayKey(d))) return; // nothing missed, or no streak to save
  const st = freezeStatus(freeze);
  if (st.available < missed.length) return;
  const used = [...freeze.used];
  const paid = [...(freeze.paid ?? [])];
  let bonus = freeze.bonus;
  let free = st.weekly;
  for (const k of [...missed].reverse()) {
    used.push(k);
    if (free) free = false;
    else {
      paid.push(k);
      bonus--;
    }
  }
  saveFreeze({ ...freeze, used, paid, bonus, pending: [...(freeze.pending ?? []), ...missed] });
}

/** The reader has been told about the freeze days that were spent. */
export function ackFreeze() {
  if (state.freeze.pending?.length) saveFreeze({ ...state.freeze, pending: [] });
}

/** Gives the reader an extra freeze day (e.g. a thank-you for feedback). */
export function grantFreeze(n = 1) {
  saveFreeze({ ...state.freeze, bonus: state.freeze.bonus + n });
}

function saveFreeze(freeze: FreezeState) {
  db.put('kv', 'freeze', freeze);
  // a fresh `days` object makes everything that shows the streak redraw
  set({ freeze, days: { ...state.days } });
}
