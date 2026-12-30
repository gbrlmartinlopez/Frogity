import { tr, useLang } from './lib/i18n';
import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { init, restored, useStore, updateSettings, getState, dayKey, applyFreeze, ackFreeze, streakInfo, patchDoc } from './lib/store';
import * as db from './lib/db';
import { docsWord } from './lib/cheer';
import { ExitSheet } from './ui/ExitSheet';
import { importFile, importText, upgradeCovers } from './lib/library';
import { appIconGet, appIconSet, askReview, initBackButton, isNative, listenIncoming, manageSelectionMenu, readIncoming, setStatusBar, tap, widgetUpdate, onWidgetAction } from './lib/native';
import { glyphFor } from './lib/glyphs';
import { linkFolder, linkPickedFiles, rescanAll } from './lib/linked';
import type { DocMeta } from './lib/types';
import { Library } from './screens/Library';
import { Reader } from './reader/Reader';
import { StatsBubble } from './screens/Stats';
import { AddSheet } from './screens/AddSheet';
const Discover = lazy(() => import('./screens/Discover').then(m => ({ default: m.Discover })));
const Interesting = lazy(() => import('./screens/Interesting').then(m => ({ default: m.Interesting })));
import { JobsHost } from './screens/ScanBadge';
import { resumeScans } from './lib/scan';

import { isGuide } from './lib/harvest';
import { refreshReminder } from './lib/reminders';
import { OPEN_SAVE_EVENT, Saved } from './screens/Saved';
import { importUrl, looksLikeUrl } from './lib/links';
const Settings = lazy(() => import('./screens/Settings').then(m => ({ default: m.Settings })));
const About = lazy(() => import('./screens/About').then(m => ({ default: m.About })));
import { RateSheet } from './screens/RateSheet';

import { Tour } from './screens/Tour';
import { initWorkNotice, liquidReady } from './lib/workNotice';
import { WeekAward, weekAwardDue } from './screens/WeekAward';
import { WhatsNew } from './screens/WhatsNew';
import { ZimSheet, type ZimFile } from './screens/ZimSheet';
import { markVersionSeen, shouldShowWhatsNew } from './lib/changelog';
import { Onboarding, type Finish } from './screens/Onboarding';
const ConvertSheet = lazy(() => import('./screens/Convert').then(m => ({ default: m.ConvertSheet })));
const ScanSheet = lazy(() => import('./screens/Scan').then(m => ({ default: m.ScanSheet })));
import { PixelLoader, Toasts, toast } from './ui/kit';
import welcome from './samples/welcome.md?raw';

/** A small JPEG of a picture, as base64 (for the widgets). */
async function thumbB64(b: Blob, side: number): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(b);
    const k = side / Math.max(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  } catch {
    return undefined;
  }
}

export default function App() {
  // a Liquid view that took a long time to make says so when it is ready: a message here, and a notification if the app is in the background
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; title: string; ms: number }>).detail;
      if (d.ms >= 15_000) liquidReady(d.title);
    };
    window.addEventListener('frogity:ready', on);
    return () => window.removeEventListener('frogity:ready', on);
  }, []);
  useLang();
  const [startupError, setStartupError] = useState('');
  const boot = () => { setStartupError(''); void init().catch(e => setStartupError(e.message || 'Storage unavailable')); };
  const ready = useStore((s) => s.ready);
  const docs = useStore((s) => s.docs);
  const appTheme = useStore((s) => s.settings.appTheme);
  const onboarded = useStore((s) => s.settings.onboarded);
  // the library was wiped by the system and put back from the saved copy: say so once
  useEffect(() => { if (ready && restored > 0) toast(tr('Your library was restored after the phone cleared its storage.')); }, [ready]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [stats, setStats] = useState(false);
  const [reward, setReward] = useState<string | null>(null);
  const [rate, setRate] = useState(false);
  const [tour, setTour] = useState(false);
  // until the home-screen tour has started, taps on the page do nothing (they would open things the tour then points past)
  const [tourWait, setTourWait] = useState(false);
  useEffect(() => {
    void db.get<string>('kv', 'tour').then((t) => t === 'pending' && setTourWait(true));
  }, []);
  useEffect(() => {
    if (tour) setTourWait(false);
    if (!tourWait) return;
    // never a trap: if the tour cannot start, the page is free again after a few seconds
    const t = setTimeout(() => setTourWait(false), 6000);
    return () => clearTimeout(t);
  }, [tour, tourWait]);
  const [settings, setSettings] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedAt, setSavedAt] = useState<{ docId: string; tab: 'saves' | 'chars' } | null>(null);
  const [convert, setConvert] = useState<{ doc: DocMeta; root?: HTMLElement | null } | null>(null);
  const [scanFiles, setScanFiles] = useState<File[] | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  useEffect(() => {
    const f = () => setAboutOpen(true);
    window.addEventListener('frogity:about', f);
    return () => window.removeEventListener('frogity:about', f);
  }, []);
  const [importing, setImporting] = useState<string | null>(null);
  const [zimFile, setZimFile] = useState<ZimFile | null>(null);
  // articles opened from an archive (or from a link in another article): Back returns to where the reader came from
  const backStack = useRef<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [discover, setDiscover] = useState<false | { q?: string }>(false);
  const [interesting, setInteresting] = useState(false);
  const linkAbort = useRef<AbortController | null>(null);
  const [linkBusy, setLinkBusy] = useState<string | null>(null);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);

  useEffect(() => {
    boot();
    initWorkNotice();
    initBackButton();
    manageSelectionMenu();
  }, []);

  // app theme (light / dark / system)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = appTheme === 'dark' || (appTheme === 'system' && mq.matches);
      document.documentElement.dataset.appTheme = dark ? 'dark' : 'light';
      // the reading page follows: a dark app reads on a dark page, a light one on a light page (each remembers the one you chose)
      const s = getState().settings;
      const isDark = (t: string) => t === 'dusk' || t === 'night';
      const want = s.readerFor?.[dark ? 'dark' : 'light'] ?? (isDark(s.readerTheme) === dark ? s.readerTheme : dark ? 'night' : 'paper');
      // only once the saved settings are in: before that, writing would save the defaults over them
      if (getState().ready && want !== s.readerTheme) void updateSettings({ readerTheme: want });
      if (!openId) setStatusBar(dark, dark ? '#0d0d0d' : '#efeeec');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [appTheme, openId, ready]);

  const addFiles = useCallback(async (files: { blob: Blob; name: string }[], openFirst: boolean) => {
    let first: DocMeta | null = null;
    for (const f of files) {
      setImporting(f.name);
      try {
        // a shared link arrives as a tiny text file: save the page instead
        if (f.blob.size < 2048 && /\.txt$/i.test(f.name)) {
          const t = (await f.blob.text()).trim();
          if (looksLikeUrl(t)) {
            const m = await importUrl(t);
            first ??= m;
            continue;
          }
        }
        // a Kiwix archive (Wikipedia, Gutenberg… offline) goes on the shelf like a book; one too big to keep in the
        // browser is opened for this visit only, and what is picked from it goes on the shelf
        if (/\.zim$/i.test(f.name) || (f.blob.size > 80 && new DataView(await f.blob.slice(0, 4).arrayBuffer()).getUint32(0, true) === 72173914)) {
          if (f.blob.size > 450_000_000) {
            setZimFile(f);
            continue;
          }
          const m = await importFile(f.blob, /\.zim$/i.test(f.name) ? f.name : f.name + '.zim', { kind: 'zim' });
          first ??= m;
          continue;
        }
        const m = await importFile(f.blob, f.name);
        first ??= m;
      } catch (e) {
        console.error(e);
        toast(`Couldn't import ${f.name}`);
      }
    }
    setImporting(null);
    if (first) {
      tap();
      if (openFirst) setOpenId(first.id);
      else toast(files.length > 1 ? `Added ${files.length} files` : 'Added to your shelf');
    }
  }, []);

  const closeDoc = useCallback(() => setOpenId(backStack.current.pop() ?? null), []);
  useEffect(() => {
    if (!openId) backStack.current = [];
    const d = openId ? getState().docs.find((x) => x.id === openId) : undefined;
    if (d?.kind === 'zim') void patchDoc(d.id, { openedAt: Date.now() }, true);
  }, [openId]);

  // a link in an article from an archive on the shelf: the linked article opens (taken from the archive the first time)
  useEffect(() => {
    const go = async (e: Event) => {
      const { archive, ref, from } = (e as CustomEvent<{ archive: string; ref: string; from?: string }>).detail;
      const a = getState().docs.find((d) => d.id === archive && d.kind === 'zim');
      if (!a) return toast(tr('The archive this page came from is no longer on your shelf.'));
      let name = ref;
      try { name = decodeURIComponent(ref).split('/').pop()!.replace(/_/g, ' '); } catch {}
      setImporting(name);
      try {
        const { articleFor } = await import('./lib/zimImport');
        const m = await articleFor(a, ref);
        if (from && from !== m.id) backStack.current.push(from);
        tap();
        setOpenId(m.id);
      } catch (err) {
        toast(tr((err as Error).message || 'Couldn’t open that page.'));
      } finally {
        setImporting(null);
      }
    };
    window.addEventListener('frogity:zim-link', go);
    return () => window.removeEventListener('frogity:zim-link', go);
  }, []);

  const saveLink = async (url: string) => {
    setLinkErr(null);
    if (!looksLikeUrl(url)) return setLinkErr('That doesn’t look like a web address. Try something like example.com/article');
    if (!navigator.onLine) return setLinkErr('You’re offline. Saving a page needs a connection.');
    linkAbort.current?.abort();
    linkAbort.current = new AbortController();
    setLinkBusy('fetching');
    try {
      const m = await importUrl(url, (l) => setLinkBusy(l), linkAbort.current.signal);
      setAddOpen(false);
      tap();
      toast('Saved to your shelf');
      setOpenId(m.id);
    } catch (e) {
      const msg = (e as Error).message || 'Couldn’t save that page.';
      setLinkErr(/Failed to fetch|NetworkError|Load failed/i.test(msg) ? 'Couldn’t reach that site. Check the link and your connection.' : msg);
    } finally {
      setLinkBusy(null);
    }
  };

  // files shared / "opened with" from other Android apps
  useEffect(() => {
    if (!ready) return;
    let off = () => {};
    listenIncoming(async (incoming) => {
      const files = await Promise.all(incoming.map(async (f) => ({ blob: await readIncoming(f), name: f.name })));
      // reopen if we already have the same file
      const known = files.length === 1 ? docs.find((d) => d.fileName === files[0].name && d.size === files[0].blob.size) : undefined;
      if (known) setOpenId(known.id);
      else addFiles(files, true);
    }).then((o) => (off = o));
    return () => off();
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // covers made by older versions get rebuilt quietly, one at a time
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => upgradeCovers(), 5000);
    return () => clearTimeout(t);
  }, [ready]);

  // keep linked folders fresh (new files appear, deleted ones go)
  useEffect(() => {
    if (ready && isNative) rescanAll().then((n) => n && toast(`${n} new document${n === 1 ? '' : 's'} found`));
  }, [ready]);

  const pickFiles = async () => {
    if (!isNative) return fileIn.current?.click();
    try {
      const added = await linkPickedFiles();
      if (added.length === 1) setOpenId(added[0].id);
      else if (added.length) toast(`Added ${added.length} ${added.length === 1 ? 'file' : 'files'}: nothing was copied`);
    } catch (e) {
      toast((e as Error).message || 'Couldn’t open the file picker');
    }
  };
  const pickFolder = async () => {
    try {
      const r = await linkFolder();
      if (r.folder) toast(r.added ? `Linked “${r.folder.name}” · ${docsWord(r.added)}` : `Linked “${r.folder.name}” · nothing new`);
    } catch (e) {
      toast((e as Error).message || 'Couldn’t read that folder');
    }
  };

  // Saved: from a highlight's notice, Home, Settings; and from a card back into its book
  useEffect(() => {
    const show = (e: Event) => {
      const d = (e as CustomEvent<{ docId?: string; tab?: 'saves' | 'chars' } | undefined>).detail;
      setSavedAt(d?.docId ? { docId: d.docId, tab: d.tab ?? 'saves' } : null);
      setSaved(true);
    };
    const go = (e: Event) => {
      const d = (e as CustomEvent<{ docId: string; id: string }>).detail;
      if (!d) return;
      try {
        sessionStorage.setItem('jump:h:' + d.docId, d.id);
      } catch {
        /* private mode */
      }
      setSettings(false);
      setOpenId(d.docId);
    };
    window.addEventListener('frogity:show-saves', show);
    window.addEventListener(OPEN_SAVE_EVENT, go);
    return () => {
      window.removeEventListener('frogity:show-saves', show);
      window.removeEventListener(OPEN_SAVE_EVENT, go);
    };
  }, []);

  // what the reader chose to keep on the phone (dictionaries, natural voices): fetched quietly once the welcome is done, and
  // again on each start for anything an interrupted download left out
  useEffect(() => {
    if (!ready || !onboarded) return;
    const go = () => void import('./lib/downloads').then((d) => d.runPlan());
    const t = window.setTimeout(go, 4000);
    // the connection came back: what it cut off goes on
    window.addEventListener('online', go);
    return () => {
      clearTimeout(t);
      window.removeEventListener('online', go);
    };
  }, [ready, onboarded]);

  // the day's news, for the hours without a connection (only when turned on)
  useEffect(() => {
    if (!ready || !onboarded) return;
    let off = () => {};
    let live = true;
    void import('./lib/offlineNews').then((m) => live && (off = m.watchOfflineNews()));
    return () => {
      live = false;
      off();
    };
  }, [ready, onboarded]);

  // plan the evening reminder again whenever things change
  useEffect(() => {
    if (!ready) return;
    const go = () => refreshReminder();
    go();
    document.addEventListener('visibilitychange', go);
    window.addEventListener('quire:goal', go);
    return () => {
      document.removeEventListener('visibilitychange', go);
      window.removeEventListener('quire:goal', go);
    };
  }, [ready]);

  // today's goal reached → say so; at the end of a day that reached it, the light is awarded
  useEffect(() => {
    if (!ready) return;
    // said once a day, whatever happens after (another book, a changed goal, reading in two places at once)
    const onGoal = () => {
      const today = dayKey();
      try {
        if (localStorage.getItem('goal:told') === today) return;
        localStorage.setItem('goal:told', today);
      } catch {
        /* private mode: say it */
      }
      toast('Goal reached: today’s light is blinking', 'award');
    };
    const checkAward = async () => {
      const s = getState();
      const y = dayKey(new Date(Date.now() - 864e5));
      if ((s.days[y] ?? 0) < s.settings.dailyGoal * 60_000) return;
      const last = await db.get<string>('kv', 'awarded');
      if (last && last >= y) return;
      await db.put('kv', 'awarded', y);
      toast('Yesterday’s light is on your map', 'award', () => {
        setReward(y);
        setStats(true);
      });
    };
    window.addEventListener('quire:goal', onGoal);
    const t = setTimeout(checkAward, 2500);
    const iv = setInterval(checkAward, 60_000);
    document.addEventListener('visibilitychange', checkAward);
    return () => {
      window.removeEventListener('quire:goal', onGoal);
      clearTimeout(t);
      clearInterval(iv);
      document.removeEventListener('visibilitychange', checkAward);
    };
  }, [ready]);

  // after an update: once, the card with what is new in this version
  const [whatsNew, setWhatsNew] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const t = setTimeout(() => {
      void shouldShowWhatsNew(onboarded).then((yes) => live && yes && setWhatsNew(true));
    }, 900);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // a first full week (seven days in a row, each at the goal): the next time the app opens, a card says so and offers the new icons;
  // nothing changes by itself. Otherwise the launcher is kept in step with the reader's choice (a reinstall, a restored phone).
  const [weekCard, setWeekCard] = useState(false);
  useEffect(() => {
    if (!ready || !onboarded) return;
    const s = getState().settings;
    if (isNative)
      appIconGet().then((cur) => {
        const want = s.appIcon ?? 'classic';
        if (cur && cur !== want) void appIconSet(want);
      });
    const t = setTimeout(() => void weekAwardDue().then((due) => due && setWeekCard(true)), 2600);
    return () => clearTimeout(t);
  }, [ready, onboarded]);

  // a missed day is covered by a freeze (the free one, plus any that were won); the check runs when the app opens, when it comes
  // back to the front and every minute (a day can end while it is open)
  useEffect(() => {
    if (!ready) return;
    const check = () => document.visibilityState === 'visible' && applyFreeze();
    document.addEventListener('visibilitychange', check);
    const t = setTimeout(check, 1200);
    const iv = setInterval(check, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      clearTimeout(t);
      clearInterval(iv);
    };
  }, [ready]);
  // ...and the reader is told, in blue, the next time they are here (it stays queued until it has been shown)
  const pendingFreeze = useStore((st) => st.freeze.pending?.length ?? 0);
  useEffect(() => {
    if (!ready || !onboarded || !pendingFreeze) return;
    const t = setTimeout(() => {
      const n = getState().freeze.pending?.length ?? 0;
      if (!n) return;
      const streak = streakInfo(getState().days).current;
      toast(`${n === 1 ? 'A freeze day' : `${n} freeze days`} kept your ${streak}-day streak · shown in blue`, 'ice', () => setStats(true));
      ackFreeze();
    }, 1800);
    return () => clearTimeout(t);
  }, [ready, onboarded, pendingFreeze]);

  // keep the home-screen widgets' numbers fresh (streak, the week, a five-week map, and the book you're on)
  const days = useStore((st) => st.days);
  const dailyGoal = useStore((st) => st.settings.dailyGoal);
  const lastDoc = docs.find((d) => !d.finished && d.progress < 0.995);
  const lastKey = lastDoc ? `${lastDoc.id}:${Math.round(lastDoc.progress * 100)}:${lastDoc.name}` : '';
  const coverSent = useRef('');
  useEffect(() => {
    if (!ready || !isNative) return;
    const t = setTimeout(async () => {
      const st = getState();
      const goalMs = dailyGoal * 60_000;
      const glyphs = (n: number) => {
        let out = '';
        for (let i = n - 1; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          const k = dayKey(d);
          const ms = st.days[k] ?? 0;
          out += ms < 60_000 && st.freeze.used.includes(k) ? '~' : glyphFor(ms, goalMs).ch;
        }
        return out;
      };
      let cover: string | undefined;
      if (lastDoc?.coverId && coverSent.current !== lastDoc.coverId) {
        const b = await db.get<Blob>('blobs', lastDoc.coverId);
        if (b) cover = await thumbB64(b, 150);
        coverSent.current = lastDoc.coverId;
      }
      widgetUpdate({
        day: dayKey(),
        streak: streakInfo(st.days).current,
        today: Math.floor((st.days[dayKey()] ?? 0) / 60_000),
        goal: dailyGoal,
        week: glyphs(7),
        heat: glyphs(35),
        docId: lastDoc?.id ?? '',
        bookTitle: lastDoc?.name ?? '',
        bookPct: Math.round((lastDoc?.progress ?? 0) * 100),
        cover,
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [ready, days, dailyGoal, lastKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // a tap on a home-screen widget: open the streak, add, scan, or carry on with the book
  useEffect(() => {
    if (!ready || !onboarded) return;
    let off = () => {};
    onWidgetAction((a, doc) => {
      if (a === 'stats') setStats(true);
      else if (a === 'add') setAddOpen(true);
      else if (a === 'scan') setAddOpen(true); // the camera needs a tap inside the app (Android won't open it on its own)
      else if (a === 'continue') {
        const d = getState().docs.find((x) => x.id === doc);
        if (d) setOpenId(d.id);
        else setStats(false);
      }
    }).then((f) => (off = f));
    return () => off();
  }, [ready, onboarded]);

  // after the first streak milestone (3 days) ask, once, how it's going — and offer a freeze day for feedback
  const idle = !openId && !stats && !settings && !addOpen && !discover && !interesting && !convert && !scanFiles;
  useEffect(() => {
    if (!ready || !onboarded || !idle || rate || tour) return;
    let alive = true;
    const t = setTimeout(async () => {
      const seen = await db.get<{ at: number; asks: number; done?: boolean }>('kv', 'rate');
      if (!alive || seen?.done) return;
      if (seen && (seen.asks >= 2 || Date.now() - seen.at < 14 * 864e5)) return;
      if (streakInfo(getState().days).current < 3) return;
      // on the phone, Google's own rating card (it asks nothing first and decides by itself whether to show)
      if (isNative) {
        await db.put('kv', 'rate', { at: Date.now(), asks: (seen?.asks ?? 0) + 1, done: false });
        void askReview();
      } else setRate(true);
    }, 5000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [ready, onboarded, idle, rate, tour]);
  useEffect(() => {
    const f = () => setRate(true);
    window.addEventListener('frogity:feedback', f);
    return () => window.removeEventListener('frogity:feedback', f);
  }, []);
  const closeRate = async (sent: boolean) => {
    setRate(false);
    const seen = await db.get<{ at: number; asks: number; done?: boolean }>('kv', 'rate');
    await db.put('kv', 'rate', { at: Date.now(), asks: (seen?.asks ?? 0) + 1, done: sent || !!seen?.done });
  };

  // anything that was still being read when the app was closed (or the phone locked) carries on where it stopped
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => resumeScans(getState().docs), 2500);
    return () => clearTimeout(t);
  }, [ready]);

  // the tour belongs to the library: if a book (or anything else) opens over it, it steps aside and comes back later
  useEffect(() => {
    if (tour && !idle) setTour(false);
  }, [tour, idle]);

  // the guided tour of the home screen, once, after the introduction
  useEffect(() => {
    if (!ready || !onboarded || !idle || tour || rate) return;
    let alive = true;
    const t = setTimeout(async () => {
      if ((await db.get<string>('kv', 'tour')) !== 'pending' || !alive) return;
      // (not over a search or a selection that has just been started)
      if (document.querySelector('.carousel, .empty') && !document.querySelector('.search-bar, .sel-bar')) setTour(true);
    }, 1400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [ready, onboarded, idle, tour, rate]);

  // end of the introduction: the welcome guide goes on the shelf (once), then whatever they chose
  const finishIntro = async (f: Finish) => {
    // a new reader starts on this version: nothing to announce as new
    void markVersionSeen();
    updateSettings({ onboarded: true });
    db.put('kv', 'tour', 'pending'); // the home-screen tour runs once the library is on screen
    setTourWait(true);
    // nothing is put on the shelf by itself: the short guide only when it is asked for ("begin with the guide"); "add" opens the
    // reader's own files; "explore on my own" leaves an empty shelf
    if (f === 'guide') {
      let guide = docs.find(isGuide);
      if (!guide) guide = await importFile(new Blob([welcome], { type: 'text/markdown' }), 'Welcome to Frogity.md', { title: 'Welcome to Frogity' });
      setOpenId(guide.id);
    } else if (f === 'add') setAddOpen(true);
  };

  // drag & drop on desktop
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const fs = Array.from(e.dataTransfer?.files ?? []);
      if (fs.length) addFiles(fs.map((f) => ({ blob: f, name: f.name })), fs.length === 1);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);

  if (startupError) return <main className="recovery" role="alert"><h1>Couldn’t open your library</h1><p>{startupError}</p><p>Check available storage and allow this app to store files, then retry.</p><button className="pill" onClick={boot}>Retry</button></main>;
  if (!ready)
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
        <PixelLoader grid={4} size={7} />
      </div>
    );

  if (!onboarded) return <Onboarding onDone={finishIntro} />;

  const openDoc = docs.find((d) => d.id === openId);

  return (
    <>
      <Library
        onOpen={setOpenId}
        onAdd={() => setAddOpen(true)}
        onScan={() => camIn.current?.click()}
        onStats={() => setStats(true)}
        onSettings={() => setSettings(true)}
        onSaved={() => setSaved(true)}
        onConvert={(doc) => setConvert({ doc })}
        onDiscover={() => setDiscover({})}
        onInteresting={() => setInteresting(true)}
        onSample={() => importFile(new Blob([welcome], { type: 'text/markdown' }), 'Welcome to Frogity.md', { title: 'Welcome to Frogity' }).then((m) => setOpenId(m.id))}
      />
      <StatsBubble open={stats} onClose={() => (setStats(false), setReward(null))} reward={reward} onRewardDone={() => {}} />
      {openDoc?.kind === 'zim' && (
        <ZimSheet
          archive={openDoc}
          onClose={closeDoc}
          onAdded={(m) => {
            tap();
            backStack.current.push(openDoc.id);
            setOpenId(m.id);
          }}
        />
      )}
      {openDoc && openDoc.kind !== 'zim' && <Reader key={openDoc.id} doc={openDoc} onClose={closeDoc} onConvert={(doc, root) => setConvert({ doc, root })} onOpenDoc={setOpenId} />}
      {settings && <Settings open={settings} onClose={() => setSettings(false)} />}
      <Saved open={saved} at={savedAt} onClose={() => setSaved(false)} />
      {aboutOpen && <About open={aboutOpen} onClose={() => setAboutOpen(false)} />}
      {tour && <Tour onDone={() => (setTour(false), db.put('kv', 'tour', 'done'))} />}
      {tourWait && !tour && idle && <div className="tour-wait" aria-hidden onPointerDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} />}
      <RateSheet open={rate} onClose={closeRate} streak={streakInfo(getState().days).current} />
      {convert && <ConvertSheet doc={convert.doc} root={convert.root} onClose={() => setConvert(null)} onOpenDoc={setOpenId} />}
      {scanFiles && <ScanSheet
        files={scanFiles}
        onClose={() => setScanFiles(null)}
        onDone={(id) => {
          setScanFiles(null);
          setOpenId(id);
        }}
      />}
      {importing && (
        <div className="frogity-toast" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <PixelLoader size={4} gap={2} /> adding {importing.length > 26 ? importing.slice(0, 26) + '…' : importing}
        </div>
      )}
      <AddSheet
        open={addOpen}
        onClose={() => (setAddOpen(false), setLinkErr(null))}
        onFiles={pickFiles}
        onFolder={isNative ? pickFolder : undefined}
        onScan={() => camIn.current?.click()}
        onDiscover={() => setDiscover({})}
        onLink={saveLink}
        onCancel={() => { linkAbort.current?.abort(); setLinkBusy(null); setLinkErr(null); }}
        onPaste={async (text, title) => {
          const m = await importText(text, title);
          setAddOpen(false);
          toast('Saved to your shelf');
          setOpenId(m.id);
        }}
        onNote={async () => {
          const { makeFr } = await import('./lib/fr');
          const m = await importFile(makeFr('Untitled note', ''), 'Untitled note.fr', { title: 'Untitled note' });
          sessionStorage.setItem('fr:edit', m.id); // opens ready to write in
          setOpenId(m.id);
        }}
        busy={linkBusy}
        error={linkErr}
      />
      {interesting && !openDoc && <Interesting docs={docs} onSwitch={() => setInteresting(false)} onFindBooks={(q) => setDiscover({ q })} />}
      {discover && <Discover initial={discover.q} onClose={() => setDiscover(false)} onOpen={setOpenId} />}
      <JobsHost />
      <WhatsNew open={whatsNew} onClose={() => setWhatsNew(false)} />
      <ZimSheet
        file={zimFile}
        onClose={() => setZimFile(null)}
        onAdded={(m) => {
          tap();
          setZimFile(null);
          setOpenId(m.id);
        }}
      />
      <WeekAward open={weekCard && !whatsNew} onClose={() => setWeekCard(false)} />
      <ExitSheet />
      <Toasts />
      <input
        ref={fileIn}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (fs.length) addFiles(fs.map((f) => ({ blob: f, name: f.name })), fs.length === 1);
        }}
      />
      <input
        ref={camIn}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (fs.length) setScanFiles(fs);
        }}
      />
    </>
  );
}
