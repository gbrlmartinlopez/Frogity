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
export {};
