// What the PDF engine expects of the browser and an Android WebView from before 2024 does not have yet: without it no PDF opens there.
// Loaded first by the page (main.tsx) and by the engine's worker (formats/pdf.worker.ts).
type Resolvers<T> = { promise: Promise<T>; resolve: (v: T | PromiseLike<T>) => void; reject: (e?: unknown) => void };
const P = Promise as unknown as { withResolvers?: <T>() => Resolvers<T> };
P.withResolvers ??= function <T>() {
  let resolve!: Resolvers<T>['resolve'];
  let reject!: Resolvers<T>['reject'];
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

const A = AbortSignal as unknown as { any?: (l: Iterable<AbortSignal>) => AbortSignal };
A.any ??= (list) => {
  const c = new AbortController();
  for (const s of list) {
    if (s.aborted) {
      c.abort(s.reason);
      break;
    }
    s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal });
  }
  return c.signal;
};

// a buffer handed on without copying; copied where the browser cannot
const B = ArrayBuffer.prototype as unknown as Record<string, (this: ArrayBuffer, n?: number) => ArrayBuffer>;
for (const k of ['transfer', 'transferToFixedLength'])
  if (!B[k])
    Object.defineProperty(B, k, {
      configurable: true,
      writable: true,
      value(this: ArrayBuffer, n = this.byteLength) {
        const out = new ArrayBuffer(n);
        new Uint8Array(out).set(new Uint8Array(this, 0, Math.min(n, this.byteLength)));
        return out;
      },
    });

// "for await (… of stream)"
const S = ReadableStream.prototype as unknown as Record<symbol, unknown>;
S[Symbol.asyncIterator] ??= async function* (this: ReadableStream) {
  const r = this.getReader();
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) return;
      yield value;
    }
  } finally {
    r.releaseLock();
  }
};

for (const C of [Response, Blob]) {
  const p = C.prototype as unknown as { bytes?: () => Promise<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> };
  p.bytes ??= async function () {
    return new Uint8Array(await this.arrayBuffer());
  };
}
export {};
