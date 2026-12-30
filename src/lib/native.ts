import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getState } from './store';

export const isNative = Capacitor.isNativePlatform();

// ------------------------------------------------------------------ haptics
let hapticsMod: typeof import('@capacitor/haptics') | null = null;
export async function tap(style: 'light' | 'medium' | 'select' = 'light') {
  if (!getState().settings.haptics) return;
  try {
    if (isNative) {
      hapticsMod ??= await import('@capacitor/haptics');
      if (style === 'select') await hapticsMod.Haptics.selectionChanged();
      else await hapticsMod.Haptics.impact({ style: style === 'medium' ? hapticsMod.ImpactStyle.Medium : hapticsMod.ImpactStyle.Light });
    } else navigator.vibrate?.(style === 'medium' ? 12 : 6);
  } catch {
    /* no haptics */
  }
}

// ------------------------------------------------------------------ files coming from other apps ("Open with…")
export interface IncomingFile {
  path: string;
  name: string;
  mime: string;
}
export interface LinkedFile {
  uri: string;
  name: string;
  mime: string;
  size: number;
  modified: number;
}
interface IncomingPlugin {
  pickFiles(): Promise<{ files: LinkedFile[] }>;
  pickFolder(): Promise<{ uri?: string; name?: string }>;
  listFolder(o: { uri: string }): Promise<{ files: LinkedFile[] }>;
  readUri(o: { uri: string; name: string }): Promise<{ path: string }>;
  readRange(o: { uri: string; pos: number; len: number }): Promise<{ data: string }>;
  setNativeSelectionMenu(o: { enabled: boolean }): Promise<void>;
  fontScale(): Promise<{ scale: number }>;
  review(): Promise<{ ok: boolean }>;
  getPending(): Promise<{ files: IncomingFile[] }>;
  addListener(event: 'file', cb: (f: { files: IncomingFile[] }) => void): Promise<PluginListenerHandle>;
}
const Incoming = registerPlugin<IncomingPlugin>('Incoming');

export const pickFilesNative = () => Incoming.pickFiles().then((r) => r.files ?? []);
export const pickFolderNative = () => Incoming.pickFolder();
export const listFolderNative = (uri: string) => Incoming.listFolder({ uri }).then((r) => r.files ?? []);
export async function readUriBlob(uri: string, name: string, mime: string): Promise<Blob> {
  const { path } = await Incoming.readUri({ uri, name });
  const res = await fetch(Capacitor.convertFileSrc(path));
  if (!res.ok) throw new Error('Couldn’t open that file: it may have been moved or deleted.');
  const b = await res.blob();
  return new Blob([b], { type: mime || b.type });
}

/** A few bytes of a picked file, read in place (for archives too big to copy). */
export async function readUriRange(uri: string, pos: number, len: number): Promise<Uint8Array> {
  const { data } = await Incoming.readRange({ uri, pos, len });
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Android's own Copy / Select-all popup: off while reading (we show our own menu), on inside text boxes. */
export function manageSelectionMenu() {
  if (!isNative) return;
  let on = false;
  const set = (v: boolean) => {
    if (v === on) return;
    on = v;
    Incoming.setNativeSelectionMenu({ enabled: v }).catch(() => {});
  };
  set(false);
  Incoming.setNativeSelectionMenu({ enabled: false }).catch(() => {});
  const editable = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches('input, textarea, [contenteditable="true"]') || !!t.closest('input, textarea'));
  document.addEventListener('focusin', (e) => set(editable(e.target)));
  document.addEventListener('focusout', () => set(false));
}

export async function readIncoming(f: IncomingFile): Promise<Blob> {
  const res = await fetch(Capacitor.convertFileSrc(f.path));
  const b = await res.blob();
  return new Blob([b], { type: f.mime || b.type });
}

export async function listenIncoming(cb: (files: IncomingFile[]) => void) {
  if (!isNative) return () => {};
  try {
    const pending = await Incoming.getPending();
    if (pending.files?.length) cb(pending.files);
    const h = await Incoming.addListener('file', (e) => e.files?.length && cb(e.files));
    return () => h.remove();
  } catch (e) {
    console.warn('incoming plugin unavailable', e);
    return () => {};
  }
}

// ------------------------------------------------------------------ save / share
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** Saves into Documents/Frogity on Android (falls back to the share sheet), or downloads on the web. */
export async function saveFile(blob: Blob, name: string): Promise<string> {
  if (!isNative) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return 'Downloaded';
  }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const data = await toBase64(blob);
  try {
    await Filesystem.writeFile({ path: `Frogity/${name}`, data, directory: Directory.Documents, recursive: true });
    return 'Saved to Documents/Frogity';
  } catch {
    await shareFile(blob, name);
    return 'Shared';
  }
}

export async function shareFile(blob: Blob, name: string, text?: string) {
  if (!isNative) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: name, text });
    else await saveFile(blob, name);
    return;
  }
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const data = await toBase64(blob);
  const res = await Filesystem.writeFile({ path: `share/${name}`, data, directory: Directory.Cache, recursive: true });
  await Share.share({ title: name, text, files: [res.uri] });
}

export async function shareText(text: string, title?: string) {
  if (isNative) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ text, title });
  } else if (navigator.share) await navigator.share({ text, title });
  else await navigator.clipboard?.writeText(text);
}

/** The phone's own font size (1 = normal). */
export const phoneFontScale = () => (isNative ? Incoming.fontScale().then((r) => r.scale, () => 1) : Promise.resolve(1));

// ------------------------------------------------------------------ system chrome
export async function setStatusBar(dark: boolean, color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  if (!isNative) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor?.({ color }).catch(() => {});
  } catch {
    /* ignore */
  }
}

type BackHandler = () => boolean; // return true if handled
const backStack: BackHandler[] = [];
export function onBack(h: BackHandler) {
  backStack.push(h);
  return () => {
    const i = backStack.lastIndexOf(h);
    if (i >= 0) backStack.splice(i, 1);
  };
}
/** back was pressed with nothing left to close: the main screen decides (ExitSheet) */
export const EXIT_EVENT = 'frogity:exit';
export const leaveApp = () => void (isNative && import('@capacitor/app').then(({ App }) => App.minimizeApp()));

/** Google's own rating card (it decides by itself whether to appear). False when there is none on this phone. */
export async function askReview(): Promise<boolean> {
  if (!isNative) return false;
  return Incoming.review().then((r) => !!r.ok, () => false);
}

export async function initBackButton() {
  const handle = () => {
    for (let i = backStack.length - 1; i >= 0; i--) if (backStack[i]()) return true;
    return false;
  };
  if (isNative) {
    const { App } = await import('@capacitor/app');
    App.addListener('backButton', () => {
      if (!handle()) window.dispatchEvent(new Event(EXIT_EVENT));
    });
  } else {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') handle();
    });
  }
}

export async function openExternal(url: string) {
  if (/^(mailto|tel):/i.test(url)) location.href = url;
  else window.open(url, '_blank', 'noopener');
}

// ------------------------------------------------------------------ "now reading" player (lock screen, notification, keeps going with the screen off)
interface ListenPlugin {
  start(o: { title: string; subtitle: string; playing: boolean; cover?: string }): Promise<void>;
  update(o: { title?: string; subtitle?: string; playing?: boolean }): Promise<void>;
  stop(): Promise<void>;
  output(): Promise<AudioOut>;
  addListener(event: 'action', cb: (e: { action: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'output', cb: (e: AudioOut) => void): Promise<PluginListenerHandle>;
}
/** where the sound goes: Bluetooth headphones (with their name), a wired pair, something plugged in, or the phone's speaker */
export interface AudioOut {
  kind: 'bluetooth' | 'wired' | 'external' | 'speaker';
  name: string;
}
const Listen = registerPlugin<ListenPlugin>('Listen');
export const mediaStart = (o: Parameters<ListenPlugin['start']>[0]) => (isNative ? Listen.start(o).catch(() => {}) : Promise.resolve());
export const mediaUpdate = (o: Parameters<ListenPlugin['update']>[0]) => (isNative ? Listen.update(o).catch(() => {}) : Promise.resolve());
export const mediaStop = () => (isNative ? Listen.stop().catch(() => {}) : Promise.resolve());
/**
 * Follows where the sound is going (headphones put on or taken off). Only the app can tell: in a browser `cb` is never called.
 */
export function watchAudioOut(cb: (o: AudioOut) => void): () => void {
  if (!isNative) return () => {};
  let h: PluginListenerHandle | null = null;
  let gone = false;
  Listen.output().then((o) => !gone && cb(o), () => {});
  Listen.addListener('output', (o) => !gone && cb(o)).then(
    (x) => {
      if (gone) void x.remove();
      else h = x;
    },
    () => {},
  );
  return () => {
    gone = true;
    h?.remove();
  };
}
export async function onMediaAction(cb: (action: string) => void) {
  if (!isNative) return () => {};
  try {
    const h = await Listen.addListener('action', (e) => cb(e.action));
    return () => h.remove();
  } catch {
    return () => {};
  }
}

// ------------------------------------------------------------------ the app's own icon (classic, or the gradient one earned with a first full week)
type IconId = 'classic' | 'gradient' | 'kid' | 'gradient-kid';
interface AppIconPlugin {
  get(): Promise<{ icon: IconId }>;
  set(o: { icon: IconId }): Promise<{ icon: IconId }>;
}
const AppIcon = registerPlugin<AppIconPlugin>('AppIcon');
export const appIconSet = (icon: IconId) => (isNative ? AppIcon.set({ icon }).then(() => true, () => false) : Promise.resolve(false));
export const appIconGet = () => (isNative ? AppIcon.get().then((r) => r.icon, () => undefined) : Promise.resolve(undefined));

// ------------------------------------------------------------------ home-screen widgets
export type WidgetAction = 'stats' | 'add' | 'scan' | 'continue';
interface WidgetPlugin {
  update(o: { day: string; streak: number; today: number; goal: number; week: string; heat: string; docId: string; bookTitle: string; bookPct: number; cover?: string }): Promise<void>;
  getAction(): Promise<{ action: string; doc: string }>;
  addListener(event: 'action', cb: (e: { action: string; doc: string }) => void): Promise<PluginListenerHandle>;
}
const Widget = registerPlugin<WidgetPlugin>('Widget');
export const widgetUpdate = (o: Parameters<WidgetPlugin['update']>[0]) => (isNative ? Widget.update(o).catch(() => {}) : Promise.resolve());
/** A tap on a home-screen widget (the streak, ▶ continue, + add, ▣ scan) arrives here, also if it started the app. */
export async function onWidgetAction(cb: (action: WidgetAction, doc: string) => void) {
  if (!isNative) return () => {};
  try {
    const p = await Widget.getAction();
    if (p.action) cb(p.action as WidgetAction, p.doc);
    const h = await Widget.addListener('action', (e) => e.action && cb(e.action as WidgetAction, e.doc));
    return () => h.remove();
  } catch {
    return () => {};
  }
}
