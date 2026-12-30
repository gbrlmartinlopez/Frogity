// Speech already made, kept on the phone: the place you stopped at, and what was prepared ahead of it, start at once the next time,
// even before the voice has been loaded again. In a database of its own, never more than LIMIT; the longest unused goes first.
export interface Speech {
  samples: Float32Array;
  rate: number;
  ms?: number;
}
interface Row {
  k: string;
  pcm: Int16Array;
  rate: number;
  at: number;
  bytes: number;
}
const LIMIT = 60_000_000; // about twenty minutes of speech

let dbP: Promise<IDBDatabase> | null = null;
function open() {
  dbP ??= new Promise<IDBDatabase>((res, rej) => {
    const q = indexedDB.open('frogity-speech', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('speech', { keyPath: 'k' }).createIndex('at', 'at');
    q.onsuccess = () => {
      q.result.onversionchange = () => (q.result.close(), (dbP = null));
      res(q.result);
    };
    q.onerror = () => rej(q.error);
  }).catch((e) => {
    dbP = null;
    throw e;
  });
  return dbP;
}
const done = <T>(q: IDBRequest<T>) => new Promise<T>((res, rej) => ((q.onsuccess = () => res(q.result)), (q.onerror = () => rej(q.error))));

export async function getSpeech(k: string): Promise<Speech | null> {
  try {
    const s = (await open()).transaction('speech', 'readwrite').objectStore('speech');
    const r = (await done(s.get(k))) as Row | undefined;
    if (!r) return null;
    s.put({ ...r, at: Date.now() });
    const f = new Float32Array(r.pcm.length);
    for (let i = 0; i < f.length; i++) f[i] = r.pcm[i] / 32768;
    return { samples: f, rate: r.rate };
  } catch {
    return null;
  }
}

let total = -1;
export async function putSpeech(k: string, v: Speech) {
  try {
    const pcm = new Int16Array(v.samples.length);
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v.samples[i] * 32767)));
    const d = await open();
    await done(d.transaction('speech', 'readwrite').objectStore('speech').put({ k, pcm, rate: v.rate, at: Date.now(), bytes: pcm.byteLength } satisfies Row));
    if (total >= 0) total += pcm.byteLength;
    if (total < 0 || total > LIMIT) await tidy(d);
  } catch {
    /* no room, or private mode: it is only made again */
  }
}
/** Lets the oldest go until there is some room again. */
function tidy(d: IDBDatabase) {
  return new Promise<void>((res) => {
    const tx = d.transaction('speech', 'readwrite');
    const seen: { k: IDBValidKey; bytes: number }[] = [];
    let sum = 0;
    const cur = tx.objectStore('speech').index('at').openCursor(null, 'prev');
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      const b = (c.value as Row).bytes;
      seen.push({ k: c.primaryKey, bytes: b });
      if (sum + b > LIMIT * 0.85) c.delete();
      else sum += b;
      c.continue();
    };
    tx.oncomplete = () => ((total = sum), res());
    tx.onerror = tx.onabort = () => res();
  });
}
export async function clearSpeech() {
  try {
    await done((await open()).transaction('speech', 'readwrite').objectStore('speech').clear());
    total = 0;
  } catch {
    /* nothing to clear */
  }
}
