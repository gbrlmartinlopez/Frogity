// Where news and articles are kept on the phone: a database of their own, with a hard limit, so they can never fill it. The oldest go
// first, and nothing stays longer than a few days. (Not part of the library: never in a backup, never copied to the files folder.)
export interface Saved {
  /** the article's text, or a small picture */
  v: unknown;
  at: number;
  bytes: number;
  /** part of the day saved for reading without a connection (kept before anything else) */
  day?: boolean;
}
export const NEWS_LIMIT = 25_000_000;
const KEEP_MS = 3 * 864e5;

let dbp: Promise<IDBDatabase> | null = null;
const open = () =>
  (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('frogity-news', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items');
    r.onsuccess = () => res(r.result);
    r.onerror = () => ((dbp = null), rej(r.error));
  }));
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction('items', mode);
  return new Promise((res, rej) => {
    const q = f(tx.objectStore('items'));
    tx.oncomplete = () => res(q.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
export const getSaved = <T>(key: string): Promise<(Saved & { v: T }) | undefined> => run('readonly', (s) => s.get(key)).catch(() => undefined) as Promise<(Saved & { v: T }) | undefined>;
export const putSaved = (key: string, v: unknown, bytes: number, day = false) => run('readwrite', (s) => s.put({ v, at: Date.now(), bytes, day } satisfies Saved, key)).then(() => {});

async function all(): Promise<{ key: string; at: number; bytes: number; day?: boolean }[]> {
  const tx = (await open()).transaction('items', 'readonly');
  return new Promise((res, rej) => {
    const out: { key: string; at: number; bytes: number; day?: boolean }[] = [];
    const q = tx.objectStore('items').openCursor();
    q.onsuccess = () => {
      const c = q.result;
      if (!c) return res(out);
      const s = c.value as Saved;
      out.push({ key: String(c.key), at: s.at, bytes: s.bytes, day: s.day });
      c.continue();
    };
    q.onerror = () => rej(q.error);
  });
}
export async function savedInfo(): Promise<{ bytes: number; keys: Set<string>; articles: number }> {
  const l = (await all().catch(() => [])).filter((x) => x.day);
  return { bytes: l.reduce((n, x) => n + x.bytes, 0), keys: new Set(l.map((x) => x.key)), articles: l.filter((x) => x.key.startsWith('a:')).length };
}
const drop = async (keys: string[]) => {
  if (!keys.length) return;
  const tx = (await open()).transaction('items', 'readwrite');
  for (const k of keys) tx.objectStore('items').delete(k);
  await new Promise<void>((res) => (tx.oncomplete = tx.onerror = tx.onabort = () => res()));
};
/** Keeps the store small: what is old goes, then the oldest until it fits. `keep`: the day just saved; the day before it goes too. */
export async function tidyNews(keep?: Set<string>, limit = NEWS_LIMIT) {
  const l = await all().catch(() => []);
  const gone = l.filter((x) => Date.now() - x.at > KEEP_MS || (keep && x.day && !keep.has(x.key)));
  const rest = l.filter((x) => !gone.includes(x)).sort((a, b) => Number(!!b.day) - Number(!!a.day) || b.at - a.at);
  let n = 0;
  for (const x of rest) if ((n += x.bytes) > limit) gone.push(x);
  await drop(gone.map((x) => x.key));
}
export const clearNews = async () => drop((await all().catch(() => [])).filter((x) => x.day).map((x) => x.key));
