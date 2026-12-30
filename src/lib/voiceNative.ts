// The natural voices on Android: kept as files by the app and run by the phone itself (VoicePlugin.java), several times faster than
// the page can. Everywhere else, and on a phone whose engine cannot be loaded, the page makes the speech as before (neural.ts).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNative } from './native';

export interface VoiceFile {
  name: string;
  size: number;
}
export interface VoicePlugin {
  info(): Promise<{ available: boolean; why: string; threads: number; dir: string; files: VoiceFile[] }>;
  download(o: { key: string; files: { name: string; urls: string[] }[] }): Promise<void>;
  stopDownload(o: { key: string }): Promise<void>;
  put(o: { name: string; data: string; first: boolean; last: boolean }): Promise<void>;
  remove(o: { names: string[] }): Promise<void>;
  load(o: { name: string }): Promise<{ config: string; ms: number }>;
  run(o: { name: string; ids: number[]; sid: number; scales: number[] }): Promise<{ pcm: string; ms: number }>;
  unload(): Promise<void>;
  addListener(event: 'progress', cb: (e: { key: string; got: number }) => void): Promise<PluginListenerHandle>;
}

const real = isNative ? registerPlugin<VoicePlugin>('Voice') : null;
/** (tests put a stand-in here) */
const plugin = (): VoicePlugin | null => real ?? (import.meta.env.DEV ? (window as unknown as { __voicePlugin?: VoicePlugin }).__voicePlugin ?? null : null);

let asked: Promise<VoicePlugin | null> | null = null;
/** The phone's own engine, or null where there is none. */
export function nativeVoice(): Promise<VoicePlugin | null> {
  asked ??= (async () => {
    const p = plugin();
    if (!p) return null;
    try {
      const i = await p.info();
      if (!i.available) console.warn('[voice] the phone’s engine is not available:', i.why);
      return i.available ? p : null;
    } catch (e) {
      console.warn('[voice] no engine', e);
      return null;
    }
  })();
  return asked;
}

export const filesOf = async (p: VoicePlugin) => new Map((await p.info()).files.map((f) => [f.name, f.size]));

/** One of the engine's files, for the page to read. */
export async function readNative(p: VoicePlugin, name: string): Promise<ArrayBuffer> {
  const dir = (await p.info()).dir;
  const r = await fetch(Capacitor.convertFileSrc(`${dir}/${name}`));
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.arrayBuffer();
}

const b64 = (b: ArrayBuffer) => {
  const u = new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
};
/** Moves a file from the page's store to the app's (a voice downloaded by an earlier version). */
export async function moveIn(p: VoicePlugin, name: string, file: File) {
  const STEP = 1_500_000;
  for (let at = 0; at < file.size; at += STEP) await p.put({ name, data: b64(await file.slice(at, at + STEP).arrayBuffer()), first: at === 0, last: at + STEP >= file.size });
}

/** 16-bit samples in base64 → what the player takes */
export function pcmOf(data: string): Float32Array {
  const s = atob(data);
  const n = s.length >> 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8);
    out[i] = (v >= 0x8000 ? v - 0x10000 : v) / 32768;
  }
  return out;
}
