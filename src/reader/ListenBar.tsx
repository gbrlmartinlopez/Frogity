import { tr } from '../lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRunningJobs } from '../lib/scan';
import { createPortal } from 'react-dom';
import { bestVoice, detectLanguage, LANG_NAME, listVoices, openVoiceInstall, queueSpeak, speechText, stopSpeaking, ttsAvailable, type Voice } from '../lib/tts';
import { NEURAL_PREFIX, NEURAL_VOICES, NeuralPlayer, sharedEngine, isNeural, neuralDownloading, neuralId, neuralStored, neuralSupported, lighterThan, pieceSize } from '../lib/neural';
import { VoicePrefSheet } from './VoicePrefSheet';
import { LANG_CODES, bookLang, hasNaturalVoices, prepareVoice, setVoicePref, voicePref } from '../lib/voices';
import { Scrub } from './Scrub';
import { goPage } from './paged';
import { firstVisibleSentence, isReferenceLine, markSaying, referenceRanges, sentenceAtPoint, sentenceRaw, sentenceText, spansOf, wrapSentences } from './dom';
import { getState, updateSettings, useStore } from '../lib/store';
import { isNative, mediaStart, mediaStop, mediaUpdate, onMediaAction, tap, watchAudioOut, type AudioOut } from '../lib/native';
import { notifyPermission } from '../lib/reminders';
import { askWorkFree, workFree } from '../lib/workNotice';
import * as db from '../lib/db';
import { Icon } from '../ui/Icon';
import { Ruler, Sheet, toast } from '../ui/kit';

interface Props {
  root: HTMLElement | null;
  scroller: HTMLElement | null;
  startAt?: number | null; // sentence index to start from (e.g. "Listen from here")
  onPlaying: (p: boolean) => void;
  docId: string;
  title?: string;
  coverId?: string;
  /** where the position bar goes: the reader keeps it in one place, right above its main controls */
  barSlot?: HTMLElement | null;
}

const SLEEP = [0, 10, 20, 30, 60];
/** The reading language chips: auto first, then the languages with natural voices. */
const LANG_CYCLE = ['auto', 'en', 'es', 'fr', 'de', 'it', 'pt'];
/** a pause between paragraphs: short after a line of dialogue (the next speaker answers), longer after a paragraph of narration */
const DIALOGUE = /^[\s]*["“«‘'—–-]/;
/** languages whose voice was already asked about since the app opened (a "decide later" is not asked again at once) */
const askedLangs = new Set<string>();

/** the size, in characters, of the first pieces of speech: short, so the voice starts soon */
const FIRST = [60, 110, 170];

export function ListenBar({ root, scroller, startAt, onPlaying, docId, title = 'Frogity', coverId, barSlot }: Props) {
  const settings = useStore((s) => s.settings);
  const [idx, setIdx] = useState(0);
  const [total, setTotal] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pop, setPop] = useState<'speed' | null>(null);
  const [voiceSheet, setVoiceSheet] = useState(false);
  const [prefSheet, setPrefSheet] = useState(false);
  const [batterySheet, setBatterySheet] = useState(false);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [sleep, setSleep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stored, setStored] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [langTag, setLangTag] = useState('en-US'); // the language the book is read in
  const [langAuto, setLangAuto] = useState(true);
  /**
   * The natural voice could not be used this time (it would not start, it fell behind, it stopped): the phone's voice reads in
   * its place until the natural one is ready again (see `comeBack`).
   */
  const fellBack = useRef<string | null>(null);
  const [fell, setFell] = useState<string | null>(null);
  const [howSheet, setHowSheet] = useState(false);
  /**
   * The chosen voice is not ready and reading waits for it (it is still downloading, or taking long to load). It is never swapped for
   * the phone's voice behind the reader's back: a button offers that, and only that button does it.
   */
  const [hold, setHold] = useState<'download' | 'start' | null>(null);
  const holdRef = useRef<typeof hold>(null);
  holdRef.current = hold;
  const jobs = useRunningJobs();
  const storedRef = useRef<string[]>([]);
  storedRef.current = stored;
  const player = useRef<NeuralPlayer | null>(null);
  const primed = useRef<{ at: number; rate: number } | null>(null); // where speech has been prepared from
  const neuralRetry = useRef(0); // a failed piece is made again once, with the engine started afresh
  const bestRef = useRef<string | undefined>(undefined);
  const sleepAt = useRef(0);
  const rateT = useRef(0);
  const token = useRef(0);
  const lang = useRef('en-US');
  const idxRef = useRef(0);
  idxRef.current = idx;
  /** where reading can safely start again: the phone's voice may be followed at a guessed pace (the highlight runs ahead of
   * what was really said), so a restart goes back to the last sentence the engine itself confirmed */
  const resumeRef = useRef<number | null>(null);
  const wordsAll = useRef(0); // the words in the whole book, counted once (not on every render)
  const refs = useRef<[number, number][]>([]); // reference lists, notes and footnotes: not read aloud
  const opts = useRef(settings);
  opts.current = settings;

  // prepare sentences
  useEffect(() => {
    if (!root) return;
    const forced = localStorage.getItem('lang:' + docId);
    const found = bookLang(docId, () => root.textContent ?? '');
    // sentences are found by the book's own language rules (abbreviations, quotes, dialogue dashes)
    const n = wrapSentences(root, found.slice(0, 2));
    wordsAll.current = (root.textContent?.match(/\S+/g) ?? []).length;
    setTotal(n);
    refs.current = referenceRanges(root, n);
    lang.current = found;
    setLangTag(found);
    setLangAuto(!forced || forced === 'auto');
    root.classList.add('listening');
    const saved = Number(localStorage.getItem('listen:' + docId) ?? NaN);
    const first = scroller ? firstVisibleSentence(root, scroller) : 0;
    setIdx(Number.isFinite(saved) && Math.abs(saved - first) < 40 ? saved : first);
    return () => {
      root.classList.remove('listening', 'focus');
      markSaying(root, null);
    };
  }, [root, scroller, docId]);

  useEffect(() => {
    root?.classList.toggle('focus', settings.focusListen && playing);
  }, [root, settings.focusListen, playing]);

  // ---- listening as a "track": lock-screen / notification player, keeps going with the screen off
  const media = useRef(false);
  const handlers = useRef<Record<string, () => void>>({});
  const coverB64 = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!isNative || !coverId) return;
    db.get<Blob>('blobs', coverId).then((b) => {
      if (!b) return;
      const r = new FileReader();
      r.onload = () => (coverB64.current = String(r.result).split(',')[1]);
      r.readAsDataURL(b);
    });
  }, [coverId]);
  useEffect(() => {
    let off = () => {};
    onMediaAction((a) => handlers.current[a]?.()).then((f) => (off = f));
    return () => {
      off();
      if (media.current) mediaStop();
      media.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isNative) return;
    const left = total ? Math.max(1, Math.round(((total - idx) / total) * wordsAll.current / (165 * settings.ttsRate))) : 0;
    const subtitle = `${left ? left + ' min left · ' : ''}${idx + 1}/${total || '–'}`;
    if (playing && !media.current) {
      media.current = true;
      notifyPermission(true).finally(() => mediaStart({ title, subtitle, playing: true, cover: coverB64.current }));
    } else if (media.current) mediaUpdate({ title, subtitle, playing });
  }, [playing, Math.floor(idx / 8)]); // eslint-disable-line react-hooks/exhaustive-deps

  const prefNow = settings.voiceByLang?.[langTag.slice(0, 2)];

  // the first book in a language with natural voices: which voice should read books in it?
  useEffect(() => {
    const dl = langTag.slice(0, 2);
    if (!total || !hasNaturalVoices(dl) || voicePref(dl) || askedLangs.has(dl)) return;
    const t = setTimeout(() => {
      askedLangs.add(dl);
      setPrefSheet(true);
    }, 450);
    return () => clearTimeout(t);
  }, [langTag, total]);

  useEffect(() => {
    listVoices().then(setVoices);
    neuralStored().then(setStored);
    // a natural voice finished downloading in the background: it can be used now
    const got = () => void neuralStored().then(setStored);
    window.addEventListener('frogity:voice', got);
    return () => window.removeEventListener('frogity:voice', got);
  }, []);
  useEffect(() => {
    bestRef.current = bestVoice(voices, lang.current)?.id;
  }, [voices, total, langTag]);

  const follow = (el: HTMLElement | null) => {
    if (!el || !scroller) return;
    const r = el.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    if (scroller.classList.contains('paged')) {
      // flipping pages: turn to the page the sentence is on
      if (r.left < sr.left - 2 || r.right > sr.right + 2) goPage(scroller, Math.round((scroller.scrollLeft + r.left - sr.left) / Math.max(1, scroller.getBoundingClientRect().width)));
      return;
    }
    if (r.top < sr.top + 90 || r.bottom > sr.bottom - 260) {
      scroller.scrollTo({ top: scroller.scrollTop + r.top - sr.top - sr.height * 0.3, behavior: 'smooth' });
    }
  };

  /**
   * What to say next: a few whole sentences together, so the voice carries its intonation from one to the next
   * instead of finishing every sentence as if it were the end. `offset` starts the first sentence mid-way (a tapped word).
   */
  const buildChunk = (from: number, n: number, offset: number, target: number) => {
    if (!root) return null;
    const parts: { i: number; at: number; w: number }[] = [];
    let text = '';
    let i = from;
    // one paragraph per request: the voice ends it, and the gap before the next request is the space between paragraphs
    const blockOf = (k: number) => spansOf(root, k)[0]?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, td, pre, dd, dt, .sb');
    let block: Element | null | undefined;
    for (; i < n; i++) {
      if (text && block !== undefined && blockOf(i) !== block) break;
      if (!(i === from && offset > 0) && refs.current.some(([a, b]) => i >= a && i < b)) continue; // sources and notes are not read
      const raw = i === from && offset > 0 ? sentenceRaw(root, i).slice(offset) : sentenceText(root, i);
      if (isReferenceLine(raw.trim())) continue;
      let t = speechText(raw, lang.current.slice(0, 2));
      if (!t || !speakable(t, /^H\d$/.test(blockOf(i)?.tagName ?? ''))) continue;
      if (!/[.!?…:;,"”’)\]]$/.test(t)) t += '.'; // a heading or list line: a breath before the next one
      if (text && text.length + t.length > target * 1.35) break;
      parts.push({ i, at: text ? text.length + 1 : 0, w: t.length });
      text += (text ? ' ' : '') + t;
      block = blockOf(i);
      if (text.length >= target) {
        i++;
        break;
      }
    }
    return text ? { text, parts, next: i } : null;
  };

  /**
   * The voice that reads this book: the one chosen for its language (a natural voice, one of the phone's, or the phone's
   * automatic best). A natural voice that could not be used this time is stood in for by the phone's best voice (see
   * `fellBack`). With nothing chosen yet: the voice picked before voices were chosen per language, if it speaks the language, then
   * a natural voice of the language already on the phone, then the phone's best voice for it (never an English voice reading Spanish).
   */
  const resolveVoice = (): string | undefined => {
    const dl = lang.current.slice(0, 2);
    const phoneBest = bestVoice(voices, lang.current)?.id;
    const pref = opts.current.voiceByLang?.[dl];
    if (pref === 'phone') return phoneBest;
    if (pref) return isNeural(pref) || voices.some((v) => v.id === pref) || !voices.length ? pref : phoneBest;
    const chosen = opts.current.ttsVoice;
    const cl = !chosen ? undefined : isNeural(chosen) ? NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === chosen)?.lang.slice(0, 2) : voices.find((v) => v.id === chosen)?.lang.slice(0, 2);
    if (chosen && cl === dl && (!isNeural(chosen) || storedRef.current.includes(neuralId(chosen)))) return chosen;
    const mine = NEURAL_VOICES.filter((v) => v.lang.slice(0, 2) === dl && storedRef.current.includes(v.id)).sort((x, y) => Number(y.lang === lang.current) - Number(x.lang === lang.current) || Number(!!y.rec) - Number(!!x.rec))[0];
    if (mine) return NEURAL_PREFIX + mine.id;
    return phoneBest;
  };
  /** set when the natural voice is ready again while the phone's voice reads: it takes over where the current words end */
  const swap = useRef(false);
  /** the voice is loading, or catching up: silence that is expected (the supervisor below leaves it alone) */
  const waiting = useRef(false);
  const comebacks = useRef(0);
  /**
   * The phone's voice only stands in. Meanwhile the natural one is made ready in the background (its download finishes, a slow
   * load completes, a stopped engine is started afresh) and reads on from the next words.
   */
  /** Until the voice is on the phone: its download is started, and started again if it is cut off. */
  const onPhone = async (vid: string, going: () => boolean) => {
    let tried = 0;
    while (going() && !storedRef.current.includes(vid)) {
      if (!neuralDownloading(vid) && Date.now() - tried > 12_000 && navigator.onLine !== false) {
        tried = Date.now();
        void prepareVoice(vid, false);
      }
      await new Promise((r) => setTimeout(r, 1000));
      if (!storedRef.current.includes(vid)) storedRef.current = await neuralStored();
    }
  };
  const comeBack = (why: string) => {
    const sel = resolveVoice();
    if (!isNeural(sel) || ++comebacks.current > 12) return;
    const vid = neuralId(sel);
    const ready = async () => {
      if (why === 'stopped') await new Promise((r) => setTimeout(r, 8000));
      if (why === 'download') await onPhone(vid, () => alive.current);
      // a load that fails is tried again, less and less often
      for (let k = 0; alive.current; k++) {
        try {
          await sharedEngine.init(vid);
          break;
        } catch (e) {
          if (k >= 5) throw e;
          await new Promise((r) => setTimeout(r, 6000 * (k + 1)));
        }
      }
      if (!alive.current || fellBack.current !== why || resolveVoice() !== sel) return;
      fellBack.current = null;
      setFell(null);
      swap.current = playingRef.current;
    };
    ready().catch((e) => console.warn('the natural voice is not back', e));
  };
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  /**
   * The natural voice cannot read right now: the phone's voice stands in, and a small notice says so, with a way to see what helps.
   */
  const fallBack = (why: 'start' | 'download' | 'stopped', quiet = false) => {
    if (fellBack.current) return;
    fellBack.current = why;
    setFell(why);
    comeBack(why);
    if (quiet) return; // (the reader asked for it)
    const label = NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === resolveVoice())?.label ?? tr('The natural voice');
    const msg =
      why === 'download'
        ? `${label} ${tr('is still downloading · the phone’s voice reads for now')}`
        : `${label} ${tr('couldn’t start · the phone’s voice reads for now')}`;
    toast(msg, undefined, () => setHowSheet(true), tr('How to avoid this'));
  };
  /** Said once per book: the book is in a language that has no voice on this phone yet. */
  const told = useRef('');
  const tellVoice = () => {
    const dl = lang.current.slice(0, 2);
    if (told.current === dl || dl === 'en' || voicePref(dl)) return;
    told.current = dl;
    const name = LANG_NAME[dl] ?? dl;
    const natural = NEURAL_VOICES.some((v) => v.lang.slice(0, 2) === dl);
    if (storedRef.current.some((id) => NEURAL_VOICES.find((v) => v.id === id)?.lang.slice(0, 2) === dl)) return;
    if (bestVoice(voices, lang.current)) return toast(`Reading in ${name} with the phone’s ${name} voice${natural ? ' · a natural one is in Voice' : ''}`, undefined, natural ? () => setPrefSheet(true) : undefined);
    toast(natural ? `This book is in ${name}. Get a natural ${name} voice →` : `This book is in ${name} but the phone has no ${name} voice. Install one →`, undefined, () => (natural ? setPrefSheet(true) : openVoiceInstall()));
  };

  /** Skips what is not worth hearing: rows of numbers, formulas, table cells. */
  const speakable = (t: string, heading = false) => {
    const letters = (t.match(/\p{L}/gu) ?? []).length;
    // a heading is always said, even a lone "I" or "12" (a chapter number)
    if (heading) return letters + (t.match(/\p{N}/gu) ?? []).length >= 1;
    // a number or a formula on its own line is said ("40 000 000", "V² = 2gr"); only rows of symbols are skipped
    // (rules, borders); punctuation and dashes do not count against a line ("I'm a—I'm a—")
    const words = letters + (t.match(/\p{N}/gu) ?? []).length;
    const other = (t.match(/[\p{Sm}=+*/^_<>|\\~#]/gu) ?? []).length;
    return words >= 1 && (t.length < 14 || words / (words + other) > 0.5);
  };

  type Chunk = NonNullable<ReturnType<typeof buildChunk>> & { off?: number };
  /**
   * A sentence too long to hand to the voice at once (some run for a page or more, and the phone's voice refuses very long
   * text) is said in parts, each cut where a reader would breathe: at a full stop or semicolon inside it, a dash, a comma, and
   * only if there is none of those, between two words. The next part starts exactly where this one ended (`off`).
   */
  const splitLong = (ch: Chunk | null, at: number, off: number, max: number): Chunk | null => {
    if (!ch || !root || ch.parts.length > 1 || ch.text.length <= max) return ch;
    const first = ch.parts[0];
    const startOff = first.i === at ? off : 0;
    const raw = sentenceRaw(root, first.i).slice(startOff);
    const lim = Math.min(max, Math.round(raw.length * 0.75));
    const lo = Math.round(lim * 0.35);
    const win = raw.slice(lo, lim);
    const last = (re: RegExp) => {
      let k = -1;
      for (const m of win.matchAll(re)) k = (m.index ?? 0) + m[0].length;
      return k;
    };
    const k = [last(/[.;:!?…]["”’»)\]]*\s+/g), last(/\s?[—–]\s+/g), last(/,\s+/g), last(/\s+/g)].find((x) => x > 0);
    if (k === undefined) return ch;
    const cut = lo + k;
    const head = speechText(raw.slice(0, cut), lang.current.slice(0, 2));
    if (!head) return ch;
    return { text: head, parts: [{ i: first.i, at: 0, w: head.length }], next: first.i, off: startOff + cut };
  };

  /**
   * Studio voice. One engine keeps the voice loaded; pieces are made ahead and placed on one audio clock right behind
   * the last, so speech flows. If the phone ever falls behind, playback waits (a short, deliberate pause while it catches
   * up) instead of stuttering. While the voice is still loading, the phone's own voice reads and hands over by itself.
   */
  const runNeural = async (from: number, my: number, sel: string, n: number, offset: number) => {
    if (!root) return;
    const eng = sharedEngine;
    const vid = neuralId(sel);
    const rate = opts.current.ttsRate;
    const say = Math.min(rate, 2);
    // what is heard first may have been made earlier (the place you stopped at): then it plays while the voice loads behind it
    const first = eng.isReady(vid) ? null : splitLong(buildChunk(from, n, offset, FIRST[0]), from, offset, 420);
    const early = !!first && (await eng.has(vid, first.text, say));
    if (my !== token.current) return;
    if (early) eng.init(vid).catch(() => {});
    if (!eng.isReady(vid) && !early) {
      // The chosen voice is still loading (it is normally loaded as soon as the book opens). Listening waits for it, with
      // "preparing…", rather than starting in one voice and changing to another mid-page.
      const label = NEURAL_VOICES.find((v) => v.id === vid)?.label ?? '';
      setNote(`${tr('preparing')} ${label}…`);
      setBusy(true);
      waiting.current = true;
      const offer = window.setTimeout(() => my === token.current && setHold('start'), 9000);
      const load = () =>
        Promise.race([
          eng.init(vid).then(
            () => true,
            (e) => (console.warn('natural voice failed to load', e), false),
          ),
          new Promise<boolean>((res) => setTimeout(() => res(false), 90_000)),
        ]);
      let ok = await load();
      if (!ok && my === token.current) {
        // once more, from a clean start
        eng.dispose();
        ok = await load();
      }
      clearTimeout(offer);
      if (my !== token.current) return;
      setNote('');
      setHold(null);
      waiting.current = false;
      if (ok) return runNeural(from, my, sel, n, offset);
      fallBack('start');
      return void runSystem(from, my, n, offset, undefined);
    }
    setNote('');
    const tempo = rate > 2 ? rate / 2 : 1; // beyond 2× the voice itself stops getting faster: speed up playback a little
    const pl = (player.current = new NeuralPlayer(tempo, eng.rtf > 0.95 ? 7 : eng.rtf > 0.65 ? 2.5 : 0.25));
    setBusy(true);

    // the pipeline: pieces being made (in order), what has been placed, how fast this phone is
    type Job = { ch: NonNullable<ReturnType<typeof buildChunk>>; p: Promise<{ samples: Float32Array; rate: number; ms?: number }> };
    const jobs: Job[] = [];
    let at = from;
    let off = offset;
    let made = 0;
    let rtf = Math.max(0.15, eng.rtf || 0.5); // seconds of work per second of speech (measured, then kept up to date)
    let finished = false;
    let shown = -1;
    let holding = false;
    let holdSince = 0;
    let reserve = 4;
    const dry: number[] = []; // when it ran dry, over the last minute and a half
    const CPS = 14; // characters per second of speech at 1×

    /**
     * This phone makes this voice more slowly than it is spoken. It is not swapped for another: more is gathered at each pause, and
     * the reader is told once what helps (a lighter voice of the same language, or letting it prepare while paused).
     */
    const heavy = () => {
      if (slowTold.current) return;
      slowTold.current = true;
      const v = NEURAL_VOICES.find((x) => x.id === vid);
      const light = v && lighterThan(v);
      if (v && light)
        toast(`${v.label} ${tr('is heavy for this phone')}`, undefined, async () => {
          await setVoicePref(light.lang.slice(0, 2), NEURAL_PREFIX + light.id);
          opts.current = getState().settings;
          pause();
          setTimeout(() => runRef.current(idxRef.current), 80);
        }, `${tr('Use')} ${light.label}`);
      else toast(tr('This phone makes this voice slowly. While you pause, more of it is prepared.'), undefined, () => setHowSheet(true), tr('How to avoid this'));
    };

    // The watcher follows the audio clock. It runs with the screen's frames while the book is on screen and on a timer
    // when it is not (screen off, another app): the sleep timer, the end of the book and the lock-screen position must
    // all keep working exactly then.
    let raf = 0;
    const beat = window.setInterval(() => document.hidden && watch(), 400);
    const again = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(watch);
    };
    const endWatch = () => {
      clearInterval(beat);
      cancelAnimationFrame(raf);
    };
    const watch = () => {
      if (my !== token.current) return endWatch();
      const i = pl.current();
      if (i !== null && i !== shown) {
        shown = i;
        setBusy(false);
        setIdx(i);
        localStorage.setItem('listen:' + docId, String(i));
        follow(markSaying(root, i));
      }
      const now = Date.now();
      // ran dry while more is on its way: wait quietly for a few seconds (never longer), then go on with what there is
      if (!holding && pl.started() && !finished && pl.ahead() < 0.12 && (jobs.length || at < n)) {
        dry.push(now);
        while (dry.length && now - dry[0] > 90_000) dry.shift();
        // it runs dry again and again although each wait was longer than the last, and speech really takes longer to make than to
        // hear: this phone cannot keep up. A phone that merely was busy for a while is waited for.
        if (dry.length >= 4 && rtf > 1.05) heavy();
        holding = true;
        waiting.current = true;
        // each time more is gathered before going on, so there is one short pause now instead of many later
        reserve = Math.min(rtf > 1.05 ? 45 : 24, 4 + (dry.length - 1) * 5);
        holdSince = now;
        pl.hold();
        setNote('catching up…');
      } else if (holding && (pl.ahead() >= reserve || (now - holdSince > 9000 + reserve * (rtf > 1.05 ? 1500 : 600) && pl.ahead() > 0.5) || (finished && jobs.length === 0))) {
        holding = false;
        waiting.current = false;
        pl.unhold();
        setNote('');
      }
      if (sleepAt.current && Date.now() > sleepAt.current && pl.started()) {
        sleepAt.current = 0;
        setSleep(0);
        toast('Sleep timer: paused. Sweet dreams.');
        endWatch();
        return pause();
      }
      if (finished && !holding && (pl.drained() || pl.empty())) {
        endWatch();
        setPlaying(false);
        onPlaying(false);
        return;
      }
      again();
    };
    again();

    // Pieces are always cut the same way from a given place, so what was prepared earlier (while paused, or the last time) is the very
    // speech that is wanted now. Shorter ones on a slow phone: a piece cannot be interrupted once it is being made.
    const size = () => FIRST[made] ?? pieceSize();
    /**
     * The next piece: whole sentences, always. A voice given half a sentence ends it as if it were the end (its tone falls,
     * then starts again high), which is what made the voice sound strange. Only a very long sentence is divided (see `splitLong`).
     */
    const piece = (target: number) => splitLong(buildChunk(at, n, off, target), at, off, 420);
    const fill = () => {
      while (my === token.current && at < n && jobs.length < 3 && pl.ahead() < 90) {
        const ch = piece(size());
        if (!ch) {
          at = n;
          break;
        }
        off = ch.off ?? 0;
        at = ch.next;
        const p = eng.say(ch.text, say, vid).then((r) => {
          const secs = r.samples.length / r.rate / say;
          if (r.ms) rtf = rtf * 0.6 + Math.max(0.05, r.ms / 1000 / Math.max(0.4, secs)) * 0.4;
          return r;
        });
        p.catch(() => {});
        jobs.push({ ch, p });
        made++;
      }
    };
    while (my === token.current) {
      fill();
      const job = jobs.shift();
      if (!job) break;
      try {
        const r = await job.p;
        if (my !== token.current) return;
        console.debug(`[studio] ${job.ch.parts.length} sentence(s), ${(r.samples.length / r.rate).toFixed(1)} s of speech · ${pl.ahead().toFixed(1)} s ready ahead · rtf ${rtf.toFixed(2)}`);
        // pauses like a narrator's: a breath between sentences; between paragraphs a longer one after narration and a short one
        // around a line of dialogue (the next speaker answers); the longest after a heading
        const lastI = job.ch.parts[job.ch.parts.length - 1].i;
        const endsSentence = /[.!?…]["”’»)\]]*$/.test(job.ch.text) && job.ch.next > lastI;
        const blockOf = (i: number) => spansOf(root, i)[0]?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, td, pre, dd, dt, .sb');
        const here = endsSentence ? blockOf(lastI) : null;
        const after = here ? blockOf(lastI + 1) : null;
        const talk = (el?: Element | null) => !!el && DIALOGUE.test(el.textContent ?? '') && (el.textContent ?? '').length < 400;
        const gap = !endsSentence
          ? /[,;:—–]$/.test(job.ch.text)
            ? 0.1
            : 0.03
          : here && /^H\d$/.test(here.tagName)
            ? 0.75
            : here && here !== after
              ? talk(here) || talk(after)
                ? 0.3
                : 0.6
              : 0.22;
        pl.enqueue(job.ch.parts.map((p) => ({ i: p.i, w: p.w })), r.samples, r.rate, gap);
        neuralRetry.current = 0;
      } catch (e) {
        if (my !== token.current) return;
        console.warn('studio voice failed', e);
        // once: the engine is started afresh and the same piece is made again (a hiccup is not a reason to change voice)
        if (neuralRetry.current < 2) {
          neuralRetry.current++;
          try {
            eng.dispose();
            await eng.init(vid);
            if (my !== token.current) return;
            pl.stop();
            return void runNeural(job.ch.parts[0].i, my, sel, n, 0);
          } catch {
            /* it really cannot: the phone's voice reads on */
          }
        }
        pl.stop();
        fallBack('stopped');
        run(job.ch.parts[0].i);
        return;
      }
      while (my === token.current && pl.ahead() > 90) await new Promise((r) => setTimeout(r, 250));
    }
    if (my !== token.current) return;
    pl.release();
    finished = true;
  };

  /**
   * The phone's own voice: a few sentences per request (so it doesn't end every sentence on a falling note), and the engine's
   * word positions, when it reports them, move the highlight. The next piece is handed to the engine while this one plays, so
   * it rolls on without the engine's start-up silence between pieces.
   *
   * A piece is never cut short because the engine is quiet for a moment: many voices never report word positions and some take
   * seconds to start, and stopping them then cut sentences in half and read them again. Only an engine that has said nothing for
   * far longer than the piece could take is started again (from the sentence it was on).
   */
  const runSystem = async (from: number, my: number, n: number, offset: number, chosen: string | undefined): Promise<{ at: number; done: boolean }> => {
    let at = from;
    let off = offset;
    let first = true;
    let fails = 0;
    let voiceOff = false; // after a few misses in a row, the engine is left to pick its own voice
    // how fast this voice really speaks (characters a second at this speed), learnt from each piece it finishes: voices that do
    // not say which word they are on are followed at their own pace, not a guess
    let cps = 13 * Math.max(0.5, opts.current.ttsRate);
    type PreT = { ch: Chunk; q: Promise<Awaited<ReturnType<typeof queueSpeak>>>; from: number; fromOff: number };
    /** the next piece from where reading has got to (very long sentences in parts; the phone's voice refuses very long text) */
    const take = (target: number) => {
      const ch = splitLong(buildChunk(at, n, off, target), at, off, 1500);
      if (!ch) return null;
      const got = { ch, from: at, fromOff: off };
      at = ch.next;
      off = ch.off ?? 0;
      return got;
    };
    const hold: { pre: PreT | null } = { pre: null };
    const dropPre = () => {
      if (!hold.pre) return;
      hold.pre.q.then((q) => q.off());
      hold.pre = null;
    };
    while (at < n || hold.pre) {
      if (my !== token.current) return { at, done: true };
      // the natural voice is ready: it reads on from here
      if (swap.current && !hold.pre) {
        swap.current = false;
        const v = resolveVoice();
        if (isNeural(v) && sharedEngine.isReady(neuralId(v))) {
          await runNeural(at, my, v, n, off);
          return { at, done: true };
        }
      }
      // the piece was handed to the engine while the last one was still playing (so there is no gap between them)?
      const queued = hold.pre;
      hold.pre = null;
      const got = queued ?? take(first || fails > 0 ? 120 : 320);
      first = false;
      if (!got) break;
      const { ch, from: chunkFrom, fromOff: chunkOff } = got;
      const show = (k: number) => {
        const i = ch.parts[k].i;
        setIdx(i);
        localStorage.setItem('listen:' + docId, String(i));
        follow(markSaying(root!, i));
      };
      let cur = 0;
      let heard = false;
      const t0 = Date.now();
      show(0);
      resumeRef.current = ch.parts[0].i;
      setBusy(false);
      const s = opts.current;
      const so = { rate: s.ttsRate, pitch: s.ttsPitch, voice: voiceOff ? undefined : chosen ?? bestRef.current, lang: lang.current };
      const q = await (queued ? queued.q : queueSpeak(ch.text, so, false));
      if (my !== token.current) return { at, done: true };
      // the next piece goes to the engine now, behind this one
      const queueNext = () => {
        if (hold.pre || swap.current || at >= n || my !== token.current) return;
        const nx = take(320);
        if (!nx) return;
        hold.pre = { ...nx, q: queueSpeak(nx.ch.text, so, true) };
      };
      const move = (pos: number) => {
        let k = cur;
        while (k + 1 < ch.parts.length && ch.parts[k + 1].at <= pos) k++;
        if (k !== cur) {
          cur = k;
          show(k);
        }
      };
      let last = Date.now();
      let said = 0; // the last part the engine itself said it reached (the paced highlight only guesses)
      q.on((ci) => {
        heard = true;
        last = Date.now();
        move(ci);
        while (said + 1 < ch.parts.length && ch.parts[said + 1].at <= ci) said++;
        resumeRef.current = ch.parts[said].i;
      });
      // engines that report no word positions: the highlight moves at the speaking pace, and the next piece is queued a moment in
      const expected = (ch.text.length / cps) * 1000;
      const timer = setInterval(() => {
        if (!heard) move(((Date.now() - t0) / 1000) * cps);
        if (Date.now() - t0 > 600) queueNext();
      }, 250);
      let stallT = 0;
      const limit = new Promise<'stalled'>((res) => {
        stallT = window.setInterval(() => {
          const now = Date.now();
          // reported words, then nothing for 12 s; or nothing at all for twice as long as the piece should take (and at least 15 s)
          const quiet = heard ? now - last > 12_000 && now - t0 > expected * 1.6 : now - t0 > Math.max(15_000, expected * 2 + 6000);
          if (quiet) res('stalled');
        }, 500);
      });
      let r: 'done' | 'stopped' | 'stalled' = await Promise.race([q.done, limit]);
      clearInterval(stallT);
      clearInterval(timer);
      q.off();
      if (my !== token.current) return { at, done: true };
      if (r === 'stalled') {
        console.warn('[listen] the phone’s voice stopped answering: starting it again');
        r = 'stopped';
      }
      if (r === 'stopped') {
        // not stopped by the reader (that is caught above): the phone's engine dropped out (another app took the audio, the
        // engine restarted). Start again from the sentence that was being read, a little later each time; after a few misses
        // let the engine use its own default voice. Only a long run of misses gives up.
        dropPre();
        await stopSpeaking();
        fails++;
        if (fails >= 3) voiceOff = true;
        if (fails <= 6) {
          await new Promise((res) => setTimeout(res, Math.min(2500, 400 * fails)));
          if (my !== token.current) return { at, done: true };
          // from the sentence the engine last said it was on; one that never said where it was is started again from the top of
          // the piece (hearing a sentence twice is better than missing one)
          const k = heard ? Math.min(said, ch.parts.length - 1) : 0;
          at = k === 0 ? chunkFrom : ch.parts[k].i;
          off = k === 0 ? chunkOff : 0;
          continue;
        }
        if (my === token.current) {
          setPlaying(false);
          onPlaying(false);
          setBusy(false);
          toast(tr('The phone’s voice stopped: tap play to go on'));
        }
        return { at, done: true };
      }
      fails = 0;
      if (!heard && ch.text.length > 60) {
        const took = (Date.now() - t0) / 1000;
        const seen = ch.text.length / Math.max(0.5, took);
        if (seen > 4 && seen < 60) cps = cps * 0.6 + seen * 0.4;
      }
      if (sleepAt.current && Date.now() > sleepAt.current) {
        dropPre();
        await stopSpeaking();
        sleepAt.current = 0;
        setSleep(0);
        toast('Sleep timer: paused. Sweet dreams.');
        pause(); // (the player, the lock screen and the reader all hear that it stopped)
        return { at, done: true };
      }
    }
    if (my === token.current) {
      setPlaying(false);
      onPlaying(false);
    }
    return { at, done: true };
  };

  /** Not left out of battery saving? Once in a while (not every time), say what that costs and offer to fix it. */
  const asked = useRef(false);
  const maybeAskBattery = async () => {
    if (!isNative || asked.current) return;
    asked.current = true;
    if (await workFree()) return;
    const st = (await db.get<{ at: number; n: number }>('kv', 'batteryAsk').catch(() => undefined)) ?? { at: 0, n: 0 };
    const wait = (st.n >= 3 ? 7 : 2) * 864e5;
    if (Date.now() - st.at < wait) return;
    await db.put('kv', 'batteryAsk', { at: Date.now(), n: st.n + 1 }).catch(() => {});
    setTimeout(() => setBatterySheet(true), 2500);
  };

  const run = useCallback(
    async (from: number, offset = 0) => {
      if (!root) return;
      // whatever was playing stops first, completely: no old audio, no sentences still being made
      player.current?.stop();
      player.current = null;
      stopSpeaking();
      // (what was prepared for this very place is kept; anything else still being made is dropped)
      if (!(primed.current && primed.current.at === from && !offset && primed.current.rate === opts.current.ttsRate)) sharedEngine.cancel();
      primed.current = null;
      swap.current = false;
      waiting.current = false;
      setHold(null);
      const my = ++token.current;
      resumeRef.current = null;
      setPlaying(true);
      onPlaying(true);
      void maybeAskBattery();
      const n = Number(root.dataset.wrapped ?? 0);
      const chosen = resolveVoice();
      // nothing on this phone can speak (no speech engine, or none of its voices installed): say so, with the way out
      if (!isNeural(chosen) && !(await listVoices()).length) {
        if (my !== token.current) return;
        setPlaying(false);
        onPlaying(false);
        const canStudio = neuralSupported();
        toast(canStudio ? 'This phone has no voice of its own. Get a natural voice' : 'This phone has no voice installed. Install one', undefined, () => (canStudio ? setVoiceSheet(true) : openVoiceInstall()));
        return;
      }
      if (my !== token.current) return;
      tellVoice();
      if (isNeural(chosen) && !fellBack.current) {
        // chosen, but not on the phone yet (still downloading, or the download was interrupted): the phone's voice reads for now,
        // and the download carries on in the background for the next time the book is opened
        if (!storedRef.current.includes(neuralId(chosen))) {
          storedRef.current = await neuralStored();
          if (my !== token.current) return;
        }
        if (storedRef.current.includes(neuralId(chosen))) return runNeural(from, my, chosen, n, offset);
        if (navigator.onLine === false) fallBack('download');
        else {
          // reading starts by itself in the chosen voice as soon as it is here
          setHold('download');
          setBusy(true);
          waiting.current = true;
          await onPhone(neuralId(chosen), () => my === token.current);
          if (my !== token.current) return;
          setHold(null);
          waiting.current = false;
          return runNeural(from, my, chosen, n, offset);
        }
      }
      await runSystem(from, my, n, offset, isNeural(chosen) ? undefined : chosen);
    },
    [root, docId, onPlaying], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pause = useCallback(() => {
    clearTimeout(skipTimer.current);
    skipTimer.current = 0;
    token.current++;
    stopSpeaking();
    player.current?.stop();
    player.current = null;
    sharedEngine.cancel();
    primed.current = null;
    swap.current = false;
    waiting.current = false;
    setHold(null);
    setNote('');
    setBusy(false);
    setPlaying(false);
    onPlaying(false);
  }, [onPlaying]);
  const runRef = useRef(run);
  runRef.current = run;
  const slowTold = useRef(false);
  /** "The phone's voice for now": asked for, never assumed. The natural one takes over when it is ready. */
  const standIn = () => {
    const why = holdRef.current;
    if (!why) return;
    tap('select');
    fallBack(why, true);
    void run(idxRef.current);
  };

  // Before Listen is pressed (and while paused) the first sentences from this place are already made, so the natural voice starts
  // at once. A few seconds of work, then nothing until the place changes.
  useEffect(() => {
    if (playing || !root || !total) return;
    let off = false;
    const t = setTimeout(async () => {
      const v = resolveVoice();
      if (!isNeural(v) || fellBack.current || !storedRef.current.includes(neuralId(v))) return;
      await sharedEngine.init(neuralId(v)).catch(() => {});
      if (off || !alive.current || playingRef.current || idxRef.current !== idx || !sharedEngine.isReady(neuralId(v))) return;
      const rate = opts.current.ttsRate;
      if (primed.current) sharedEngine.cancel(); // prepared for another place or speed: no longer wanted
      primed.current = { at: idx, rate };
      let at = idx;
      let cut = 0;
      let secs = 0;
      // a quick phone needs little in hand; a slow one uses the pause to get well ahead
      const goal = sharedEngine.rtf < 0.5 ? 45 : sharedEngine.rtf < 0.9 ? 150 : 600;
      for (let k = 0; secs < goal && !off && at < total; k++) {
        const ch = splitLong(buildChunk(at, total, cut, FIRST[k] ?? pieceSize()), at, cut, 420);
        if (!ch) break;
        cut = ch.off ?? 0;
        at = ch.next;
        const r = await sharedEngine.say(ch.text, Math.min(rate, 2), neuralId(v)).catch(() => null);
        if (!r) break;
        secs += r.samples.length / r.rate;
      }
    }, 350);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [playing, idx, total, root, stored, voices, settings.ttsRate, prefNow, langTag]); // eslint-disable-line react-hooks/exhaustive-deps

  // where the voice is playing (as a music app shows it): headphones by name, or the phone's speaker. Headphones taken off
  // mid-sentence pause the reading, so a book never carries on out loud in a quiet room.
  const [out, setOut] = useState<AudioOut | null>(null);
  const playingRef = useRef(false);
  playingRef.current = playing;
  useEffect(
    () =>
      watchAudioOut((o) =>
        setOut((was) => {
          if (was && was.kind !== 'speaker' && o.kind === 'speaker' && playingRef.current) {
            pause();
            toast(tr('Headphones disconnected · paused'));
          }
          return o;
        }),
      ),
    [pause],
  );

  // external "listen from here"
  useEffect(() => {
    if (startAt !== null && startAt !== undefined && root) {
      pause();
      setTimeout(() => run(startAt), 60);
    }
  }, [startAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // The supervisor. Whatever goes wrong underneath (a voice that went quiet, an engine that stopped answering, a phone that fell
  // behind), reading must not stay silent: if the place has not moved for far longer than a sentence can take, reading starts
  // again from the sentence it was on. A voice that needs this often is swapped for the phone's own, which is steadier.
  const beat = useRef({ idx: -1, at: 0, restarts: [] as number[] });
  useEffect(() => {
    if (!playing) return;
    beat.current.idx = idxRef.current;
    beat.current.at = Date.now();
    const iv = window.setInterval(() => {
      const now = Date.now();
      if (idxRef.current !== beat.current.idx) {
        beat.current.idx = idxRef.current;
        beat.current.at = now;
        return;
      }
      if (waiting.current) return void (beat.current.at = now); // loading or catching up: not stuck
      if (skipTimer.current) return; // the reader is skipping about: it starts again by itself
      const len = root ? sentenceRaw(root, idxRef.current).length : 160;
      const allowed = Math.max(16_000, (len / (10 * Math.max(0.5, opts.current.ttsRate))) * 1600 + 10_000);
      if (now - beat.current.at < allowed) return;
      beat.current.at = now;
      const rs = (beat.current.restarts = beat.current.restarts.filter((t) => now - t < 240_000));
      rs.push(now);
      console.warn(`[listen] no progress for ${Math.round(allowed / 1000)} s: starting again (${rs.length})`);
      // a natural voice that keeps stalling: the phone's voice reads the rest of this listen (and the reader is told)
      if (rs.length >= 3 && isNeural(resolveVoice()) && !fellBack.current) fallBack('stopped');
      void run(resumeRef.current ?? idxRef.current);
    }, 2500);
    return () => clearInterval(iv);
  }, [playing, root, run]); // eslint-disable-line react-hooks/exhaustive-deps

  // tap any word (playing or paused) → carry on reading from that word
  useEffect(() => {
    if (!root) return;
    const on = (e: MouseEvent) => {
      if (window.getSelection()?.toString()) return;
      if ((e.target as HTMLElement).closest('a, button, input, textarea')) return;
      const hit = sentenceAtPoint(root, e.clientX, e.clientY);
      if (!hit) return;
      e.stopPropagation();
      e.preventDefault();
      tap('select');
      pause();
      setIdx(hit.i);
      follow(markSaying(root, hit.i));
      setTimeout(() => run(hit.i, hit.offset), 60);
    };
    root.addEventListener('click', on, true);
    return () => root.removeEventListener('click', on, true);
  }, [root, run, pause]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      pause(); // the voice itself stays loaded in the app, ready for the next book
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const restartAtCurrent = () => {
    if (playing) {
      pause();
      setTimeout(() => run(idxRef.current), 80);
    }
  };

  const skipTimer = useRef(0);
  /** Taps on skip move the place at once and are quiet; the voice starts again from the new place when the taps stop. */
  const skip = (d: number) => {
    tap();
    const next = Math.max(0, Math.min(total - 1, idxRef.current + d));
    idxRef.current = next;
    setIdx(next);
    if (root) follow(markSaying(root, next));
    if (playing || skipTimer.current) {
      token.current++;
      stopSpeaking();
      player.current?.stop();
      player.current = null;
      sharedEngine.cancel();
      setNote('');
      clearTimeout(skipTimer.current);
      skipTimer.current = window.setTimeout(() => {
        skipTimer.current = 0;
        run(idxRef.current);
      }, 380);
    }
  };

  handlers.current = {
    toggle: () => (playing ? pause() : run(idxRef.current)),
    play: () => (playing ? undefined : run(idxRef.current)),
    pause: () => (playing ? pause() : undefined),
    next: () => skip(5),
    prev: () => skip(-5),
    stop: () => {
      pause();
      mediaStop();
      media.current = false;
    },
  };

  if (!ttsAvailable())
    return (
      <div className="listen">
        <div className="listen-top">{tr("Text-to-speech is not available on this device.")}</div>
      </div>
    );

  const wpm = 165 * settings.ttsRate;
  const leftWords = root ? Math.round(((total - idx) / Math.max(1, total)) * wordsAll.current) : 0;
  const leftMin = Math.max(1, Math.round(leftWords / wpm));
  /** the whole track, in minutes (for the scrubber's label) */
  const leftAll = total ? (leftMin * total) / Math.max(1, total - idx) : 0;
  // the voice that will really read this book (a Spanish book is not read by the English voice that is the default)
  const chosenNow = resolveVoice();
  const using = isNeural(chosenNow) && fell ? bestRef.current : chosenNow;
  const nv = isNeural(using) ? NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === using) : undefined;
  const voice = nv ? undefined : voices.find((v) => v.id === using) ?? voices.find((v) => v.id === bestRef.current);
  const docLang = langTag.slice(0, 2);
  const pct = total > 1 ? Math.round((idx / (total - 1)) * 100) : 0;
  const dl = hold === 'download' && isNeural(chosenNow) ? jobs.find((j) => j.kind === 'voice' && j.id === 'voice:' + neuralId(chosenNow)) : undefined;
  const status = hold === 'download' ? `${tr('downloading')} ${NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === chosenNow)?.label ?? ''}${dl ? ` · ${Math.round(dl.progress * 100)}%` : '…'}` : note || (busy ? 'getting ready…' : playing ? 'reading aloud' : 'paused');

  const scrubEl = (
      <Scrub
        className="listen-scrub2 dockbar"
        ariaLabel="Position in the track"
        value={total > 1 ? idx / (total - 1) : 0}
        label={(v) => {
          const i = Math.round(v * Math.max(0, total - 1));
          return `${Math.round(v * 100)}% · ${Math.max(0, Math.round(((total - i) / Math.max(1, total)) * leftAll))} min left`;
        }}
        onChange={(v, final) => {
          const i = Math.round(v * Math.max(0, total - 1));
          if (!root) return;
          if (!final) {
            follow(markSaying(root, i));
            return;
          }
          setIdx(i);
          localStorage.setItem('listen:' + docId, String(i));
          if (playing) run(i);
          else follow(markSaying(root, i));
        }}
      />
  );

  return (
    <div className="listen" style={{ position: 'relative' }}>
      {pop === 'speed' && (
        <div className="popover">
          <Ruler
            value={settings.ttsRate}
            min={0.5}
            max={3}
            step={0.1}
            format={(v) => `${v.toFixed(1)}×`}
            onChange={(v) => {
              updateSettings({ ttsRate: v });
              opts.current = { ...opts.current, ttsRate: v };
              clearTimeout(rateT.current);
              rateT.current = window.setTimeout(restartAtCurrent, 450);
            }}
            label="Speed"
          />
        </div>
      )}
      <div className="listen-top">
        <span className={`eq${playing ? ' on' : ''}`} aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
        {!note && !busy && out && out.kind !== 'speaker' ? (
          <span className="grow listen-out on" title={tr('Playing on')}>
            <Icon name="ear" size={13} stroke={2.2} />
            {out.name || (out.kind === 'wired' ? tr('Headphones') : tr('Plugged-in speaker'))}
          </span>
        ) : (
          <span className="grow">
            {status}
            {!note && !busy && out?.kind === 'speaker' && <span className="listen-out"> · {tr('phone speaker')}</span>}
          </span>
        )}
        <span className="mono">{leftMin}{tr(" min left")}</span>
      </div>
      {hold && playing && (
        <div className="listen-wait" role="status">
          <span className="grow">{hold === 'download' ? tr('It starts by itself when the voice is on the phone.') : tr('The voice is taking longer than usual.')}</span>
          <button onClick={standIn}>{tr('Phone’s voice for now')}</button>
        </div>
      )}
      {barSlot ? createPortal(scrubEl, barSlot) : scrubEl}
      <div className="listen-times mono" aria-hidden>
        <span>{pct}{tr("%")}</span>
        <span>
          {idx + 1}{tr(" / ")}{total || '–'}
        </span>
      </div>
      <div className="listen-ctrl">
        <button className="sm" onClick={() => skip(-5)} aria-label={tr("Back five sentences")}>
          <Icon name="rew" size={22} />
        </button>
        <button className="sm" onClick={() => skip(-1)} aria-label={tr("Previous sentence")}>
          <Icon name="prev" size={22} />
        </button>
        <button
          className="big"
          onClick={() => {
            tap('medium');
            if (playing) pause();
            else run(idx);
          }}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          <Icon name={playing ? 'pause' : 'play'} size={24} stroke={2.6} />
        </button>
        <button className="sm" onClick={() => skip(1)} aria-label={tr("Next sentence")}>
          <Icon name="next" size={22} />
        </button>
        <button className="sm" onClick={() => skip(5)} aria-label={tr("Forward five sentences")}>
          <Icon name="fwd" size={22} />
        </button>
      </div>
      <div className="listen-chips">
        <button className={pop === 'speed' ? 'on' : ''} onClick={() => setPop(pop === 'speed' ? null : 'speed')}>
          <Icon name="speed" size={15} />
          <span className="lbl">{settings.ttsRate.toFixed(1)}{tr("×")}</span>
        </button>
        <button onClick={() => setVoiceSheet(true)}>
          <Icon name="voice" size={15} />
          <span className="lbl">{nv ? nv.label : voice ? (/^[a-z]{2,3}[-_]/i.test(voice.name) ? `Phone · ${voice.lang.slice(0, 2).toUpperCase()}` : voice.name.replace(/^(Google|Microsoft)\s*/, '').replace(/\s+(Online|Natural|Desktop|Mobile)\b.*$/i, '')) : 'Voice'}</span>
        </button>
        <button
          className={langAuto ? '' : 'on'}
          onClick={() => {
            const cur = langAuto ? 'auto' : localStorage.getItem('lang:' + docId) ?? 'auto';
            const next = LANG_CYCLE[(Math.max(0, LANG_CYCLE.indexOf(cur)) + 1) % LANG_CYCLE.length];
            localStorage.setItem('lang:' + docId, next);
            const found = next === 'auto' ? detectLanguage(root?.textContent ?? '').lang : LANG_CODES[next];
            lang.current = found;
            setLangTag(found);
            setLangAuto(next === 'auto');
            told.current = '';
            toast(next === 'auto' ? `Language: automatic · ${LANG_NAME[found.slice(0, 2)] ?? found}` : `Reading in ${LANG_NAME[next]}`);
            restartAtCurrent();
          }}
          aria-label={`Reading language: ${LANG_NAME[docLang] ?? docLang}${langAuto ? ' (automatic)' : ''}`}
        >
          <Icon name="globe" size={15} />
          <span className="lbl">{docLang.toUpperCase()}</span>
          {langAuto && <small>{tr("auto")}</small>}
        </button>
        <button
          className={sleep ? 'on' : ''}
          onClick={() => {
            const next = SLEEP[(SLEEP.indexOf(sleep) + 1) % SLEEP.length];
            setSleep(next);
            sleepAt.current = next ? Date.now() + next * 60_000 : 0;
            toast(next ? `Sleep in ${next} min` : 'Sleep timer off');
          }}
          aria-label={tr("Sleep timer")}
        >
          <Icon name="timer" size={15} />
          <span className="lbl">{sleep ? `${sleep}m` : tr('Sleep')}</span>
        </button>
        <button className={settings.focusListen ? 'on' : ''} onClick={() => updateSettings({ focusListen: !settings.focusListen })} aria-label={tr("Focus on the sentence being read")}>
          <Icon name="ear" size={15} />
        </button>
      </div>
      <Sheet open={batterySheet} onClose={() => setBatterySheet(false)} title={tr("Keep listening smooth")}>
        <div style={{ padding: '0 20px 20px', display: 'grid', gap: 12 }}>
          <p style={{ margin: 0, font: '400 15.5px/1.45 var(--serif)', color: 'var(--ink-2)' }}>{tr("Your phone puts apps to sleep when the screen is off to save battery, and that is when the voice stutters or stops. If Frogity is left out of battery saving:")}</p>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, font: '400 14.5px/1.4 var(--serif)' }}>
            <li>{tr("the next sentences are prepared and downloaded in the background, ahead of the voice")}</li>
            <li>{tr("reading goes on without gaps with the screen off or another app open")}</li>
            <li>{tr("the voice doesn’t drop out when the phone is idle in your pocket")}</li>
          </ul>
          <p className="mono" style={{ margin: 0, fontSize: 11.5, color: 'var(--muted)' }}>{tr("Frogity uses power only while it reads. You can change this later in Settings.")}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="pill"
              onClick={() => {
                setBatterySheet(false);
                askWorkFree();
              }}
            >{tr("Allow background")}</button>
            <button className="pill ghost" onClick={() => setBatterySheet(false)}>{tr("Not now")}</button>
          </div>
        </div>
      </Sheet>
      <VoicePrefSheet
        open={voiceSheet}
        lang={docLang}
        current={chosenNow}
        onClose={() => setVoiceSheet(false)}
        onChosen={() => {
          // a new choice: tried afresh (a natural voice still downloading lets the phone's voice read until it is ready)
          fellBack.current = null;
          setFell(null);
          restartAtCurrent();
        }}
      />
      <Sheet open={howSheet} onClose={() => setHowSheet(false)} title={tr('Keeping the natural voice')}>
        <div className="sheet-body how-avoid">
          <p className="muted" style={{ marginTop: 0 }}>
            {fell === 'download'
              ? tr('The voice you chose is not fully on this phone yet. Until it is, the phone’s own voice reads.')
              : tr('The natural voice runs on the phone itself. When the phone is short of memory or stops Frogity in the background, it cannot start or keep up, and the phone’s own voice reads instead.')}
          </p>
          <ul className="how-list">
            {isNative && <li>{tr('Let Frogity work in the background, so Android does not pause it while the screen is off.')}</li>}
            <li>{tr('Let the voice finish downloading, ideally on Wi-Fi, with Frogity open.')}</li>
            <li>{tr('Close apps you are not using if the phone is short of memory.')}</li>
            <li>{tr('Standard voices are lighter than HD ones and start faster on older phones.')}</li>
          </ul>
          <p className="mono muted" style={{ fontSize: 11.5 }}>{tr('Frogity keeps trying: the natural voice takes over by itself as soon as it is ready.')}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isNative && (
              <button className="pill" onClick={() => (setHowSheet(false), askWorkFree())}>
                {tr('Allow background')}
              </button>
            )}
            <button className="pill ghost" onClick={() => (setHowSheet(false), setVoiceSheet(true))}>
              {tr('Choose a voice')}
            </button>
          </div>
        </div>
      </Sheet>
      <VoicePrefSheet
        open={prefSheet}
        first
        lang={docLang}
        onClose={() => setPrefSheet(false)}
        onChosen={(v) => {
          fellBack.current = null;
          setFell(null);
          // a voice already on the phone reads from the sentence being heard; one still downloading takes over when it is ready
          if (!isNeural(v) || storedRef.current.includes(neuralId(v))) restartAtCurrent();
        }}
      />
    </div>
  );
}
