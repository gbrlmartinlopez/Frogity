import { tr, loc } from '../lib/i18n';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as db from '../lib/db';
import { addReading, getState, patchDoc, removeDoc, useStore, updateSettings } from '../lib/store';
import { loadContent, getFile, importFile, docById, type Content } from '../lib/library';
import type { Bookmark, DocMeta, Highlight, TocEntry } from '../lib/types';
import { pdfOutline, type PDFDocumentProxy } from '../lib/formats/pdf';
import { blocksToHtml, type LBlock } from '../lib/formats/liquidPdf';
import { onBack, setStatusBar, shareFile, shareText, tap } from '../lib/native';
import { ConfirmSheet } from '../ui/Confirm';
import { LiquidIntro, LiquidStatus, ViewButton } from './LiquidStatus';
import { foldSources } from './sources';
import { fixLigatures, joinContinuations } from './tidy';
import { openCached } from '../lib/pdfCache';
import { EdgeScrub, Scrub } from './Scrub';
import { FrEditor } from './FrEditor';
import { goPage, pageCount, pageIndex, pageOf, usePager } from './paged';
import { Icon, TypeGlyph } from '../ui/Icon';
import { PixelBar, PixelLoader, Segmented, Sheet, toast } from '../ui/kit';
import { PdfView, type PdfViewHandle } from './PdfView';
import { DocxView } from './DocxView';
import { HighlightMenu, LookupCard, SelectionMenu, ZoomViewer, type CharacterLookup } from './Lookup';
import { charInfo, charSummary, findName, type CharEntry } from './character';
import { ListenBar } from './ListenBar';
import { bookLang as readingLang, warmVoiceFor } from '../lib/voices';
import { NewLangSheet } from './NewLangSheet';
import { CharacterList } from './Characters';
import { CHARS_EVENT, colourFor, gatherChars, nameColours, savedChars, setNameColours, type BookChars, type NameColours } from '../lib/characters';
import { offerFor, type DlItem } from '../lib/downloads';

/** languages already offered this session (a "Not now" is not asked again until the app is opened next) */
const offeredLangs = new Set<string>();
import { ContentsSheet, MoreSheet, THEMES, TypeSheet, type MoreAction } from './sheets';
import { BinaryView, CodeView, ImageView, MediaView, SheetView } from './OtherViews';
import { kindOf, OPEN_SAVE_EVENT, SavesIntro, savesChanged } from '../screens/Saved';
import { anchorFromSelection, applyHighlights, applyNameColours, growSelection, clearMarks, findAll, locateHighlights, selectionSpan, spanText, wordAt, wrapSentences } from './dom';
import { AskSheet } from './Ask';
import { EndNote, useEndPull } from './EndPull';
import { escapeHtml } from '../lib/sanitize';
import { flowKids, windowFlow, windowMoved, type Windowed } from './windowing';
import { Finale } from './Finale';
import { FormSheet } from './FormSheet';
import { detectForm, type FormModel } from '../lib/forms';
import { LQ_VERSION, focusDoc, isWorking, liquidPageStore, pageStore, prepareNow, queueScan, rebuildLiquid, useLiquid, type Prep } from '../lib/scan';
import { KIND_LABEL } from '../lib/formats/detect';
import { fontById } from '../lib/fonts';
import { detectLanguage, guessLang } from '../lib/tts';
import { aiKey } from '../lib/ai';
import { isDictLang, userLang } from '../lib/dicts';
import { tidyTables } from './tables';


/** The first piece of text on screen (what the eye is on), in either way of reading. */
function firstSeen(flow: HTMLElement | null, sc: HTMLElement | null, wasPaged: boolean): HTMLElement | null {
  if (!flow || !sc) return null;
  const sr = sc.getBoundingClientRect();
  const W = sr.width;
  for (const el of Array.from(flow.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, blockquote, figure'))) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    if (wasPaged ? r.right > sr.left + 8 && r.left < sr.left + W * 0.85 && r.bottom > sr.top + 70 : r.bottom > sr.top + 60) return el;
  }
  return null;
}

const AUTO_MARK_MS = 120_000; // read for two minutes in total and the app keeps your place

/** Hyphenation follows the book's own language (not English by default), once there is enough text to tell. */
function bookLang(root: HTMLElement) {
  if (root.dataset.lang) return;
  const sample = root.textContent ?? '';
  if (sample.length > 300) root.lang = root.dataset.lang = guessLang(sample).slice(0, 2);
}

/** The quiet line under a PDF's title while its Liquid view is being made (empty once it is ready). */
function prepLine(p: Prep): string {
  if (p.ready || !p.known) return '';
  if (p.error) return 'liquid · couldn’t finish';
  if (p.none) return 'liquid · no text found';
  const doing = p.info.startsWith('waiting') ? 'waiting' : p.info.startsWith('checking') ? 'checking' : p.info.startsWith('reading') ? 'reading' : 'converting';
  return `liquid · ${Math.round(p.progress * 100)}% · ${doing}`;
}

/** What went wrong, in words a reader can use (the technical reason is kept for the rare case nothing else fits). */
function friendlyError(e: string, kind: string): string {
  if (/zip|central directory|invalid pdf|pdf structure|unexpected end|not a valid|corrupt|bad (?:xref|header)|missing pdf/i.test(e))
    return `This file looks damaged or incomplete${kind === 'pdf' ? ': it isn’t a PDF Frogity can read' : ''}. Try downloading or copying it again.`;
  if (/password|encrypted/i.test(e)) return 'This file is protected with a password, so Frogity can’t open it.';
  if (/moved or deleted|not found|no such file|permission|ENOENT/i.test(e)) return 'The file isn’t where it was: it may have been moved, renamed or deleted on your phone.';
  if (/memory|allocation|too large|quota/i.test(e)) return 'This file is too big for the memory the phone can spare right now. Close other apps and try again.';
  return e.length > 160 ? e.slice(0, 160) + '…' : e;
}

const READY_PREP = { known: true, ready: true, none: false, progress: 1, busy: false, info: '', eta: 0, error: undefined } as unknown as Prep;

/** Where an element starts down the scroller's content (offsetTop would count from the nearest positioned box, not the scroller). */
const topInScroller = (scroller: HTMLElement, el: HTMLElement) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

/** a title squeezed for comparing: no case, accents, spaces or punctuation ("1.1 Topologische Räume" ~ "1.1  topologische raume") */
const squashTitle = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

export function Reader({ doc, onClose, onConvert, onOpenDoc }: { doc: DocMeta; onClose: () => void; onConvert: (doc: DocMeta, root?: HTMLElement | null) => void; onOpenDoc?: (id: string) => void }) {
  const id = doc.id;
  const settings = useStore((s) => s.settings);
  const [content, setContent] = useState<Content | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  // pages are the document as its author made it: they open that way unless the reader has chosen otherwise for this one
  const [mode, setMode] = useState<'page' | 'liquid'>(doc.position?.pick ? doc.position.mode : settings.defaultPdfMode);
  const pickRef = useRef(!!doc.position?.pick);
  const [listen, setListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [sheet, setSheet] = useState<null | 'type' | 'contents' | 'more' | 'info' | 'ocr' | 'ask' | 'remove' | 'chars'>(null);
  const [askSel, setAskSel] = useState<string | undefined>();
  const [imgLayer, setImgLayer] = useState<{ words: { t: string; x0: number; y0: number; x1: number; y1: number }[]; w: number; h: number } | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [findHits, setFindHits] = useState<{ n: number; cur: number; pages?: number[] }>({ n: 0, cur: 0 });
  const [lookup, setLookupWord] = useState<string | null>(null);
  // a name in the book (a character, a place): the lookup opens on what the book has said about it so far
  const [lookupChar, setLookupChar] = useState<CharacterLookup | null>(null);
  const lookupSeq = useRef(0);
  const setLookup = (w: string | null) => {
    setLookupChar(null);
    const my = ++lookupSeq.current;
    const word = (w ?? '').trim();
    if (!word || word.split(/\s+/).length > 5) return setLookupWord(w);
    /** what the book says about the name (only up to where the reader has got) */
    const fromBook = (text: string) => {
      const ref = findName(text, word);
      if (!ref) return null;
      const reached = isPdf && !liquid ? page / Math.max(1, doc.pages ?? 1) : progRef.current;
      const info = charInfo(text, ref, Math.round(text.length * Math.min(1, reached)) + 600);
      return {
        info,
        strong: ref.strong,
        aiOk: !!aiKey(),
        summary: () => charSummary(info, doc.name, id, flowRef.current?.dataset.lang),
      };
    };
    // the book's text is usually at hand already: the card then opens on the right tab at once (never the dictionary first and
    // the book a moment later); otherwise it opens as it is and the book's tab joins it when the text is ready
    if (docText.current) {
      setLookupChar(fromBook(docText.current));
      setLookupWord(w);
      return;
    }
    setLookupWord(w);
    void getDocTextRef.current().then(
      (text) => my === lookupSeq.current && setLookupChar(fromBook(text)),
      () => {},
    );
  };
  const getDocTextRef = useRef<() => Promise<string>>(async () => '');
  const [selRect, setSelRect] = useState<DOMRect | null>(null);
  const [selWords, setSelWords] = useState(0);
  const [zoom, setZoom] = useState<{ src: string; mask: boolean; ratio: number } | null>(null);
  const [toc, setToc] = useState<TocEntry[]>([]);
  /** the little figure at the bottom left: the time left (as it opens), or the page you are on */
  const [chipMode, setChipMode] = useState<'left' | 'page'>('left');
  // (a quiet redraw every quarter of a minute keeps the time left current)
  const [, setNow] = useState(() => new Date());
  const [progress, setProgress] = useState(doc.progress);
  const [page, setPage] = useState(doc.kind === 'pdf' && doc.position ? Math.max(1, Math.round(doc.position.value)) : 1);
  const [listenFrom, setListenFrom] = useState<number | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [hlMenu, setHlMenu] = useState<{ id: string; rect: DOMRect; text: string } | null>(null);
  /** the highlight the selected words lie in (its button then takes the highlight away instead of adding another) */
  const [selHl, setSelHl] = useState<string | null>(null);
  const highlightsRef = useRef(highlights);
  highlightsRef.current = highlights;
  const [savesIntro, setSavesIntro] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [thumbs, setThumbs] = useState(false);
  const [form, setForm] = useState<FormModel | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [offerGone, setOfferGone] = useState(true);
  // a PDF's Liquid view is prepared in the background from the moment it is added (scanned pages are read too)
  const liq = useLiquid(doc.id);
  useEffect(() => {
    focusDoc(doc.id); // the open book's preparation goes first
    return () => focusDoc('');
  }, [doc.id]);
  const [ocrText, setOcrText] = useState<{ text: string; busy: boolean; p: number } | null>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PdfViewHandle>(null);
  const urls = useRef<string[]>([]);
  // tells the screens underneath (the flapping counters) that a book is open on top of them
  useEffect(() => {
    document.body.dataset.reading = '1';
    return () => {
      delete document.body.dataset.reading;
    };
  }, []);
  const listeningRef = useRef(false);
  const scrubbingRef = useRef(false);
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  listeningRef.current = listening;
  const [flowReady, setFlowReady] = useState(0);

  const isPdf = doc.kind === 'pdf';
  /** Word documents have pages too (Liquid is the reflowed text) */
  const isDocx = doc.kind === 'docx';
  const [docxFail, setDocxFail] = useState(false);
  const [docxBlob, setDocxBlob] = useState<Blob | null>(null);
  // Liquid opens the moment it is chosen, whatever the background work is doing: what is ready is shown, the rest
  // arrives as it is finished, and the end of the text says how far it is (or what went wrong).
  const liquid = !(isPdf || isDocx) || mode === 'liquid' || (isDocx && docxFail);
  /** a PDF's Liquid view that is still being made (it grows while you read) */
  const growing = isPdf && liquid && !liq.ready;
  // (until the book's state is known — a few milliseconds — nothing is said, so a finished book never flashes a status)
  // …unless that takes more than a moment: then what is happening is said all the same, never an empty page
  const [slowKnown, setSlowKnown] = useState(false);
  useEffect(() => {
    if (!growing || liq.known) return setSlowKnown(false);
    const t = setTimeout(() => setSlowKnown(true), 900);
    return () => clearTimeout(t);
  }, [growing, liq.known]);
  const showGrowth = growing && (liq.known || slowKnown);
  /** drawn again from what is kept (bumped when the view is found empty) */
  const [redraw, setRedraw] = useState(0);
  /** a Liquid view that flips pages (set in the typography sheet) */
  const paged = !!settings.pageFlip && liquid && (content?.type === 'flow' || content?.type === 'pdf');
  // the first PDF ever opened: a few words on what Liquid mode is, and why it is sometimes instant and sometimes slow
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    if (!isPdf) return;
    const t = setTimeout(async () => {
      if (await db.get('kv', 'tip:liquid')) return;
      await db.put('kv', 'tip:liquid', Date.now());
      setIntro(true);
    }, 1200);
    return () => clearTimeout(t);
  }, [isPdf]);
  const theme = THEMES.find((t) => t.id === settings.readerTheme) ?? THEMES[0];
  const dark = settings.readerTheme === 'dusk' || settings.readerTheme === 'night';

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let alive = true;
    patchDoc(id, { openedAt: Date.now() }, true);
    loadContent(doc)
      .then(async (c) => {
        if (!alive) return;
        setContent(c);
        if (c.type === 'pdf') {
          const p = await openCached(doc, c.blob);
          if (!alive) return;
          setPdf(p);
          pdfOutline(p).then((o) => alive && o.length && setToc(o.map((x, i) => ({ title: x.title, anchor: `page-${x.page}`, level: x.level, page: x.page, i }))));
        } else if (c.type === 'flow') {
          setToc(c.liquid.toc);
          urls.current.push(...c.liquid.urls);
        }
      })
      .catch((e) => alive && setError(String(e?.message ?? e)));
    db.entries<Highlight | Bookmark>('marks').then((all) => {
      if (!alive) return;
      const mine = all.filter(([k]) => k.startsWith(id + ':')).map(([, v]) => v);
      setHighlights(mine.filter((m): m is Highlight => 'text' in m).sort((a, b) => a.at - b.at));
      setBookmarks(mine.filter((m): m is Bookmark => 'label' in m).sort((a, b) => a.progress - b.progress));
    });
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isDocx) return;
    let alive = true;
    getFile(id).then((b) => alive && b && setDocxBlob(b));
    return () => {
      alive = false;
    };
  }, [id, isDocx]);

  // (the PDF stays open in the little cache of recent books: coming back to it is instant)
  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  // ---------------------------------------------------------------- liquid html
  useLayoutEffect(() => {
    const root = flowRef.current;
    // a PDF's Liquid view comes from what was made of it, so it never waits for the PDF file itself to be opened
    if (!root || !liquid || (!content && !isPdf)) return;
    if (content?.type === 'flow') {
      root.innerHTML = content.liquid.html;
      tidyTables(root);
      delete root.dataset.wrapped;
      bookLang(root);
      setFlowReady((n) => n + 1);
      return;
    }
    if (!isPdf || (content && content.type !== 'pdf')) return;
    let alive = true;
    // the view that is on screen stays until the next one is there (no blank flash, no jump back to the top)
    const keep = readingPlace();
    (async () => {
      const key = `${id}:${LQ_VERSION}`;
      const cached = liq.ready ? await db.get<{ blocks: LBlock[]; scanned: number[] }>('cache', key) : undefined;
      if (!alive) return;
      if (!cached) {
        // not complete yet: show what is ready now and let the view grow as pages arrive
        if (liq.ready) return void rebuildLiquid(doc); // "ready" but nothing saved: make it again (this view follows)
        else if (!liq.busy && !liq.none && !liq.error) queueScan(doc); // nothing is under way: start it now
        return startLive(root, () => alive);
      }
      // the growing view already holds every page: it simply stays (nothing is redrawn, nothing moves)
      if (!cached.scanned.length && liveComplete(root)) {
        afterLiquid(root);
        return;
      }
      let { blocks: cb, scanned: cs } = cached;
      if (cs.length) {
        // pages that were read in the background since this view was made take the place of their pictures
        const { applyStored } = await import('../lib/ocrpage');
        const m = await applyStored(cb, pageStore(id));
        if (m.replaced) {
          cb = m.blocks;
          cs = m.left ? cs : [];
          await db.put('cache', key, { blocks: cb, scanned: cs });
        }
      }
      if (!alive) return;
      root.innerHTML = blocksToHtml(cb, urls.current);
      delete root.dataset.wrapped;
      backTo(keep);
      afterLiquid(root);
    })();
    return () => {
      alive = false;
      liveStop.current();
    };
  }, [content, liquid, liq.ready, redraw]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A growing view with every page in it and nothing still being read. */
  const liveComplete = (root: HTMLElement) => !!doc.pages && !root.querySelector('[data-wait],[data-gap]') && !!root.querySelector(`.pg[data-page="${doc.pages}"]`);

  /**
   * Where the reader is in a Liquid view: the paragraph at the top of the screen (as "the k-th block after the marker
   * of page p", which survives a redraw) and how far it sits from the top.
   */
  const readingPlace = (): { page: number; k: number; dy: number } | null => {
    const root = flowRef.current;
    if (!root || !scroller || !root.childElementCount || !scroller.scrollTop) return null;
    const top = scroller.getBoundingClientRect().top;
    const kids = flowKids(root);
    const i = kids.findIndex((el) => el.getBoundingClientRect().bottom > top + 1);
    if (i < 0) return null;
    let page = 0;
    let k = 0;
    for (let j = i; j >= 0; j--) {
      if (kids[j].matches('.pg[data-page]')) {
        page = Number(kids[j].dataset.page);
        break;
      }
      k++;
    }
    return page ? { page, k, dy: kids[i].getBoundingClientRect().top - top } : null;
  };
  /**
   * Puts that paragraph back where it was. Blocks off screen are only estimated until they are drawn, so it is pinned
   * again for a few frames while the layout settles.
   */
  const backTo = (at: { page: number; k: number; dy: number } | null) => {
    if (!at || !scroller) return;
    restoredLiquid.current = true;
    const pin = (n: number) => {
      let el = flowRef.current?.querySelector<HTMLElement>(`.pg[data-page="${at.page}"]`) ?? null;
      if (el && at.k) {
        const flat = flowKids(flowRef.current!);
        el = flat[flat.indexOf(el) + at.k] ?? null;
      }
      if (!el) return;
      const off = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - at.dy;
      if (Math.abs(off) > 1) scroller.scrollTop += off;
      if (n > 0) requestAnimationFrame(() => pin(n - 1));
    };
    pin(8);
  };

  /**
   * The Liquid view of a book that is still being prepared: the pages that are done are shown at once, pages that are
   * still being read show a small "being read" card, and everything is swapped in place as it arrives. The reader can
   * start reading straight away and the view is complete by the time they reach the end.
   */
  const liveStop = useRef<() => void>(() => {});
  const startLive = async (root: HTMLElement, alive: () => boolean) => {
    const total = doc.pages ?? 0;
    const lst = liquidPageStore(id);
    const ost = pageStore(id);
    const waitHtml = (pn: number) => `<figure class="lq lq-wait" data-wait="${pn}"><i></i><span>Page ${pn} is being read…</span></figure>`;
    const gapHtml = (pn: number) => `<span class="pg" data-page="${pn}"></span><figure class="lq lq-wait" data-gap="${pn}"><i></i><span>Page ${pn} is a hard one: it is read at the end</span></figure>`;
    let next = 1;
    root.innerHTML = '';
    delete root.dataset.wrapped;
    const pageHtml = async (pn: number): Promise<string | null> => {
      let bs = await lst.load(pn);
      if (!bs) {
        const read = await ost.load(pn); // a picture-only book: the pages come straight from the reading
        if (!read) return null;
        bs = [{ t: 'page', page: pn }, ...read];
      }
      const keep: LBlock[] = [];
      let waiting = false;
      for (const b of bs) {
        if (b.t === 'img' && b.kind === 'scan') {
          const read = await ost.load(pn);
          if (read?.length) keep.push(...read);
          else waiting = true;
        } else keep.push(b);
      }
      return blocksToHtml(keep, urls.current) + (waiting ? waitHtml(pn) : '');
    };
    let busy = false;
    let first = true;
    const flush = async () => {
      if (busy || !alive()) return;
      busy = true;
      let changed = false;
      try {
        // which pages are done so far (keys only, nothing big is read)
        const done = new Set<number>();
        for (const pre of ['lqpg', 'ocrpg']) for (const k of await db.keys('cache', `${pre}:${id}:`)) done.add(Number(k.slice(k.lastIndexOf(':') + 1)));
        const lastDone = done.size ? Math.max(...done) : 0;
        // new pages, in order (gathered first and put in at once: one layout instead of one per page). A page that
        // takes long (it is read at the end) holds a place, and the pages after it are shown meanwhile.
        let add = '';
        while (next <= (total || 1e6)) {
          const h = await pageHtml(next);
          if (!alive()) return;
          if (h === null) {
            if (next >= lastDone) break;
            add += gapHtml(next);
          } else add += h;
          next++;
        }
        if (add) {
          root.insertAdjacentHTML('beforeend', add);
          changed = true;
        }
        // pages that held a place and are done now
        for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-gap]'))) {
          const pn = Number(el.dataset.gap);
          const h = await pageHtml(pn);
          if (h !== null) {
            const mark = el.previousElementSibling;
            if (mark?.matches(`.pg[data-page="${pn}"]`)) mark.remove(); // the page brings its own marker
            const tpl = document.createElement('template');
            tpl.innerHTML = h;
            el.replaceWith(tpl.content);
            changed = true;
          }
        }
        // pictures that have been read since: swap them in (the browser keeps the paragraph being read where it is)
        for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-wait]'))) {
          const pn = Number(el.dataset.wait);
          const read = await ost.load(pn);
          if (read?.length) {
            const tpl = document.createElement('template');
            tpl.innerHTML = blocksToHtml(read.filter((b) => b.t !== 'page'), urls.current);
            el.replaceWith(tpl.content);
            changed = true;
          }
        }
        // the rest of the reader (contents, highlights, word count) looks again only when something new came in
        if (changed || first) afterLiquid(root);
        first = false;
      } finally {
        busy = false;
      }
    };
    let timer = 0;
    const kick = () => {
      clearTimeout(timer);
      timer = window.setTimeout(flush, 250);
    };
    const onEv = (e: Event) => (e as CustomEvent<{ id: string }>).detail.id === id && kick();
    window.addEventListener('frogity:page', onEv);
    window.addEventListener('frogity:ocrpage', onEv);
    const iv = window.setInterval(flush, 5000); // in case a message was missed
    liveStop.current = () => {
      window.removeEventListener('frogity:page', onEv);
      window.removeEventListener('frogity:ocrpage', onEv);
      clearInterval(iv);
      clearTimeout(timer);
    };
    await flush();
  };

  // pictures that turned out to be writing were turned into text in the background: show the better version (not mid-listen)
  useEffect(() => {
    const on = async (e: Event) => {
      if ((e as CustomEvent<{ id: string }>).detail.id !== id || !liquid || listen) return;
      const root = flowRef.current;
      const cached = await db.get<{ blocks: LBlock[]; scanned: number[] }>('cache', `${id}:${LQ_VERSION}`);
      if (!root || !cached) return;
      const keep = readingPlace();
      root.innerHTML = blocksToHtml(cached.blocks, urls.current);
      delete root.dataset.wrapped;
      backTo(keep);
      afterLiquid(root);
      toast('Pictures with writing in them are now text');
    };
    window.addEventListener('frogity:figures', on);
    return () => window.removeEventListener('frogity:figures', on);
  }, [id, liquid, listen, scroller]); // eslint-disable-line react-hooks/exhaustive-deps

  // a long book keeps only the paragraphs around the screen switched on (see windowing.ts): scrolling and jumping stay light
  const windowed = useRef<(Windowed & { nested: boolean }) | null>(null);
  useEffect(() => {
    const root = flowRef.current;
    if (!root || !scroller || !flowReady || !liquid || paged || growing) return;
    const w = windowFlow(root, scroller, id);
    windowed.current = w;
    return () => {
      w?.destroy();
      windowed.current = null;
    };
  }, [flowReady, scroller, liquid, paged, growing]);

  // The Liquid view is never left empty. Every second it is checked that some text (or a picture, or the status of the
  // conversion) is on screen; after three empty seconds it is put right, a step at a time: the far parts of a long book
  // switched on again, then the view drawn again from what is kept, then (a PDF) made again from the file. And a PDF whose
  // conversion has nothing working on it any more (the app was closed in the middle, a job was lost) is started again.
  useEffect(() => {
    if (!liquid || paged || !scroller || (!content && !isPdf)) return;
    let blank = 0;
    let step = 0;
    let lastKick = 0;
    const seen = () => {
      const root = flowRef.current;
      if (!root) return false;
      if (document.querySelector('.lq-status-wrap .lq-status')) return true;
      const r = scroller.getBoundingClientRect();
      const x = r.left + r.width / 2;
      for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        for (const dx of [-r.width * 0.25, 0, r.width * 0.25]) {
          const el = document.elementFromPoint(x + dx, r.top + r.height * f);
          if (el && el !== root && root.contains(el) && !el.matches('.chunk') && ((el.textContent ?? '').trim() || el.closest('img,figure,svg,math'))) return true;
        }
      }
      // nothing under those points: some text anywhere on screen will do (short pages, wide margins)
      return Array.from(root.querySelectorAll<HTMLElement>('p,li,h1,h2,h3,h4,figure,img,td,blockquote,pre')).some((el) => {
        const b = el.getBoundingClientRect();
        return b.bottom > r.top && b.top < r.bottom && b.height > 0 && ((el.textContent ?? '').trim() || el.tagName === 'IMG');
      });
    };
    const t = window.setInterval(() => {
      if (document.hidden) return;
      // a conversion nobody is working on: start it again (it carries on from the pages already done)
      if (isPdf && !liq.ready && !liq.none && !liq.error && Date.now() - lastKick > 6000 && !isWorking(doc.id)) {
        lastKick = Date.now();
        prepareNow(doc);
      }
      if (seen()) {
        blank = 0;
        return;
      }
      if (++blank < 3) return;
      blank = 0;
      // text is there but out of view (a far part of a long book not switched on): only that is put right, the
      // view is never drawn again under the reader, which would lose their place
      const empty = (flowRef.current?.textContent ?? '').trim().length < 20;
      if (!empty) step = 0;
      else if (step === 0) step = 1; // nothing at all there: straight to drawing it again
      console.warn('liquid view empty: putting it right, step', step);
      if (step === 0) {
        windowed.current?.refresh();
        setFlowReady((n) => n + 1);
      } else if (!empty) {
        return;
      } else if (step === 1) {
        if (scroller.scrollTop > scroller.scrollHeight) scroller.scrollTop = 0;
        setRedraw((n) => n + 1);
      } else if (step === 2 && isPdf) void rebuildLiquid(doc);
      step++;
    }, 1000);
    return () => clearInterval(t);
  }, [liquid, paged, scroller, content, liq.ready, liq.none, liq.error, doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // does this PDF look like a form? If so, offer to fill it in
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    // not while the page is still drawing or while the phone is busy: wait for a quiet moment, and never block reading
    const t = setTimeout(async () => {
      await new Promise<void>((r) => ((window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback ? (window as unknown as { requestIdleCallback: (f: () => void, o: { timeout: number }) => void }).requestIdleCallback(() => r(), { timeout: 4000 }) : setTimeout(r, 300)));
      if (!alive) return;
      const m = await detectForm(pdf);
      if (!alive || !m) return;
      setForm(m);
      const dismissed = await db.get<boolean>('kv', `formoffer:${id}`);
      if (alive && !dismissed) setOfferGone(false);
    }, 1200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [pdf]); // eslint-disable-line react-hooks/exhaustive-deps

  // a picture's words are read in the background when it is added: pick them up as soon as they are there
  useEffect(() => {
    if (content?.type !== 'image') return;
    let alive = true;
    const load = async () => {
      const c = await db.get<{ words: { t: string; x0: number; y0: number; x1: number; y1: number }[]; w: number; h: number; text: string }>('cache', `${id}:imgocr`);
      if (!alive || !c) return;
      setImgLayer({ words: c.words, w: c.w, h: c.h });
      setOcrText((o) => (o?.busy ? o : { text: c.text, busy: false, p: 1 }));
    };
    load();
    const on = (e: Event) => (e as CustomEvent<{ id: string }>).detail.id === id && load();
    window.addEventListener('frogity:scan', on);
    return () => {
      alive = false;
      window.removeEventListener('frogity:scan', on);
    };
  }, [content, id]);

  useEffect(() => {
    queueScan(doc); // no-op if it was already looked at when it was added
  }, [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const restoredLiquid = useRef(false);
  const restoreLiquidPage = (root: HTMLElement) => {
    if (restoredLiquid.current || !scroller) return;
    if (page > 1) {
      const el = root.querySelector<HTMLElement>(`#page-${page}`);
      if (el) {
        restoredLiquid.current = true;
        if (live.current.paged) goPage(scroller, Math.round((scroller.scrollLeft + el.getBoundingClientRect().left) / Math.max(1, scroller.clientWidth)), false);
        else scroller.scrollTop = topInScroller(scroller, el) - 70;
      } else if (scroller.scrollTop > 40) restoredLiquid.current = true; // the page isn't made yet and they began reading: stay
    } else restoredLiquid.current = true;
  };

  const afterLiquid = (root: HTMLElement) => {
    joinContinuations(root);
    fixLigatures(root);
    foldSources(root);
    bookLang(root);
    if (isPdf) {
      restoreLiquidPage(root);
      // the book's parts. With the PDF's own outline, each entry goes to its title in the text (not just to the top of its page);
      // without one, the titles found in the text — and, only when it has almost none, the sections that open without a title (a new
      // chapter on a fresh page, a break between scenes), named by their first words. A list of contents is never a source of parts.
      const titles = Array.from(root.querySelectorAll<HTMLElement>('h2,h3,h4,h5')).filter((h) => !h.classList.contains('toc-h') && (h.textContent ?? '').trim().length > 0 && (h.textContent ?? '').length < 160);
      const headingFor = (title: string, page?: number) => {
        const n = squashTitle(title);
        if (!n) return null;
        // (an outline may leave out the number the page gives the title: "Baz" is "3 Baz", "Introduction" is "1. Introduction")
        const bare = (t: string) => squashTitle(t.replace(/^\s*(chapter|cap[ií]tulo|chapitre|kapitel|part|parte|teil)?\s*(\d+(\.\d+)*|[IVXLC]+)\.?\s+/i, ''));
        const same = (h: HTMLElement) => {
          const m = squashTitle(h.textContent ?? '');
          if (!m) return false;
          if (m === n || (Math.min(m.length, n.length) > 3 && (m.startsWith(n) || n.startsWith(m)))) return true;
          const a = bare(h.textContent ?? '');
          const b = bare(title);
          return a.length > 2 && a === b;
        };
        const near = page ? titles.filter((h) => (Number(h.dataset.page) || 0) >= page - 1 && (Number(h.dataset.page) || 0) <= page + 2) : [];
        // the first title on or after the outline's page that matches (the same title can come back in another chapter)
        const pick = near.filter(same).sort((a, b) => Math.abs((Number(a.dataset.page) || 0) - (page ?? 0)) - Math.abs((Number(b.dataset.page) || 0) - (page ?? 0)));
        return pick[0] ?? (page ? null : titles.find(same) ?? null);
      };
      setToc((t) => {
        if (t.length) {
          let changed = false;
          const out = t.map((x) => {
            const h = headingFor(x.title, x.page);
            if (!h || x.anchor === h.id) return x;
            changed = true;
            return { ...x, anchor: h.id };
          });
          return changed ? out : t;
        }
        let n = 0;
        const parts = titles.length >= 3 ? titles : Array.from(root.querySelectorAll<HTMLElement>('h2,h3,h4,h5,p.sec')).filter((h) => !h.classList.contains('toc-h') && (h.textContent ?? '').trim().length > 0 && (h.tagName === 'P' || (h.textContent ?? '').length < 160));
        return parts.map((h) => {
          if (!h.id) h.id = `sec-${n++}`;
          const text = (h.textContent ?? '').trim().replace(/\s+/g, ' ');
          const title = h.tagName === 'P' ? text.split(' ').slice(0, 7).join(' ') + '…' : text;
          return { title, anchor: h.id, level: h.tagName === 'P' ? 2 : Number(h.tagName[1]) - 1, page: Number(h.dataset.page) || undefined };
        });
      });
      // the book's own list of contents: each entry leads to its chapter
      for (const e of Array.from(root.querySelectorAll<HTMLElement>('p.toc'))) {
        const title = Array.from(e.childNodes)
          .filter((c) => !(c instanceof HTMLElement && c.classList.contains('tocn')))
          .map((c) => c.textContent ?? '')
          .join('');
        const h = headingFor(title);
        if (h) e.dataset.go = h.id;
      }
      // a book without a list of contents of its own is given one at its start, made from its titles, each leading to its part
      // (like an e-book's contents page); it is made again as the view grows, and never read aloud
      if (!root.querySelector('p.toc:not(.gen)')) {
        root.querySelector('nav.gen-toc')?.remove();
        let parts = titles.filter((h) => h.tagName !== 'H5' && !h.closest('nav'));
        // the book's own title, when it opens the book, is not one of its parts: the contents come after it
        const kids = flowKids(root);
        const first = parts[0];
        const opens = !!first && kids.indexOf(first) >= 0 && kids.indexOf(first) < 6 && Number(first.dataset.page || 1) <= 1 && parts.length > 3;
        if (opens) parts = parts.slice(1);
        if (parts.length >= 3) {
          // levels by the sizes of title the book uses (its largest is the first level), at most three deep
          const sizes = [...new Set(parts.map((h) => Number(h.tagName[1])))].sort((a, b) => a - b);
          // (a numbered title nests by its number: "3.1" under "3.", whatever size it is printed in)
          const lvl = (h: HTMLElement) => {
            const n = /^\s*(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s/.exec(h.textContent ?? '');
            return n ? Math.min(2, n[1].split('.').length - 1) : sizes.indexOf(Number(h.tagName[1]));
          };
          const nav = document.createElement('nav');
          nav.className = 'gen-toc';
          nav.setAttribute('aria-label', tr('Contents'));
          nav.innerHTML =
            `<p class="gen-toc-h">${escapeHtml(tr('Contents'))}</p>` +
            parts
              .filter((h) => lvl(h) <= 2)
              .map((h) => `<p class="toc gen" data-go="${h.id}" style="--l:${lvl(h)}">${escapeHtml((h.textContent ?? '').trim().replace(/\s+/g, ' '))}</p>`)
              .join('');
          // after the book's own title when it opens the book, otherwise before its first part
          const before = parts[0];
          (before.parentElement ?? root).insertBefore(nav, before);
        }
      }
    }
    setFlowReady((n) => n + 1);
  };

  // restore position for flow documents
  useEffect(() => {
    if (!flowReady || !scroller || isPdf || restoredLiquid.current) return;
    restoredLiquid.current = true;
    const v = doc.position?.value ?? doc.progress;
    if (v > 0.001)
      requestAnimationFrame(() => {
        if (live.current.paged) goPage(scroller, Math.round(v * (pageCount(scroller) - 1)), false);
        // a long book remembers the block itself (the fraction of a layout that is partly estimated would land somewhere else)
        else if (doc.position?.at != null && windowed.current && !!doc.position.atn === windowed.current.nested) windowed.current.goTo(doc.position.at, doc.position.atdy);
        else scroller.scrollTop = v * (scroller.scrollHeight - scroller.clientHeight);
      });
  }, [flowReady, scroller]); // eslint-disable-line react-hooks/exhaustive-deps

  // highlights
  useEffect(() => {
    const root = flowRef.current;
    if (root && flowReady) applyHighlights(root, highlights);
  }, [flowReady, highlights]);

  // ---------------------------------------------------------------- the book's characters, and their names in colour
  const [chars, setChars] = useState<BookChars | null>(null);
  const [charsBusy, setCharsBusy] = useState(false);
  const [nameCol, setNameCol] = useState<NameColours>({ by: {} });
  useEffect(() => {
    let live = true;
    const load = () => {
      void savedChars(id).then((c) => live && c && setChars(c));
      void nameColours(id).then((c) => live && setNameCol(c));
    };
    load();
    const on = (e: Event) => (e as CustomEvent<{ docId: string }>).detail?.docId === id && load();
    window.addEventListener(CHARS_EVENT, on);
    return () => {
      live = false;
      window.removeEventListener(CHARS_EVENT, on);
    };
  }, [id]);
  /** gathers the characters up to where the reader is (in the background; kept for the book's page in Saved) */
  const refreshChars = async (force = false) => {
    if (!liquid && !isPdf) return;
    setCharsBusy(true);
    try {
      const text = await getDocTextRef.current();
      const reached = isPdf && !liquid ? page / Math.max(1, doc.pages ?? 1) : progRef.current;
      setChars(await gatherChars(id, text, reached, force));
    } catch {
      /* no readable text */
    }
    setCharsBusy(false);
  };
  // a while after the book opens (only a book with a story to it: a long text), and again when the sheet is opened
  useEffect(() => {
    if (!flowReady || growing) return;
    const t = setTimeout(() => {
      if ((flowRef.current?.textContent?.length ?? 0) > 20_000) void refreshChars();
    }, 9000);
    return () => clearTimeout(t);
  }, [flowReady, growing, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (sheet === 'chars') void refreshChars();
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const root = flowRef.current;
    if (!root || !flowReady) return;
    const list = chars?.list ?? [];
    const names = list.map((c) => ({ forms: [...c.forms, ...c.aka.filter((a) => !list.some((o) => o !== c && o.forms.includes(a)))], colour: colourFor(nameCol, list, c.name) ?? '' })).filter((x) => x.colour);
    const t = setTimeout(() => applyNameColours(root, names), 60);
    return () => clearTimeout(t);
  }, [flowReady, chars, nameCol]);
  const changeColours = (c: NameColours) => {
    setNameCol(c);
    void setNameColours(id, c);
  };
  const charSummaryFor = async (c: CharEntry) => {
    const text = await getDocTextRef.current();
    const reached = isPdf && !liquid ? page / Math.max(1, doc.pages ?? 1) : progRef.current;
    const info = charInfo(text, { name: c.name, forms: c.forms, icase: false, strong: true }, Math.round(text.length * Math.min(1, reached)) + 600);
    return charSummary(info, doc.name, id, flowRef.current?.dataset.lang);
  };

  // ---------------------------------------------------------------- status bar & theme
  useEffect(() => {
    setStatusBar(dark, theme.bg);
  }, [dark, theme.bg]);

  // ---------------------------------------------------------------- reading time (+ learns your pace, keeps a place-holder bookmark)
  useEffect(() => {
    let last = Date.now();
    let lastAct = Date.now();
    let session = 0;
    let lastProg = progRef.current;
    let lastPage = live.current.page;
    let accMs = 0;
    let accWords = 0;
    let accPages = 0;
    const act = () => (lastAct = Date.now());
    const el = scroller;
    el?.addEventListener('scroll', act, { passive: true });
    window.addEventListener('pointerdown', act);
    const tick = (final = false) => {
      const n = Date.now();
      const active = document.visibilityState === 'visible' && (n - lastAct < 120_000 || listeningRef.current);
      const st = live.current;
      if (active) {
        const dt = Math.min(n - last, 30_000);
        addReading(dt, id, listeningRef.current);
        session += dt;
        // --- learn the reader's own speed (smoothly: each minute of evidence moves it a fifth of the way)
        const dp = progRef.current - lastProg;
        const dPages = st.page - lastPage;
        if (!st.isPdf || st.liquid) {
          if (dp >= 0 && dp < 0.15) {
            accMs += dt;
            accWords += dp * wordsRef.current;
          }
        } else if (dPages >= 0 && dPages <= 3) {
          accMs += dt;
          accPages += dPages;
        }
        if (accMs >= 60_000 && (!st.isPdf || st.liquid) && wordsRef.current > 500) {
          if (accWords >= 60) {
            const sample = Math.max(60, Math.min(900, accWords / (accMs / 60_000)));
            updateSettings({ wpm: Math.round(settingsRef.current.wpm * 0.8 + sample * 0.2) });
          }
          accMs = 0;
          accWords = 0;
        } else if (accMs >= 150_000 && st.isPdf && !st.liquid) {
          if (accPages >= 1) {
            const sample = Math.max(15, Math.min(900, accMs / 1000 / accPages));
            updateSettings({ secPerPage: Math.round(settingsRef.current.secPerPage * 0.8 + sample * 0.2) });
          }
          accMs = 0;
          accPages = 0;
        }
        // --- once you have really been reading, keep a bookmark where you are
        if (!final && (liveDoc.current.readMs ?? 0) + session >= AUTO_MARK_MS) autoMark.current();
      }
      lastProg = progRef.current;
      lastPage = st.page;
      last = n;
      setNow(new Date());
    };
    const t = setInterval(() => tick(), 15_000);
    const hide = () => document.visibilityState === 'hidden' && tick();
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearInterval(t);
      tick(true);
      document.removeEventListener('visibilitychange', hide);
      el?.removeEventListener('scroll', act);
      window.removeEventListener('pointerdown', act);
    };
  }, [scroller, id]);

  // ---------------------------------------------------------------- progress + chrome on scroll
  // One rAF-throttled listener; the progress bar is moved directly so scrolling never re-renders the reader.
  const saveT = useRef(0);
  /** the place is saved a moment after scrolling stops, and at once when the app is put away or closed (it may be killed then) */
  const pendingSave = useRef<(() => void) | null>(null);
  const later = (f: () => void, ms: number) => {
    pendingSave.current = f;
    return window.setTimeout(() => {
      pendingSave.current = null;
      f();
    }, ms);
  };
  useEffect(() => {
    const gone = () => {
      const f = pendingSave.current;
      pendingSave.current = null;
      clearTimeout(saveT.current);
      f?.();
    };
    const now = () => document.visibilityState === 'hidden' && gone();
    document.addEventListener('visibilitychange', now);
    window.addEventListener('pagehide', gone);
    return () => {
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('pagehide', gone);
    };
  }, []);
  const lastY = useRef(0);
  const barRef = useRef<HTMLDivElement>(null);
  const progRef = useRef(doc.progress);
  const autoMark = useRef<() => void>(() => {});
  const liveDoc = useRef(doc);
  liveDoc.current = doc;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const wordsRef = useRef(0);
  const progT = useRef(0);
  const setProg = useCallback((p: number) => {
    progRef.current = p;
    if (barRef.current) {
      barRef.current.style.width = `${(p * 100).toFixed(1)}%`;
      barRef.current.parentElement?.style.setProperty('--p', p.toFixed(4));
    }
    clearTimeout(progT.current);
    progT.current = window.setTimeout(() => setProgress(p), 400);
  }, []);
  const live = useRef({ page, growing, finished: !!doc.finished, liquid, isPdf, paged });
  live.current = { page, growing, finished: !!doc.finished, liquid, isPdf, paged };

  const onPdfPage = useCallback(
    (p: number) => {
      setPage(p);
      clearTimeout(saveT.current);
      saveT.current = later(() => patchDoc(id, { progress: progRef.current, position: { mode: 'page', value: p, pick: pickRef.current } }), 700);
    },
    [id],
  );

  useEffect(() => {
    const el = scroller;
    if (!el) return;
    let raf = 0;
    let markers: HTMLElement[] = [];
    let markerTops: number[] = [];
    let markersAt = 0;
    const frame = () => {
      raf = 0;
      // the long book corrected its own layout, keeping the reader's place: not the reader moving (the controls stay as they
      // are), but where the reader is must still be remembered
      const moved = windowMoved();
      const st = live.current;
      const flip = st.paged;
      const y = flip ? el.scrollLeft : el.scrollTop;
      const dy = y - lastY.current;
      lastY.current = y;
      if (!flip && !moved) {
        // the controls never leave while the position bar is under a finger: it moves the page, and the bar must stay where it is held
        if (scrubbingRef.current) {
          /* stay */
        } else if (y > 120 && dy > 10 && !listeningRef.current) setChrome(false);
        else if (dy < -14) setChrome(true);
      }
      if (!st.liquid) return;
      const max = flip ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
      const prog = max > 0 ? y / max : 0;
      setProg(prog);
      let p = st.page;
      if (st.isPdf && flip) {
        const ms = Array.from(flowRef.current?.querySelectorAll<HTMLElement>('.pg') ?? []);
        let at = ms[0];
        for (const m of ms) {
          if (m.getBoundingClientRect().left <= el.clientWidth * 0.8) at = m;
          else break;
        }
        if (at) {
          p = Number(at.dataset.page) || 1;
          if (p !== st.page) setPage(p);
        }
      } else if (st.isPdf) {
        const now = performance.now();
        if (!markers.length || now - markersAt > 2500) {
          markers = Array.from(flowRef.current?.querySelectorAll<HTMLElement>('.pg') ?? []);
          // where each page starts, measured in the scroller's own terms (offsetTop counts from the nearest positioned box, which is
          // not the scroller: every page would seem to be above the reader, and the place would always be the last page)
          const base = el.getBoundingClientRect().top - el.scrollTop;
          markerTops = markers.map((m) => m.getBoundingClientRect().top - base);
          markersAt = now;
        }
        if (markers.length) {
          let lo = 0;
          let hi = markers.length - 1;
          while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (markerTops[mid] <= y + 120) lo = mid;
            else hi = mid - 1;
          }
          p = Number(markers[lo].dataset.page) || 1;
          if (p !== st.page) setPage(p);
        }
      }
      clearTimeout(saveT.current);
      saveT.current = later(() => {
        const s2 = live.current;
        patchDoc(id, {
          progress: s2.isPdf ? (doc.pages ? p / doc.pages : prog) : prog,
          position: s2.isPdf ? { mode: 'liquid', value: p, pick: pickRef.current } : { mode: 'liquid', value: prog, pick: pickRef.current, ...(windowed.current ? { at: windowed.current.topIndex(), atdy: Math.round(windowed.current.topDy()), ...(windowed.current.nested ? { atn: true } : {}) } : {}) },
        });
      }, 800);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    el.addEventListener('scroll', on, { passive: true });
    return () => {
      el.removeEventListener('scroll', on);
      cancelAnimationFrame(raf);
    };
  }, [scroller, id, doc.pages, setProg]);

  // ---------------------------------------------------------------- long-press a word (PDF pages, OCR'd photos)
  useEffect(() => {
    const el = scroller;
    if (!el) return;
    let t = 0;
    let sx = 0;
    let sy = 0;
    const down = (e: TouchEvent) => {
      clearTimeout(t);
      const tg = e.target as HTMLElement;
      if (e.touches.length !== 1 || !tg.closest?.('.textLayer span, .ocr-layer span')) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      t = window.setTimeout(() => {
        const sel = window.getSelection();
        // if the platform already selected something, leave it alone
        if (sel && !sel.isCollapsed && sel.toString().trim()) return;
        const w = wordAt(sx, sy);
        if (!w || !sel) return;
        sel.removeAllRanges();
        sel.addRange(w.range);
        setSelRect(w.rect);
        tap('medium');
      }, 480);
    };
    const move = (e: TouchEvent) => {
      if (Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) clearTimeout(t);
    };
    const up = () => clearTimeout(t);
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: true });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      clearTimeout(t);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [scroller]);

  // ---------------------------------------------------------------- selection
  useEffect(() => {
    let t = 0;
    let raf = 0;
    const measure = () => {
      const sel = window.getSelection();
      // (a double tap between two words selects only the space: nothing to show a menu for)
      if (!sel || sel.isCollapsed || !sel.rangeCount || !scroller || !/[\p{L}\p{N}]/u.test(sel.toString())) return setSelRect(null);
      const r = sel.getRangeAt(0);
      if (!scroller.contains(r.commonAncestorContainer)) return setSelRect(null);
      const b = r.getBoundingClientRect();
      if (!b.width && !b.height) return;
      // (by position in the text, not by element: a selection can begin at the very edge of a highlight, just outside its mark)
      const root = flowRef.current;
      const span = root && highlightsRef.current.length ? selectionSpan(root, sel) : null;
      const inHl = span ? locateHighlights(root!, highlightsRef.current).find((p) => p.s <= span.s && p.e >= span.e) : undefined;
      setSelHl(inHl?.id ?? null);
      setSelWords(sel.toString().trim().split(/\s+/).filter(Boolean).length);
      setSelRect((old) => (old && Math.abs(old.top - b.top) < 1 && Math.abs(old.left - b.left) < 1 && Math.abs(old.width - b.width) < 1 ? old : b));
    };
    // wait for the selection (and its drag handles) to settle before showing the menu
    const on = () => {
      clearTimeout(t);
      t = window.setTimeout(measure, 220);
    };
    // keep the menu attached to the words while the page scrolls
    const follow = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!window.getSelection()?.isCollapsed) measure();
      });
    };
    document.addEventListener('selectionchange', on);
    scroller?.addEventListener('scroll', follow, { passive: true });
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
      document.removeEventListener('selectionchange', on);
      scroller?.removeEventListener('scroll', follow);
    };
  }, [scroller]);

  const selectionText = () => window.getSelection()?.toString().trim() ?? '';
  const clearSel = () => {
    window.getSelection()?.removeAllRanges();
    setSelRect(null);
  };

  // a sheet, the word card or a picture opening over the page takes the selection (and its menu) away, so the two never sit
  // one on top of the other
  const overlay = !!sheet || !!lookup || !!zoom || thumbs || formOpen;
  useEffect(() => {
    if (!overlay) return;
    window.getSelection()?.removeAllRanges();
    setSelRect(null);
    setHlMenu(null);
  }, [overlay]);

  // ---------------------------------------------------------------- back button
  useEffect(
    () =>
      onBack(() => {
        if (find !== null) {
          closeFind();
          return true;
        }
        if (listen) {
          setListen(false);
          return true;
        }
        if (thumbs) {
          setThumbs(false);
          return true;
        }
        // (the latest close: the one this handler was made with knows only the page and view the book opened at, and would save
        // those as the place to come back to)
        closeRef.current();
        return true;
      }),
    [find, listen, thumbs], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const closeRef = useRef<() => void>(() => {});
  /** How far through the text the reader is (0–1), whether it scrolls or turns pages. */
  const placeNow = () => {
    if (!scroller) return 0;
    if (live.current.paged) {
      const n = pageCount(scroller);
      return n > 1 ? pageIndex(scroller) / (n - 1) : 0;
    }
    const max = scroller.scrollHeight - scroller.clientHeight;
    return max > 0 ? Math.min(1, scroller.scrollTop / max) : 0;
  };
  /** Brings a piece of the text into view: by turning to its page, or by scrolling to it. */
  const showEl = (el: Element | null | undefined, block: ScrollLogicalPosition = 'start', smooth = false) => {
    if (!el || !scroller) return;
    if (live.current.paged) goPage(scroller, pageOf(scroller, el), false);
    else {
      windowed.current?.reveal(el);
      el.scrollIntoView({ block, behavior: smooth ? 'smooth' : 'auto' });
    }
  };
  /**
   * Goes to a part of the book and stays there: on a phone the page can still be settling after the jump (letters loading,
   * pictures taking their size, far parts of a long book being laid out), which would carry the reader off. For a moment after
   * the jump the place is checked and put back, unless the reader starts moving the page.
   */
  const settleJump = useRef(() => {});
  const jumpTo = (el: Element | null | undefined) => {
    if (!el || !scroller) return false;
    settleJump.current();
    if (live.current.paged) {
      goPage(scroller, pageOf(scroller, el), false);
      return true;
    }
    windowed.current?.reveal(el);
    const want = () => scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop = want();
    let stop = false;
    const quit = () => (stop = true);
    const t0 = performance.now();
    const check = () => {
      if (stop || !el.isConnected) return done();
      const off = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (Math.abs(off) > 3) scroller.scrollTop = want();
      if (performance.now() - t0 < 1600) raf = requestAnimationFrame(check);
      else done();
    };
    let raf = requestAnimationFrame(check);
    const evs = ['touchstart', 'wheel', 'pointerdown', 'keydown'] as const;
    const done = () => {
      cancelAnimationFrame(raf);
      evs.forEach((n) => scroller.removeEventListener(n, quit));
    };
    evs.forEach((n) => scroller.addEventListener(n, quit, { passive: true }));
    settleJump.current = () => {
      stop = true;
      done();
    };
    return true;
  };

  const close = () => {
    clearTimeout(saveT.current);
    pendingSave.current = null;
    if ((liveDoc.current.readMs ?? 0) >= AUTO_MARK_MS) autoMark.current();
    if (scroller && liquid && !isPdf) {
      // only once the text is on screen and back at its place: a book closed while it is still opening keeps the place it had
      if (flowReady && restoredLiquid.current && content?.type === 'flow') {
        const prog = placeNow();
        patchDoc(id, { progress: prog, position: { mode: 'liquid', value: prog, pick: pickRef.current, ...(windowed.current ? { at: windowed.current.topIndex(), atdy: Math.round(windowed.current.topDy()), ...(windowed.current.nested ? { atn: true } : {}) } : {}) } });
      }
    } else if (isPdf) patchDoc(id, { position: { mode, value: page, pick: pickRef.current } });
    else if (isDocx && !liquid) patchDoc(id, { progress: progRef.current, position: { mode: 'page', value: progRef.current, pick: pickRef.current } });
    onClose();
  };
  closeRef.current = close;

  // ---------------------------------------------------------------- the end of the book: pull past it to finish and remove
  const endable = !error && !!content && !growing && (isPdf ? (liquid ? !!flowReady : !!pdf) : isDocx && !liquid ? !!docxBlob : content.type === 'code' || (content.type === 'flow' && !!flowReady));
  const [finale, setFinale] = useState(false);
  const finishAndRemove = () => {
    tap('medium');
    clearTimeout(saveT.current);
    setFinale(true); // the celebration plays first; the book leaves the shelf when it is over
  };
  const finishNow = async () => {
    tap('light');
    const linked = !!doc.uri;
    if (doc.uri) (await import('../lib/linked')).ignoreUri(doc.uri);
    await patchDoc(id, { finished: true, progress: 1 });
    await removeDoc(id);
    onClose();
    // the counter on the shelf flips first; the message (and its Undo) comes in once it has
    setTimeout(
      () =>
        toast(linked ? 'Finished · taken off your shelf · Undo' : 'Finished · removed · Undo', undefined, () => {
          void import('../lib/store').then((m) => m.undoRemoval());
        }),
      1700,
    );
  };
  useEndPull(scroller, { paged, enabled: endable, onTrigger: finishAndRemove, lastBlock: () => { const root = flowRef.current; if (!root) return null; const kids = flowKids(root); return kids[kids.length - 1]; } });

  // ---------------------------------------------------------------- actions
  const switchMode = (m: 'page' | 'liquid') => {
    if (m === mode) return;
    restoredLiquid.current = false;
    setMode(m);
    pickRef.current = true; // for this document only: the default for new ones stays what Settings says
    patchDoc(id, { position: { mode: m, value: isDocx ? progRef.current : page, pick: true } });
    if (m === 'page') setTimeout(() => pdfRef.current?.goTo(page), 100);
  };

  // ---- Read ⇄ Listen: the Listen card folds itself into the ball on the bar (that ball is where the reading is), and opens
  // out of it again. One shape all the way: the card's corners round off as it shrinks onto the ball, its contents fade first.
  const listenBox = useRef<HTMLDivElement>(null);
  const [listenFolding, setListenFolding] = useState(false);
  const openFrom = useRef<{ x: number; y: number } | null>(null);
  const popBall = useRef(false);
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ballAt = () => {
    const r = document.querySelector('.r-dock .bar-slot .scrub-thumb')?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  };
  /** the card as it is, and as the ball (14px, at `to`) */
  const asBall = (card: HTMLElement, to: { x: number; y: number }): Keyframe[] => {
    const r = card.getBoundingClientRect();
    const d = 14;
    const ix = Math.max(0, (r.width - d) / 2);
    const iy = Math.max(0, (r.height - d) / 2);
    const cs = getComputedStyle(card);
    const round = cs.borderTopLeftRadius || '28px';
    // (the card takes the ball's own colour as it closes on it, so it is plainly the ball it becomes)
    const ball = getComputedStyle(document.querySelector('.r-dock .bar-slot .scrub-thumb') ?? card).backgroundColor;
    const move = `translate(${to.x - (r.left + r.width / 2)}px, ${to.y - (r.top + r.height / 2)}px)`;
    return [
      { transform: 'translate(0px, 0px)', clipPath: `inset(0px 0px 0px 0px round ${round})`, backgroundColor: cs.backgroundColor, offset: 0 },
      { backgroundColor: cs.backgroundColor, offset: 0.45 },
      { transform: move, clipPath: `inset(${iy}px ${ix}px ${iy}px ${ix}px round ${d / 2}px)`, backgroundColor: ball, boxShadow: 'none', offset: 1 },
    ];
  };
  const listenCard = () => listenBox.current?.querySelector<HTMLElement>('.listen') ?? null;
  useLayoutEffect(() => {
    const card = listen ? listenCard() : null;
    const from = openFrom.current;
    openFrom.current = null;
    if (!card || !from) return;
    card.getAnimations().forEach((a) => a.cancel()); // (its own rise is replaced by the opening)
    card.animate(asBall(card, from).reverse().map((k) => ({ ...k, offset: 1 - Number(k.offset) })), { duration: 430, easing: 'cubic-bezier(.2,.85,.25,1)' });
    for (const el of Array.from(card.children) as HTMLElement[]) el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 430, easing: 'ease-out' });
  }, [listen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (listen || !popBall.current) return;
    popBall.current = false;
    // the ball takes the card in: a small bounce
    requestAnimationFrame(() => document.querySelector('.r-dock .bar-slot .scrub-thumb')?.animate([{ transform: 'scale(1.9)' }, { transform: 'scale(0.9)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' }));
  }, [listen]);

  const toggleListen = (v: 'read' | 'listen') => {
    if (v === 'listen') {
      if (listenFolding) return;
      if (paged) {
        // Listen follows the text down the page; with turning pages it would have nothing steady to follow
        toast('Listen works with scrolling. Switch to scrolling →', undefined, () => {
          updateSettings({ pageFlip: false });
          setTimeout(() => toggleListen('listen'), 700);
        });
        return;
      }
      if (isPdf && !liq.ready) {
        // Listen reads the whole Liquid view, which is still being made
        toast(liq.error || liq.none ? 'Listen needs the Liquid view, which isn’t available for this PDF' : `Listen opens when Liquid is ready · ${Math.round(liq.progress * 100)}%`);
        return;
      }
      if (!liquid) switchMode('liquid');
      openFrom.current = still() ? null : ballAt();
      setListen(true);
      setChrome(true);
      return;
    }
    const card = listenCard();
    const to = ballAt();
    if (!listen || listenFolding || !card || !to || still()) return void setListen(false);
    setListenFolding(true);
    for (const el of Array.from(card.children) as HTMLElement[]) el.animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration: 340, fill: 'forwards' });
    const anim = card.animate(asBall(card, to), { duration: 340, easing: 'cubic-bezier(.55,0,.3,1)', fill: 'forwards' });
    const done = () => {
      popBall.current = true;
      setListen(false);
      setListenFolding(false);
    };
    anim.onfinish = done;
    anim.oncancel = done;
  };

  const contentTapRef = useRef<(e: React.MouseEvent) => void>(() => {});
  /** the same function from render to render (so the pages are not redrawn for nothing) */
  const onPageTap = useCallback((e: React.MouseEvent) => contentTapRef.current(e), []);
  const onContentTap = (e: React.MouseEvent) => {
    if (selectionText()) return;
    const target = e.target as HTMLElement;
    // a highlight: its own little menu (to remove it, look it up or copy it)
    const mk = target.closest<HTMLElement>('mark.hl');
    if (mk?.dataset.id) {
      const parts = Array.from(flowRef.current?.querySelectorAll<HTMLElement>(`mark.hl[data-id="${mk.dataset.id}"]`) ?? [mk]);
      setHlMenu({ id: mk.dataset.id, rect: parts[0].getBoundingClientRect(), text: parts.map((p) => p.textContent ?? '').join('') });
      return;
    }
    // an entry of the book's own list of contents: straight to that chapter
    const entry = target.closest<HTMLElement>('p.toc[data-go]');
    if (entry?.dataset.go) {
      const h = flowRef.current?.querySelector<HTMLElement>(`#${CSS.escape(entry.dataset.go)}`);
      if (h) {
        tap('select');
        showEl(h);
        return;
      }
    }
    if (target.closest('a')) {
      const a = target.closest('a')!;
      const href = a.getAttribute('href') ?? '';
      if (href.startsWith('#zim:')) {
        // a link to another article of the archive this page came from
        e.preventDefault();
        tap('select');
        if (doc.zim) window.dispatchEvent(new CustomEvent('frogity:zim-link', { detail: { archive: doc.zim.archive, ref: href.slice(5), from: doc.id } }));
        return;
      }
      if (href.startsWith('#')) {
        e.preventDefault();
        let el: Element | null = null;
        try {
          el = flowRef.current?.querySelector(`#${CSS.escape(decodeURIComponent(href.slice(1)))}`) ?? null;
        } catch {
          /* not a place in this text */
        }
        showEl(el, 'start', true);
      }
      return;
    }
    const fig = target.closest<HTMLElement>('figure.lq, .flow figure');
    if (fig) {
      const src = fig.dataset.src ?? fig.querySelector('img')?.getAttribute('src');
      if (src) {
        const w = Number(fig.dataset.w) || 1;
        const h = Number(fig.dataset.h) || 1;
        setZoom({ src, mask: !!fig.querySelector('.mask'), ratio: w / h });
        return;
      }
    }
    if (listening && target.closest('.s')) return;
    setChrome((c) => !c);
  };
  contentTapRef.current = onContentTap;

  // the natural voice chosen for this book's language is loaded (or finishes downloading) in the background while the book is
  // read, so pressing Listen starts in that voice straight away
  const voicePrefs = settings.voiceByLang;
  useEffect(() => {
    const root = flowRef.current;
    if (!flowReady || !root) return;
    const t = setTimeout(() => {
      const lang = readingLang(id, () => Array.from(root.querySelectorAll('p'), (p) => p.textContent).slice(0, 120).join(' '));
      warmVoiceFor(lang.slice(0, 2));
    }, 900);
    return () => clearTimeout(t);
  }, [flowReady, id, voicePrefs]);

  // a book in a language whose dictionary (or voice) is not on the phone: offered as soon as the book opens, before any word
  // is looked up
  const [langOffer, setLangOffer] = useState<{ lang: string; items: DlItem[] } | null>(null);
  useEffect(() => {
    const root = flowRef.current;
    if (!flowReady || !root) return;
    let live = true;
    const t = setTimeout(async () => {
      const sample = Array.from(root.querySelectorAll('p'), (p) => p.textContent).slice(0, 120).join(' ');
      if (sample.length < 400) return; // too little text to be sure of the language
      const l = readingLang(id, () => sample).slice(0, 2);
      if (offeredLangs.has(l)) return;
      const o = await offerFor(l);
      if (!live || !o) return;
      offeredLangs.add(l);
      setLangOffer(o);
    }, 1200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [flowReady, id]);

  // the words a lookup was opened for, so the word sheet can highlight them too
  // the language words are looked up in: the book's. On original pages there is no text view to ask, so it is told from the words
  // of the pages on screen (never taken for English: "red" and "come" are Spanish words too)
  const pageLang = useRef<{ id: string; l: string } | null>(null);
  const wordLang = () => {
    const known = flowRef.current?.dataset.lang;
    if (known) return known;
    if (pageLang.current?.id === id) return pageLang.current.l;
    const text = Array.from(scroller?.querySelectorAll('.textLayer, .ocr-layer') ?? [], (e) => e.textContent ?? '').join(' ');
    if (text.length < 80) return userLang();
    const l = readingLang(id, () => text).slice(0, 2);
    if (text.length > 600) pageLang.current = { id, l };
    return l;
  };
  /** The language of the sentence a word was picked from, when it is clearly not the book's (a quotation, an exercise, a page with two). */
  const lookupLang = useRef<string | null>(null);
  const noteLang = (from: Node | null | undefined) => {
    lookupLang.current = null;
    const el = (from?.nodeType === 1 ? from : from?.parentElement) as HTMLElement | null | undefined;
    const layer = el?.closest('.textLayer, .ocr-layer');
    let text = '';
    if (layer) {
      // the printed lines around it
      const lines = Array.from(layer.querySelectorAll('span'), (x) => x.textContent ?? '');
      const at = Array.from(layer.querySelectorAll('span')).findIndex((x) => x === el || x.contains(el!));
      text = lines.slice(Math.max(0, at - 6), at + 7).join(' ');
    } else text = el?.closest('p, li, blockquote, td, th, dd, h1, h2, h3, h4')?.textContent ?? '';
    if ((text.match(/\p{L}+/gu) ?? []).length < 12) return;
    const g = detectLanguage(text.slice(0, 900));
    const l = g.lang.slice(0, 2);
    if (g.conf > 0.55 && isDictLang(l) && l !== wordLang()) lookupLang.current = l;
  };
  const lookupAnchor = useRef<ReturnType<typeof anchorFromSelection>>(null);
  /** Highlights the selected words (or the words a lookup was opened for). Words already highlighted are not highlighted again; a
   * selection that overlaps highlights joins them into one, so a passage is only ever marked once (and removed with one tap). */
  const addHighlight = async (given?: ReturnType<typeof anchorFromSelection>) => {
    const root = flowRef.current;
    const sel = window.getSelection();
    if (!root || (!given && !sel)) return;
    let span = given ? locateHighlights(root, [{ id: '_', text: given.text, prefix: given.prefix }])[0] ?? null : selectionSpan(root, sel!);
    if (!span) return;
    const placed = locateHighlights(root, highlightsRef.current);
    if (placed.some((p) => p.s <= span!.s && p.e >= span!.e)) {
      clearSel();
      return void toast(tr('Already highlighted'));
    }
    const touching = placed.filter((p) => p.s <= span!.e && p.e >= span!.s);
    span = { s: Math.min(span.s, ...touching.map((p) => p.s)), e: Math.max(span.e, ...touching.map((p) => p.e)) };
    let a = spanText(root, span.s, span.e);
    if (!a) return;
    // (no stray spaces at either end)
    const lead = a.text.length - a.text.trimStart().length;
    const tail = a.text.length - a.text.trimEnd().length;
    if (lead || tail) a = spanText(root, span.s + lead, span.e - tail);
    if (!a || !a.text.trim()) return;
    const old = highlightsRef.current.filter((h) => touching.some((t) => t.id === h.id));
    await Promise.all(old.map((o) => db.del('marks', `${id}:h:${o.id}`)));
    const h: Highlight = { id: db.uid(), docId: id, text: a.text, prefix: a.prefix, at: old.length ? Math.min(...old.map((o) => o.at)) : Date.now(), progress, lang: flowRef.current?.dataset.lang };
    await db.put('marks', `${id}:h:${h.id}`, h);
    clearSel();
    setHighlights((l) => [...l.filter((x) => !old.some((o) => o.id === x.id)), h]);
    tap();
    savesChanged();
    // every highlight is also a save; the first one ever says where they all go
    const seen = await db.get<boolean>('kv', 'saves:intro').catch(() => true);
    if (!seen) {
      db.put('kv', 'saves:intro', true).catch(() => {});
      setSavesIntro(true);
    } else if (old.length) toast(tr('Joined with your highlight'));
    else toast(tr(kindOf(a.text) === 'word' ? 'Saved · see all your saves' : 'Highlighted and saved · see all'), undefined, () => window.dispatchEvent(new Event('frogity:show-saves')));
  };
  /** Takes a highlight away (with Undo). */
  const removeHighlight = async (hid: string) => {
    const gone = highlightsRef.current.find((h) => h.id === hid);
    if (!gone) return;
    await db.del('marks', `${id}:h:${hid}`);
    setHighlights((l) => l.filter((x) => x.id !== hid));
    savesChanged();
    tap('light');
    toast(tr('Highlight removed · Undo'), undefined, () => {
      // (only if nothing has been highlighted over the same words since)
      const root = flowRef.current;
      if (highlightsRef.current.some((h) => h.id === gone.id)) return;
      if (root) {
        const [g] = locateHighlights(root, [gone]);
        if (g && locateHighlights(root, highlightsRef.current).some((p) => p.s < g.e && p.e > g.s)) return;
      }
      void db.put('marks', `${id}:h:${gone.id}`, gone).then(() => {
        setHighlights((l) => (l.some((x) => x.id === gone.id) ? l : [...l, gone]));
        savesChanged();
      });
    });
  };
  // highlights saved twice over the same words (by earlier versions) become one, once, when the book opens
  const tidiedHl = useRef(false);
  useEffect(() => {
    const root = flowRef.current;
    if (!root || !flowReady || tidiedHl.current || highlights.length < 2) return;
    tidiedHl.current = true;
    const placed = locateHighlights(root, highlights).sort((a, b) => a.s - b.s || b.e - a.e);
    const drop: string[] = [];
    let keep = placed[0];
    for (const p of placed.slice(1)) {
      if (keep && p.s < keep.e) {
        // the later one goes when it lies inside the first; overlapping ones are joined into the first
        if (p.e > keep.e) {
          const a = spanText(root, keep.s, p.e);
          const k = highlights.find((h) => h.id === keep.id);
          if (a && k) {
            const merged = { ...k, text: a.text, prefix: a.prefix };
            void db.put('marks', `${id}:h:${k.id}`, merged);
            setHighlights((l) => l.map((x) => (x.id === k.id ? merged : x)));
          }
          keep = { ...keep, e: p.e };
        }
        drop.push(p.id);
      } else keep = p;
    }
    if (!drop.length) return;
    void Promise.all(drop.map((d) => db.del('marks', `${id}:h:${d}`))).then(savesChanged);
    setHighlights((l) => l.filter((x) => !drop.includes(x.id)));
  }, [flowReady, highlights]); // eslint-disable-line react-hooks/exhaustive-deps
  // opened from Saved: go to that passage once the text is there
  useEffect(() => {
    if (!flowReady) return;
    const go = (hid: string) => {
      if (!liquid) switchMode('liquid');
      setTimeout(() => showEl(flowRef.current?.querySelector(`mark.hl[data-id="${hid}"]`), 'center', true), liquid ? 250 : 900);
    };
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem('jump:h:' + id);
      if (pending) sessionStorage.removeItem('jump:h:' + id);
    } catch {
      /* private mode */
    }
    if (pending) go(pending);
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ docId: string; id: string }>).detail;
      if (d?.docId === id) go(d.id);
    };
    window.addEventListener(OPEN_SAVE_EVENT, on);
    return () => window.removeEventListener(OPEN_SAVE_EVENT, on);
  }, [flowReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const listenFromSelection = () => {
    const root = flowRef.current;
    if (paged) return toast('Listen works with scrolling, not turning pages');
    const sel = window.getSelection();
    if (!root || !sel?.rangeCount) return;
    wrapSentences(root, readingLang(id, () => root.textContent ?? '').slice(0, 2));
    let node: Node | null = sel.getRangeAt(0).startContainer;
    let s: HTMLElement | null = null;
    while (node && node !== root) {
      if (node instanceof HTMLElement && node.classList.contains('s')) {
        s = node;
        break;
      }
      node = node.parentNode;
    }
    if (!s) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      const all = root.querySelectorAll<HTMLElement>('.s');
      s = Array.from(all).find((x) => x.getBoundingClientRect().bottom >= r.top) ?? null;
    }
    clearSel();
    setListen(true);
    setListenFrom(s ? Number(s.dataset.i) : 0);
  };

  /** Where you are right now, as a bookmark (auto = the single "where you stopped" one). */
  const makeMark = (auto: boolean): Bookmark => {
    const prog = progRef.current;
    let label = '';
    if (isPdf) label = `Page ${page}`;
    if (liquid && scroller && flowRef.current) {
      const top = scroller.getBoundingClientRect().top + 90;
      const el = paged ? firstSeen(flowRef.current, scroller, true) : Array.from(flowRef.current.querySelectorAll<HTMLElement>('p,h2,h3,li')).find((p) => p.getBoundingClientRect().bottom > top);
      const t = (el?.textContent ?? '').trim();
      if (t) label = (isPdf ? `p.${page} · ` : '') + (t.length > 70 ? t.slice(0, 70) + '…' : t);
    }
    const b: Bookmark = { id: auto ? 'auto' : db.uid(), docId: id, progress: isPdf && !liquid ? page / (doc.pages || 1) : prog, label: label || `${Math.round(prog * 100)}%`, at: Date.now() };
    if (isPdf) b.page = page;
    if (isPdf && !liquid && scroller) {
      const el = scroller.querySelector<HTMLElement>(`.pdf-page[data-i="${page - 1}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        b.y = Math.max(0, Math.min(0.94, (scroller.getBoundingClientRect().top + 70 - r.top) / Math.max(1, r.height)));
      }
    }
    if (auto) b.auto = true;
    if (liquid && flowRef.current && scroller && !paged) {
      const top = scroller.getBoundingClientRect().top + 90;
      const k = flowKids(flowRef.current).findIndex((p) => p.matches('p,h1,h2,h3,h4,h5,h6,li,blockquote,ul,ol') && p.getBoundingClientRect().bottom > top);
      if (k >= 0) b.block = k;
    }
    return b;
  };
  const putMark = async (b: Bookmark) => {
    await db.put('marks', `${id}:b:${b.id}`, b);
    setBookmarks((l) => [...l.filter((x) => x.id !== b.id), b].sort((x, y) => x.progress - y.progress));
  };
  // a bookmark you placed within a hair of where you are counts as "this spot"
  const hereMark = bookmarks.find((b) => !b.auto && (isPdf && !liquid ? b.page === page : Math.abs(b.progress - progress) < 0.012));
  const addBookmark = async () => {
    tap('medium');
    if (hereMark) {
      await db.del('marks', `${id}:b:${hereMark.id}`);
      setBookmarks((l) => l.filter((x) => x.id !== hereMark.id));
      toast('Bookmark removed');
      return;
    }
    const b = makeMark(false);
    // one bookmark per book (Settings): the new one takes the old one's place
    const old = settings.oneBookmark ? bookmarks.filter((x) => !x.auto) : [];
    for (const o of old) await db.del('marks', `${id}:b:${o.id}`);
    if (old.length) setBookmarks((l) => l.filter((x) => x.auto));
    await putMark(b);
    toast(old.length ? 'Bookmark moved here' : 'Bookmarked');
  };
  autoMark.current = () => {
    if (flowReady || (isPdf && !liquid)) putMark(makeMark(true)).catch(() => {});
  };

  const goProgress = (p: number, pg?: number) => {
    if (isPdf && pg) {
      if (liquid) showEl(flowRef.current?.querySelector<HTMLElement>(`#page-${pg}`));
      else pdfRef.current?.goTo(pg);
      return;
    }
    if (!scroller) return;
    if (live.current.paged) goPage(scroller, Math.round(p * (pageCount(scroller) - 1)), false);
    else scroller.scrollTop = p * (scroller.scrollHeight - scroller.clientHeight);
  };

  // ---------------------------------------------------------------- find
  const pageTexts = useRef<Map<number, string>>(new Map());
  const runFind = useCallback(
    async (q: string) => {
      if (liquid) {
        const root = flowRef.current;
        if (!root) return;
        const groups = findAll(root, q);
        setFindHits({ n: groups.length, cur: 0 });
        if (groups[0]) {
          groups[0].forEach((m) => m.classList.add('cur'));
          showEl(groups[0][0], 'center', true);
        }
      } else if (pdf) {
        const query = q.trim().toLowerCase();
        if (query.length < 2) return setFindHits({ n: 0, cur: 0 });
        const pages: number[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          let t = pageTexts.current.get(i);
          if (t === undefined) {
            const tc = await (await pdf.getPage(i)).getTextContent();
            t = tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').toLowerCase();
            pageTexts.current.set(i, t);
          }
          if (t.includes(query)) pages.push(i);
        }
        pdfRef.current?.highlight(q);
        setFindHits({ n: pages.length, cur: 0, pages });
        if (pages[0]) pdfRef.current?.goTo(pages[0], true);
      }
    },
    [liquid, pdf],
  );
  const findT = useRef(0);
  const stepFind = (d: number) => {
    const n = findHits.n;
    if (!n) return;
    const cur = (findHits.cur + d + n) % n;
    setFindHits((h) => ({ ...h, cur }));
    if (liquid) {
      const root = flowRef.current!;
      root.querySelectorAll('mark.find.cur').forEach((m) => m.classList.remove('cur'));
      const marks = Array.from(root.querySelectorAll<HTMLElement>('mark.find'));
      // groups are contiguous; rebuild by order
      const groups: HTMLElement[][] = [];
      let lastEnd: HTMLElement | null = null;
      for (const m of marks) {
        if (lastEnd && lastEnd.nextSibling === m) groups[groups.length - 1].push(m);
        else groups.push([m]);
        lastEnd = m;
      }
      const g = groups[cur];
      g?.forEach((m) => m.classList.add('cur'));
      showEl(g?.[0], 'center', true);
    } else if (findHits.pages) pdfRef.current?.goTo(findHits.pages[cur], true);
  };
  useEffect(() => { const go = (event: Event) => setFind(String((event as CustomEvent).detail)); window.addEventListener('frogity:passage', go); return () => window.removeEventListener('frogity:passage', go); }, []);
  useEffect(() => {
    const timer = setTimeout(() => { const text = flowRef.current?.textContent; if (text?.trim()) void db.put('cache', id + ':search', text.slice(0,250000).toLowerCase()).catch(() => {}); }, 2000);
    return () => clearTimeout(timer);
  }, [content, mode, liq.ready, id]);
  const closeFind = () => {
    setFind(null);
    if (flowRef.current) clearMarks(flowRef.current, 'find');
    pdfRef.current?.highlight('');
    setFindHits({ n: 0, cur: 0 });
  };

  // ---------------------------------------------------------------- OCR (images & scanned PDF pages)
  const runOcr = async (silent = false) => {
    const { readImage } = await import('../lib/ocr');
    if (!silent) {
      setSheet('ocr');
      setOcrText({ text: '', busy: true, p: 0 });
    }
    try {
      if (content?.type === 'image') {
        const cached = await db.get<{ words: { t: string; x0: number; y0: number; x1: number; y1: number }[]; w: number; h: number; text: string }>('cache', `${id}:imgocr`);
        if (cached) {
          setImgLayer({ words: cached.words, w: cached.w, h: cached.h });
          return setOcrText({ text: cached.text, busy: false, p: 1 });
        }
        const r = await readImage(content.blob, (p) => setOcrText((o) => (o ? { ...o, p } : o)));
        await db.put('cache', `${id}:imgocr`, { words: r.words, w: r.w, h: r.h, text: r.text });
        setImgLayer({ words: r.words, w: r.w, h: r.h });
        setOcrText({ text: r.text, busy: false, p: 1 });
      }
    } catch (e) {
      if (!silent) setOcrText({ text: `OCR failed: ${(e as Error).message}`, busy: false, p: 1 });
    }
  };

  // ---------------------------------------------------------------- ask (free AI) helpers
  const docText = useRef<string | null>(null);
  const getDocText = async (): Promise<string> => {
    if (docText.current) return docText.current;
    let text = '';
    const root = flowRef.current;
    // the blocks' text, a few hundred at a time with a breath in between: a whole novel read in one go stalls the page (and
    // the selection handles) for a moment
    const blocksText = async (scope: ParentNode) => {
      const els = Array.from(scope.querySelectorAll('h1,h2,h3,h4,p,li,td,figcaption,blockquote'));
      const out: string[] = [];
      for (let i = 0; i < els.length; i += 300) {
        for (const el of els.slice(i, i + 300)) {
          if (el.querySelector('p,li,td,blockquote')) continue;
          const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (t) out.push(t);
        }
        if (i + 300 < els.length) await new Promise((r) => setTimeout(r, 0));
      }
      return out.join('\n\n');
    };
    const fromHtml = (html: string) => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      d.querySelectorAll('script,style,.lq-sources,sup').forEach((x) => x.remove());
      return blocksText(d);
    };
    if (liquid && root && root.querySelector('p')) {
      text = await blocksText(root);
    } else if (content?.type === 'flow') {
      // books and Word files read in pages: their text is in the file, not on the screen
      text = await fromHtml(content.liquid.html);
    } else if (pdf) {
      // pages are read in groups, so a big book is not one long wait; headers, footers and page numbers are left out
      const parts: string[] = new Array(Math.min(pdf.numPages, 400)).fill('');
      for (let from = 1; from <= parts.length; from += 8) {
        await Promise.all(
          Array.from({ length: Math.min(8, parts.length - from + 1) }, async (_, k) => {
            const i = from + k;
            const tc = await (await pdf.getPage(i)).getTextContent();
            parts[i - 1] = tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('').replace(/-\n(?=\p{Ll})/gu, '').replace(/[ \t]+/g, ' ').replace(/^\s*\d{1,4}\s*$/gm, '');
          }),
        );
      }
      text = parts.join('\n\n');
    } else if (content?.type === 'code') text = content.text;
    else if (content?.type === 'sheet') text = content.sheets.map((s) => s.name + '\n' + s.rows.slice(0, 400).map((r) => r.join(' | ')).join('\n')).join('\n\n');
    else if (ocrText?.text) text = ocrText.text;
    text = text.slice(0, 600_000);
    if (text.trim().length < 40) throw new Error('There is no readable text to ask about yet. For photos, run OCR first.');
    // a view that is still being made is not remembered (it would answer from half a book); a finished one is
    if (!growing) docText.current = text;
    return text;
  };

  // (one gathering at a time: a lookup asked for while it is under way waits for the same one)
  const textJob = useRef<Promise<string> | null>(null);
  getDocTextRef.current = () => (textJob.current ??= getDocText().finally(() => (textJob.current = null)));
  // the book's text is gathered as soon as words start being selected (before Define is pressed), so a name is looked up
  // at once; nothing is done for readers who never select anything
  useEffect(() => {
    if ((!flowReady && !pdf) || growing) return;
    let t = 0;
    const warm = () => {
      if (docText.current || !document.getSelection()?.toString().trim()) return;
      document.removeEventListener('selectionchange', warm);
      // not while the words are being chosen (reading the whole book stalls the handles): once the menu is up and the
      // phone has a free moment
      t = window.setTimeout(() => {
        const go = () => void getDocTextRef.current().catch(() => {});
        if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 2500 });
        else go();
      }, 900);
    };
    document.addEventListener('selectionchange', warm);
    return () => {
      clearTimeout(t);
      document.removeEventListener('selectionchange', warm);
    };
  }, [flowReady, pdf, growing]);
  usePager(scroller, paged);

  // ---- switching between scrolling and turning pages keeps the reader on the same words, and fades instead of jumping
  const wasPaged = useRef(paged);
  const swapAnchor = useRef<HTMLElement | null>(null);
  if (wasPaged.current !== paged) {
    // (the page is still drawn the old way while this renders: remember what the eye is on)
    swapAnchor.current = firstSeen(flowRef.current, scroller, wasPaged.current);
    wasPaged.current = paged;
  }
  useLayoutEffect(() => {
    const el = swapAnchor.current;
    swapAnchor.current = null;
    if (!el || !scroller || !el.isConnected) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      if (paged) goPage(scroller, Math.max(0, Math.floor((r.left - sr.left + scroller.scrollLeft + 6) / Math.max(1, scroller.clientWidth))), false);
      else scroller.scrollTop += r.top - sr.top - 80;
    };
    place();
    requestAnimationFrame(place);
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) scroller.animate([{ opacity: 0, transform: 'scale(0.985)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }, [paged]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleLayout = () => {
    tap('select');
    const next = !settings.pageFlip;
    if (next && listen) setListen(false); // turning pages and listening do not go together
    updateSettings({ pageFlip: next });
    toast(next ? 'Turning pages' : 'Scrolling');
  };
  useLayoutEffect(() => {
    barRef.current?.parentElement?.style.setProperty('--p', String(doc.progress));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // a Frogity note: written here (and on the computer)
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (doc.kind === 'fr' && sessionStorage.getItem('fr:edit') === id) {
      sessionStorage.removeItem('fr:edit');
      setWriting(true);
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Makes an editable Frogity note from this document's text (Word, web pages, Markdown, text…). */
  const makeNote = async () => {
    const root = flowRef.current;
    if (!root) return;
    toast('Making a note…');
    const copy = root.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.pg, .lq-wait, .lq-status-wrap, script, style').forEach((n) => n.remove());
    copy.querySelectorAll('.s').forEach((sp) => sp.replaceWith(...Array.from(sp.childNodes)));
    // pictures inside the document come along (small ones), as data
    for (const img of Array.from(copy.querySelectorAll('img'))) {
      try {
        const b = await (await fetch(img.src)).blob();
        if (b.size > 400_000) throw new Error('large');
        const url = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.readAsDataURL(b);
        });
        img.src = url;
      } catch {
        img.remove();
      }
    }
    copy.querySelectorAll('[class], [id], [data-i], [data-page], [style]').forEach((n) => ['class', 'id', 'data-i', 'data-page', 'style', 'data-wrapped'].forEach((a) => n.removeAttribute(a)));
    const { makeFr } = await import('../lib/fr');
    const m = await importFile(makeFr(doc.name, copy.innerHTML), `${doc.name}.fr`, { title: doc.name });
    toast('Made an editable note');
    sessionStorage.setItem('fr:edit', m.id);
    onOpenDoc?.(m.id);
  };
  // while the position bar is held, the controls step aside (see reader.css)
  useEffect(() => {
    const on = (e: Event) => {
      scrubbingRef.current = !!(e as CustomEvent<boolean>).detail;
      document.querySelector('.reader')?.classList.toggle('scrubbing', scrubbingRef.current);
    };
    window.addEventListener('frogity:scrub', on);
    return () => {
      window.removeEventListener('frogity:scrub', on);
      document.querySelector('.reader')?.classList.remove('scrubbing');
    };
  }, []);

  // ---------------------------------------------------------------- the position bar (in the dock, and on the edge when the dock is tucked away)
  const barValue = isPdf && !liquid ? (page - 1) / Math.max(1, (doc.pages ?? 1) - 1) : progress;
  const barLabel = (v: number) => {
    if (isPdf && !liquid) return `Page ${Math.round(v * Math.max(1, (doc.pages ?? 1) - 1)) + 1} of ${doc.pages ?? '?'}`;
    const left = Math.max(1, Math.round((words * (1 - v)) / settings.wpm));
    // a Liquid view of a PDF: which page that spot belongs to
    const pg = (() => {
      if (!scroller || !isPdf) return '';
      let n = '';
      if (paged) {
        const target = Math.round(v * (pageCount(scroller) - 1)) * scroller.clientWidth;
        for (const el of Array.from(flowRef.current?.querySelectorAll<HTMLElement>('.pg[data-page]') ?? [])) {
          if (el.offsetLeft - scroller.clientWidth * 0.2 > target + scroller.clientWidth) break;
          n = el.dataset.page ?? n;
        }
      } else {
        const y = v * (scroller.scrollHeight - scroller.clientHeight);
        for (const el of Array.from(flowRef.current?.querySelectorAll<HTMLElement>('.pg[data-page]') ?? [])) {
          if (topInScroller(scroller, el) > y + 40) break;
          n = el.dataset.page ?? n;
        }
      }
      return n ? `page ${n} · ` : '';
    })();
    const here = paged && scroller ? ` · ${Math.round(v * (pageCount(scroller) - 1)) + 1}/${pageCount(scroller)}` : '';
    return `${pg}${Math.round(v * 100)}% · ${left} min left${here}`;
  };
  const barChange = (v: number, final: boolean) => {
    if (isPdf && !liquid) {
      const n = Math.round(v * Math.max(1, (doc.pages ?? 1) - 1)) + 1;
      if (final || n !== page) pdfRef.current?.goTo(n);
    } else if (scroller && paged) {
      goPage(scroller, Math.round(v * (pageCount(scroller) - 1)), false);
      if (final) setProgress(v);
    } else if (scroller) {
      scroller.scrollTop = v * (scroller.scrollHeight - scroller.clientHeight);
      if (final) {
        setProgress(v);
        // far parts of a long book are only estimated until they are drawn: land again on the same fraction as the sizes come true
        let n = 6;
        const again = () => {
          if (!scroller || n-- <= 0 || scrubbingRef.current) return;
          scroller.scrollTop = v * (scroller.scrollHeight - scroller.clientHeight);
          requestAnimationFrame(again);
        };
        requestAnimationFrame(again);
      }
    }
  };
  /** something with running text in it (what Listen, the position bar and page turning are for) */
  const textual = !error && (content?.type === 'flow' || content?.type === 'pdf');
  /** where each of the book's sections starts along the position bar */
  const secMemo = useRef<{ toc: unknown; key: string; list: ReturnType<typeof sectionsNow> }>({ toc: null, key: '', list: [] });
  const sectionsOnBar = () => {
    // worked out again only when the book's layout has changed (it reads the place of every chapter, which is not free)
    const key = [flowReady, liquid, paged, scroller?.scrollHeight, scroller?.clientWidth, doc.pages].join('|');
    if (secMemo.current.toc === toc && secMemo.current.key === key) return secMemo.current.list;
    const list = sectionsNow();
    secMemo.current = { toc, key, list };
    return list;
  };
  /** where an element starts down the book; inside a part of a long book that is switched off, from that part's own place (asking
   * for the element's place would make the phone lay the whole part out) */
  const placeOf = (el: HTMLElement) => {
    const off = scroller && (el.closest('.chunk[data-off]') as HTMLElement | null);
    if (!scroller || !off) return scroller ? topInScroller(scroller, el) : 0;
    const kids = Array.from(off.children);
    const k = kids.findIndex((c) => c === el || c.contains(el));
    return topInScroller(scroller, off) + (Math.max(0, k) / Math.max(1, kids.length)) * off.offsetHeight;
  };
  const sectionsNow = () =>
    toc.map((t, i) => {
      let at = -1;
      const pages = Math.max(1, (doc.pages ?? 1) - 1);
      if (isPdf && !liquid && t.page) at = (t.page - 1) / pages;
      else if (scroller) {
        const el = (t.anchor && flowRef.current?.querySelector<HTMLElement>(`#${CSS.escape(t.anchor)}`)) || (t.page ? flowRef.current?.querySelector<HTMLElement>(`.pg[data-page="${t.page}"]`) : null);
        if (el && paged) at = Math.round(el.offsetLeft / Math.max(1, scroller.clientWidth)) / Math.max(1, pageCount(scroller) - 1);
        else if (el) at = placeOf(el) / Math.max(1, scroller.scrollHeight - scroller.clientHeight);
        else if (t.page && doc.pages) at = (t.page - 1) / pages;
      }
      // (a part not drawn yet, with no page to go by: its place in the list stands in for its place in the book)
      return { title: t.title, level: t.level, at: at >= 0 ? Math.max(0, Math.min(1, at)) : i / toc.length };
    });
  // the slim bar shown while the controls are tucked away names the section under the finger too
  const secCache = useRef<{ at: number; list: { title: string; at: number }[] }>({ at: 0, list: [] });
  const edgeLabel = (v: number) => {
    if (toc.length < 2) return barLabel(v);
    if (performance.now() - secCache.current.at > 2000) secCache.current = { at: performance.now(), list: sectionsOnBar() };
    let name = '';
    for (const sct of secCache.current.list) if (sct.at <= v + 0.0005) name = sct.title;
    return name ? `${name.length > 34 ? name.slice(0, 33) + '…' : name} · ${barLabel(v)}` : barLabel(v);
  };
  // the chapters' places along the bar (worked out again when the book's parts or its layout change), and the bookmarks'
  const [secTicks, setSecTicks] = useState<number[]>([]);
  useEffect(() => {
    if (toc.length < 2) return setSecTicks([]);
    const t = window.setTimeout(() => setSecTicks(sectionsOnBar().map((x) => x.at)), 900);
    return () => clearTimeout(t);
  }, [toc, flowReady, liquid, paged, chrome]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownMarks = useMemo(() => bookmarks.filter((b) => !b.auto), [bookmarks]);
  const pageMarks = useMemo(() => {
    const newest = ownMarks.reduce<Bookmark | null>((a, b) => (!a || (b.at ?? 0) > (a.at ?? 0) ? b : a), null);
    return ownMarks.filter((b) => b.page).map((b) => ({ page: b.page!, y: b.y ?? 0, last: b === newest }));
  }, [ownMarks]);
  // the part of the book you are in (the title can show it instead of the book's name: tap the title to switch)
  const [titleSec, setTitleSec] = useState(() => {
    try {
      return localStorage.getItem('reader:title') === 'section';
    } catch {
      return false;
    }
  });
  const curSec = useMemo(() => {
    if (toc.length < 2 || secTicks.length !== toc.length) return -1;
    let k = -1;
    secTicks.forEach((t, i) => {
      if (t <= barValue + 0.002 && (k < 0 || t >= secTicks[k])) k = i;
    });
    return k;
  }, [secTicks, toc, barValue]);
  const showSec = titleSec && curSec >= 0;
  /**
   * Goes to a bookmark exactly: in a flowing view to the very paragraph it was placed on (found by its number, checked against its
   * words, or found by its words if the book was laid out again), in the original pages to its page.
   */
  const flowing = liquid || (!isPdf && content?.type === 'flow');
  /** the paragraph a bookmark was placed on (by its number, checked against its words; or by its words) */
  const markEl = (b: Bookmark, kids?: HTMLElement[]) => {
    const root = flowRef.current;
    if (!root || !flowing || !flowReady) return undefined;
    kids ??= flowKids(root);
    const words = b.label.replace(/^p\.\d+ · /, '').replace(/…$/, '').trim();
    const same = (el?: HTMLElement) => !!el && !!words && (el.textContent ?? '').trim().startsWith(words.slice(0, 40));
    let el: HTMLElement | undefined = b.block !== undefined ? kids[b.block] : undefined;
    if (!same(el) && words.length > 8) el = kids.find((k) => same(k)) ?? (b.block !== undefined ? kids[b.block] : undefined);
    return el;
  };
  const goMark = (b: Bookmark) => {
    const el = markEl(b);
    if (el && jumpTo(el)) return;
    if (isPdf && !liquid && b.page) {
      pdfRef.current?.goTo(b.page);
      // and down the page to where the reader was
      if (b.y && scroller)
        requestAnimationFrame(() => {
          const pg = scroller.querySelector<HTMLElement>(`.pdf-page[data-i="${b.page! - 1}"]`);
          if (pg) scroller.scrollTop += pg.getBoundingClientRect().top - scroller.getBoundingClientRect().top + b.y! * pg.getBoundingClientRect().height - 70;
        });
      return;
    }
    goProgress(b.progress, b.page);
  };
  // the bookmarks along the bar and among the chapters: where their paragraphs are now (measured like the chapters, so the two
  // always agree), or where they were placed when a paragraph cannot be measured
  const barMarks = useMemo(() => {
    const newest = ownMarks.reduce<Bookmark | null>((a, b) => (!a || (b.at ?? 0) > (a.at ?? 0) ? b : a), null);
    const pages = Math.max(1, (doc.pages ?? 1) - 1);
    const kids = flowing && flowReady && flowRef.current ? flowKids(flowRef.current) : undefined;
    return ownMarks.map((b) => {
      let at = isPdf && !liquid && b.page ? (b.page - 1) / pages : b.progress;
      const el = kids && scroller && !paged ? markEl(b, kids) : undefined;
      if (el && el.getClientRects().length) at = topInScroller(scroller!, el) / Math.max(1, scroller!.scrollHeight - scroller!.clientHeight);
      return { at: Math.max(0, Math.min(1, at)), last: b === newest, label: b.label.replace(/^p\.\d+ · /, '') };
    });
  }, [ownMarks, isPdf, liquid, doc.pages, flowReady, secTicks, paged]); // eslint-disable-line react-hooks/exhaustive-deps
  // the bookmarks are marked in the text itself: a thin ribbon in the margin beside the paragraph (the newest a little stronger)
  useEffect(() => {
    const root = flowRef.current;
    if (!root || !flowing || !flowReady) return;
    root.querySelectorAll('.bm-at').forEach((e) => e.classList.remove('bm-at', 'bm-last'));
    const kids = flowKids(root);
    const newest = ownMarks.reduce<Bookmark | null>((a, b) => (!a || (b.at ?? 0) > (a.at ?? 0) ? b : a), null);
    for (const b of ownMarks) {
      const el = markEl(b, kids);
      if (!el) continue;
      el.classList.add('bm-at');
      if (b === newest) el.classList.add('bm-last');
    }
  }, [ownMarks, flowReady, flowing, content]); // eslint-disable-line react-hooks/exhaustive-deps
  const goSection = (t: TocEntry | undefined) => {
    if (!t) return;
    if (t.page && isPdf && !liquid) return goProgress(0, t.page);
    const root = flowRef.current;
    const el = (t.anchor && root?.querySelector(`#${CSS.escape(t.anchor)}`)) || (t.page ? root?.querySelector(`.pg[data-page="${t.page}"]`) : null);
    if (el && jumpTo(el)) return;
    // not in the Liquid view yet: it is still being made
    if (growing) toast(`That part is still being prepared · ${Math.round(liq.progress * 100)}% done`);
    else if (t.page) goProgress(0, t.page);
  };
  const barOk = !error && !!content && (liquid || isPdf) && !['sheet', 'image', 'media', 'binary'].includes(content.type);

  // ---------------------------------------------------------------- derived
  const words = useMemo(() => {
    if (!flowReady || !flowRef.current) return 0;
    return (flowRef.current.textContent ?? '').split(/\s+/).length;
  }, [flowReady]);
  wordsRef.current = words;
  const minutesLeft = liquid || !isPdf ? Math.max(1, Math.round((words * (1 - progress)) / settings.wpm)) : Math.max(1, Math.round((((doc.pages ?? 1) - page + 1) * settings.secPerPage) / 60));

  /** the page you are on, out of all of them, whatever the view: the PDF's own pages; the screens of a book read by turning
   *  pages; otherwise book-sized pages (about 275 words each) */
  const pageFigure = () => {
    if (isPdf && doc.pages) return `${page}/${doc.pages}`;
    if (paged && scroller) return `${pageIndex(scroller) + 1}/${pageCount(scroller)}`;
    if (words > 50) {
      const all = Math.max(1, Math.ceil(words / 275));
      return `${Math.min(all, Math.floor(progress * all) + 1)}/${all}`;
    }
    return `${Math.round(progress * 100)}%`;
  };

  const moreActions: MoreAction[] = [
    { id: 'find', label: 'Search', icon: 'search', quick: true },
    { id: 'contents', label: 'Contents', icon: 'list', quick: true },
    { id: 'share', label: 'Share', icon: 'share', quick: true },
    { id: 'convert', label: 'Convert', pixel: 'convert', quick: true },
    { id: 'edit', label: 'Edit this note', icon: 'pen', hidden: doc.kind !== 'fr' },
    { id: 'tonote', label: 'Make an editable note (Frogity)', icon: 'edit', right: 'edit anywhere', hidden: !['docx', 'odt', 'rtf', 'html', 'markdown', 'text', 'epub'].includes(doc.kind) },
    { id: 'form', label: 'Fill this form', icon: 'edit', right: form ? `${form.fields.length} fields` : undefined, hidden: !form },
    { id: 'ask', label: 'Ask Froggy', icon: 'frog', right: 'offline' },
    { id: 'chars', label: 'Characters', icon: 'people', right: chars?.list.length ? String(chars.list.length) : undefined, hidden: !liquid && !isPdf },
    { id: 'bookpage', label: 'Saved & characters', icon: 'bookmark', right: 'this book' },
    { id: 'bookmark', label: hereMark ? 'Remove bookmark here' : 'Bookmark this spot', icon: 'bookmark' },
    { id: 'mode', label: liquid ? 'Original pages' : 'Liquid view', icon: liquid ? 'page' : 'liquid', right: !liquid && liq.busy && !liq.ready ? `${Math.round(liq.progress * 100)}%` : undefined, hidden: !(isPdf || isDocx) || (isDocx && docxFail) },
    { id: 'thumbs', label: thumbs ? 'Hide page thumbnails' : 'Page thumbnails', icon: 'sidebar', hidden: !isPdf || liquid },
    { id: 'ocr', label: 'Recognise text (OCR)', pixel: 'scan', hidden: content?.type !== 'image' },
    { id: 'card', label: 'Share as a book card', icon: 'share' },
    { id: 'info', label: 'About this file', icon: 'info' },
    { id: 'remove', label: doc.uri ? 'Remove from shelf' : 'Delete from Frogity', icon: 'trash' },
  ];

  const onMore = async (a: string) => {
    if (a === 'ask') {
      setAskSel(undefined);
      setSheet('ask');
    } else if (a === 'find') setFind('');
    else if (a === 'contents') setSheet('contents');
    else if (a === 'bookmark') addBookmark();
    else if (a === 'mode') switchMode(liquid ? 'page' : 'liquid');
    else if (a === 'thumbs') setThumbs((t) => !t);
    else if (a === 'convert') onConvert(doc, liquid ? flowRef.current : null);
    else if (a === 'ocr') runOcr();
    else if (a === 'info') setSheet('info');
    else if (a === 'chars') setSheet('chars');
    else if (a === 'bookpage') {
      // its characters as far as the reader has got, gathered now if they were not yet (the page shows them when they are ready)
      void refreshChars();
      window.dispatchEvent(new CustomEvent('frogity:show-saves', { detail: { docId: id } }));
    }
    else if (a === 'edit') setWriting(true);
    else if (a === 'tonote') void makeNote();
    else if (a === 'remove') setSheet('remove');
    else if (a === 'card') (await import('../lib/shareCard')).shareBookCard(doc).catch(() => toast('Couldn’t make the card'));
    else if (a === 'share') {
      const f = await getFile(id);
      if (f) shareFile(f, doc.fileName).catch(() => {});
    }
  };

  const style = {
    '--r-font': fontById(settings.font).family,
    '--r-fscale': fontById(settings.font).scale,
    '--r-size': `${settings.fontSize}px`,
    '--r-lh': settings.lineHeight,
    '--r-margin': `${settings.margin}px`,
    '--r-align': settings.justify ? 'justify' : 'left',
  } as React.CSSProperties;

  const showPdfPages = isPdf && !liquid && pdf;

  return (
    <div className="reader" data-theme={settings.readerTheme} data-dark={dark ? '1' : undefined} style={style}>
      <div className="r-progress" ref={barRef} style={{ width: `${Math.round(progress * 100)}%` }} />
      <div className={`reader-scroll${paged ? ' paged' : ''}`} ref={setScroller} style={{ paddingLeft: showPdfPages && thumbs ? 84 : 0 }}>
        {error ? (
          <div className="empty" style={{ paddingTop: 140 }}>
            <h2>{tr("Couldn’t open this file")}</h2>
            <p>{friendlyError(error, doc.kind)}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="pill" onClick={close}>{tr("Back to library")}</button>
              <button className="pill ghost" onClick={() => setSheet('remove')}>
                {doc.uri ? 'Remove from shelf' : 'Delete it'}
              </button>
            </div>
          </div>
        ) : !content ? (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
            <PixelLoader grid={4} size={7} label="opening" />
          </div>
        ) : showPdfPages ? (
          <PdfView ref={pdfRef} pdf={pdf} scroller={scroller} initialPage={page} thumbs={thumbs} onPage={onPdfPage} onProgress={setProg} onTap={onPageTap} marks={pageMarks} />
        ) : isDocx && !liquid ? (
          docxBlob ? (
            <DocxView blob={docxBlob} scroller={scroller} initial={doc.position?.mode === 'page' ? doc.position.value : 0} onProgress={setProg} onTap={onContentTap as unknown as () => void} onFail={() => setDocxFail(true)} marks={barMarks} />
          ) : (
            <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
              <PixelLoader grid={4} size={7} label="opening" />
            </div>
          )
        ) : isPdf && !liquid ? (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
            <PixelLoader grid={4} size={7} label="opening" />
          </div>
        ) : content.type === 'sheet' ? (
          <div onClick={onContentTap}>
            <SheetView sheets={content.sheets} />
          </div>
        ) : content.type === 'image' ? (
          <ImageView url={content.url} onTap={() => setChrome((c) => !c)} layer={imgLayer} />
        ) : content.type === 'media' ? (
          <MediaView url={content.url} kind={content.kind} name={doc.name} />
        ) : content.type === 'code' ? (
          <CodeView text={content.text} onTap={() => setChrome((c) => !c)} />
        ) : content.type === 'binary' ? (
          <BinaryView
            hex={content.hex}
            size={content.size}
            onAsText={async () => {
              const f = await getFile(id);
              if (!f) return;
              await patchDoc(id, { kind: 'text' });
              const { textToLiquid } = await import('../lib/formats/flow');
              setContent({ type: 'flow', liquid: textToLiquid(await f.arrayBuffer()) });
            }}
          />
        ) : (
          <>
            <div className={`flow${showGrowth ? ' growing' : ''}${paged ? ' paged' : ''}`} data-font={settings.font} ref={flowRef} onClick={onContentTap} lang={settings.lang && settings.lang !== 'other' ? settings.lang : 'en'} />
            {showGrowth && (
              <div className="lq-status-wrap">
                <LiquidStatus prep={liq} pages={doc.pages} onRetry={() => prepareNow(doc)} onPages={() => switchMode('page')} />
              </div>
            )}
          </>
        )}
      </div>

      {find !== null ? (
        <div className="findbar">
          <Icon name="search" size={18} />
          <input
            autoFocus
            placeholder={liquid ? 'find in text' : 'find in pages'}
            value={find}
            onChange={(e) => {
              const v = e.target.value;
              setFind(v);
              clearTimeout(findT.current);
              findT.current = window.setTimeout(() => runFind(v), 280);
            }}
            onKeyDown={(e) => e.key === 'Enter' && stepFind(e.shiftKey ? -1 : 1)}
          />
          <span className="count">{findHits.n ? `${findHits.cur + 1}/${findHits.n}${findHits.pages ? 'p' : ''}` : find.length > 1 ? '0' : ''}</span>
          <button className="r-ibtn" onClick={() => stepFind(-1)} aria-label={tr("Previous match")}>
            <Icon name="up" />
          </button>
          <button className="r-ibtn" onClick={() => stepFind(1)} aria-label={tr("Next match")}>
            <Icon name="down" />
          </button>
          <button className="r-ibtn" onClick={closeFind} aria-label={tr("Close search")}>
            <Icon name="close" />
          </button>
        </div>
      ) : (
        <div className={`r-top${chrome ? '' : ' hide'}`} style={{ ['--n' as string]: 3 + (isPdf || (isDocx && !docxFail) ? 1 : 0) }}>
          <button className="r-ibtn" onClick={close} aria-label={tr("Back to library")}>
            <Icon name="back" size={24} />
          </button>
          <button
            className={`title${showSec ? ' sec' : ''}`}
            onClick={() => {
              if (toc.length > 1) {
                tap('select');
                setTitleSec((x) => {
                  try {
                    localStorage.setItem('reader:title', x ? 'book' : 'section');
                  } catch {
                    /* private mode */
                  }
                  return !x;
                });
              } else if (isPdf) setSheet('type');
            }}
            tabIndex={toc.length > 1 || isPdf ? 0 : -1}
            aria-label={toc.length > 1 ? (showSec ? `In ${toc[curSec].title}. Tap to show the book's name` : `${doc.name}. Tap to show the part you are in`) : isPdf ? `${doc.name}, view and reading settings` : doc.name}
          >
            <span className="t1" key={showSec ? 's' + curSec : 'name'}>
              {showSec ? toc[curSec].title : doc.name}
              {isPdf && !showSec ? ` · ${page}/${doc.pages ?? '?'}` : ''}
            </span>
            {isPdf && <span className="t2">{prepLine(liq)}</span>}
          </button>
          <button
            className="r-ibtn"
            onClick={() => {
              setAskSel(undefined);
              setSheet('ask');
            }}
            aria-label={tr("Ask Froggy")}
          >
            <Icon name="frog" />
          </button>
          {isPdf && <ViewButton active={liquid} prep={liq} onClick={() => switchMode(liquid ? 'page' : 'liquid')} />}
          {isDocx && !docxFail && <ViewButton active={liquid} prep={READY_PREP} onClick={() => switchMode(liquid ? 'page' : 'liquid')} />}
          <button className={`r-ibtn${hereMark ? ' on' : ''}`} onClick={addBookmark} aria-label={hereMark ? 'Remove bookmark' : 'Bookmark this spot'}>
            <Icon name="bookmark" />
          </button>
          <button className="r-ibtn" onClick={() => setSheet('more')} aria-label={tr("More")}>
            <Icon name="more" size={22} stroke={2.6} />
          </button>
        </div>
      )}

      <EndNote uri={!!doc.uri} />
      {finale && <Finale title={doc.name} onDone={() => void finishNow()} />}

      {flowing && <div className="r-fade" style={{ opacity: chrome || listen ? 1 : 0.55 }} />}

      {!listen && !chrome && barOk && find === null && <EdgeScrub vertical={!paged} ariaLabel="Position in the book" label={edgeLabel} onChange={barChange} />}

      <div className={`r-dock${chrome || listen ? '' : ' hide'}`}>
        {form && !offerGone && !formOpen && (
          <div className="form-offer" role="status">
            <div className="t">
              <b>{tr("This looks like a form")}</b>
              <small>{form.fields.length}{tr(" fields found · fill, sign and export")}</small>
            </div>
            <button className="pill sm" onClick={() => (setFormOpen(true), setOfferGone(true))}>{tr("Fill it in")}</button>
            <button
              className="pill sm round ghost offer-x"
              aria-label={tr("Not now (this also closes by itself)")}
              onClick={() => {
                setOfferGone(true);
                db.put('kv', `formoffer:${id}`, true);
              }}
            >
              {/* the ring runs down while the offer waits; it closes by itself when the ring is empty */}
              <svg className="offer-ring" viewBox="0 0 40 40" aria-hidden>
                <circle className="track" cx="20" cy="20" r="18" />
                <circle
                  className="run"
                  cx="20"
                  cy="20"
                  r="18"
                  pathLength={100}
                  onAnimationEnd={() => {
                    setOfferGone(true);
                    db.put('kv', `formoffer:${id}`, true);
                  }}
                />
              </svg>
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {listen && (
          <div ref={listenBox} style={{ width: '100%', display: 'flex', justifyContent: 'center', marginBottom: 10, pointerEvents: listenFolding ? 'none' : undefined }}>
            <ListenBar root={flowRef.current} scroller={scroller} startAt={listenFrom} onPlaying={setListening} docId={id} title={doc.name} coverId={doc.coverId} barSlot={barSlot} key={flowReady} />
          </div>
        )}
        <div className="bar-slot" ref={setBarSlot}>
          {!listen && barOk && <Scrub ariaLabel="Position in the book" value={barValue} label={barLabel} onChange={barChange} sections={toc.length > 1 ? sectionsOnBar : undefined} onSection={(i) => goSection(toc[i])} ticks={secTicks} marks={barMarks} onMark={(i) => ownMarks[i] && goMark(ownMarks[i])} />}
        </div>
        <div className="r-dock-row compact">
          <button className="timechip" onClick={() => (tap('select'), setChipMode((m) => (m === 'left' ? 'page' : 'left')))} aria-label={chipMode === 'left' ? `${tr('About')} ${minutesLeft} ${tr('minutes left')} · ${tr('tap for the page')}` : `${tr('Page')} ${pageFigure()} · ${tr('tap for the time left')}`}>
            <span key={chipMode} className="timechip-v">{chipMode === 'left' ? `${minutesLeft}m` : pageFigure()}</span>
          </button>
          {textual ? (
            <Segmented
              className="compact"
              value={listen && !listenFolding ? 'listen' : 'read'}
              onChange={toggleListen}
              options={[
                { value: 'read', label: 'Read' },
                { value: 'listen', label: 'Listen' },
              ]}
            />
          ) : null}
          {(liquid || !isPdf) && barOk && textual && (
            <button className="pill round sm" onClick={toggleLayout} aria-label={paged ? 'Turning pages: switch to scrolling' : 'Scrolling: switch to turning pages'}>
              <Icon name={paged ? 'book' : 'scrollv'} size={20} />
            </button>
          )}
          <button className="pill round sm" onClick={() => setSheet('type')} aria-label={tr("Reading settings: theme, type and layout")}>
            <TypeGlyph size={20} />
          </button>
        </div>
        <button className="r-chev" onClick={() => setChrome(false)} aria-label={tr("Hide controls")}>
          <Icon name="down" size={20} />
        </button>
      </div>

      <HighlightMenu
        rect={hlMenu?.rect ?? null}
        onClose={() => setHlMenu(null)}
        onDefine={() => {
          const w = (hlMenu?.text ?? '').trim().split(/\s+/).slice(0, 5).join(' ');
          lookupLang.current = null;
          lookupAnchor.current = null;
          setHlMenu(null);
          if (w) setLookup(w);
        }}
        onCopy={() => {
          navigator.clipboard?.writeText(hlMenu?.text ?? '').then(() => toast(tr('Copied')), () => {});
          setHlMenu(null);
        }}
        onRemove={() => {
          const hid = hlMenu?.id;
          setHlMenu(null);
          if (hid) void removeHighlight(hid);
        }}
      />
      <SelectionMenu
        rect={selRect}
        words={selWords}
        onGrow={
          liquid && flowRef.current
            ? () => {
                tap('select');
                growSelection(flowRef.current!, 'step', (flowRef.current!.dataset.lang ?? 'en').slice(0, 2));
              }
            : undefined
        }
        onDefine={() => {
          const w = selectionText().split(/\s+/).slice(0, 5).join(' ');
          const sel = window.getSelection();
          lookupAnchor.current = liquid && flowRef.current && sel ? anchorFromSelection(flowRef.current, sel) : null;
          noteLang(sel?.anchorNode);
          clearSel();
          setLookup(w);
        }}
        onHighlight={liquid ? () => (selHl ? (clearSel(), void removeHighlight(selHl)) : void addHighlight()) : undefined}
        highlighted={!!selHl}
        onListen={liquid && (!isPdf || liq.ready) ? listenFromSelection : undefined}
        onAsk={() => {
          setAskSel(selectionText().slice(0, 1500));
          clearSel();
          setSheet('ask');
        }}
        onCopy={() => {
          navigator.clipboard?.writeText(selectionText());
          clearSel();
          toast('Copied');
        }}
      />
      <LookupCard word={lookup} lang={lookup ? lookupLang.current ?? wordLang() : 'en'} onClose={() => setLookup(null)} onHighlight={liquid && lookupAnchor.current ? () => void addHighlight(lookupAnchor.current) : undefined} character={lookupChar} />
      <ZoomViewer src={zoom?.src ?? null} mask={zoom?.mask} ratio={zoom?.ratio} onClose={() => setZoom(null)} />

      <TypeSheet open={sheet === 'type'} onClose={() => setSheet(null)} isPdf={isPdf} mode={mode} onMode={switchMode} prep={liq} pages={doc.pages} onRetry={() => prepareNow(doc)} />
      <ContentsSheet
        open={sheet === 'contents'}
        onClose={() => setSheet(null)}
        toc={toc}
        marks={bookmarks}
        highlights={highlights}
        onAddMark={() => {
          setSheet(null);
          addBookmark();
        }}
        onGo={(t) => {
          setSheet(null);
          // (in Liquid, to the chapter's own title — a chapter often starts part-way down its page)
          goSection(t);
        }}
        onGoMark={(b) => {
          setSheet(null);
          goMark(b);
        }}
        onGoHighlight={(h) => {
          setSheet(null);
          if (!liquid) switchMode('liquid');
          setTimeout(() => showEl(flowRef.current?.querySelector(`mark.hl[data-id="${h.id}"]`), 'center', true), 200);
        }}
        onDeleteMark={async (b) => {
          await db.del('marks', `${id}:b:${b.id}`);
          setBookmarks((l) => l.filter((x) => x.id !== b.id));
        }}
        onDeleteHighlight={async (h) => {
          await db.del('marks', `${id}:h:${h.id}`);
          setHighlights((l) => l.filter((x) => x.id !== h.id));
          savesChanged();
        }}
      />
      <SavesIntro open={savesIntro} onClose={() => setSavesIntro(false)} onShow={() => (setSavesIntro(false), window.dispatchEvent(new Event('frogity:show-saves')))} />
      {form && formOpen && (
        <FormSheet
          open
          onClose={() => setFormOpen(false)}
          model={form}
          docName={doc.name}
          getData={async () => (await (await getFile(id))!.arrayBuffer()) as ArrayBuffer}
          onAddToLibrary={async (blob, name) => {
            await importFile(blob, name, { title: name.replace(/\.pdf$/i, '') });
          }}
        />
      )}
      {writing && (
        <FrEditor
          doc={docById(id) ?? doc}
          onClose={async (changed) => {
            setWriting(false);
            if (changed) {
              const fresh = docById(id);
              if (fresh) setContent(await loadContent(fresh));
            }
          }}
        />
      )}
      <LiquidIntro open={intro && !error} prep={liq} onClose={() => setIntro(false)} onTry={() => (setIntro(false), switchMode('liquid'))} />
      <MoreSheet open={sheet === 'more'} onClose={() => setSheet(null)} actions={moreActions} onAction={onMore} title={doc.name} />
      <ConfirmSheet
        open={sheet === 'remove'}
        onClose={() => setSheet(null)}
        art={doc.uri ? 'shelf' : 'bin'}
        title={doc.uri ? 'Remove from your shelf?' : 'Delete this file?'}
        body={doc.uri ? 'The file stays where it is on your phone; only its place on your shelf, with bookmarks and highlights, goes.' : 'The copy inside Frogity, with its bookmarks and highlights, is deleted. Originals you opened from other apps are untouched.'}
        names={[doc.name]}
        confirmLabel={doc.uri ? 'Remove' : 'Delete'}
        onConfirm={async () => {
          if (doc.uri) (await import('../lib/linked')).ignoreUri(doc.uri);
          await removeDoc(id);
          toast(doc.uri ? 'Removed from shelf' : 'Deleted');
          onClose();
        }}
      />
      <NewLangSheet offer={langOffer} onClose={() => setLangOffer(null)} />
      <Sheet open={sheet === 'chars'} onClose={() => setSheet(null)} title={tr('Characters')}>
        <div className="sheet-body">
          <CharacterList
            docId={id}
            list={chars?.list ?? (charsBusy ? null : [])}
            busy={charsBusy}
            colours={nameCol}
            onColours={changeColours}
            summary={charSummaryFor}
            aiOk={!!aiKey()}
            note={chars?.list.length ? `${tr('as far as you have read')} · ${Math.round(chars.reached * 100)}%` : undefined}
          />
        </div>
      </Sheet>
      <Sheet open={sheet === 'info'} onClose={() => setSheet(null)} title={tr("About this file")}>
        <div className="sheet-body">
          {[
            ['name', doc.fileName],
            ['type', KIND_LABEL[doc.kind]],
            ['size', doc.size >= 1048576 ? `${(doc.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(doc.size / 1024))} KB`],
            ['pages', doc.pages ? String(doc.pages) : '-'],
            ['author', doc.author ?? '-'],
            ['added', new Date(doc.addedAt).toLocaleString()],
            ['time read', `${Math.round((doc.readMs ?? 0) / 60000)} min`],
            ['progress', `${Math.round(progress * 100)}%`],
          ].map(([k, v]) => (
            <div className="row" key={k}>
              <span className="mono muted" style={{ width: 90, fontSize: 12 }}>
                {k}
              </span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{v}</span>
            </div>
          ))}
        </div>
      </Sheet>
      <AskSheet
        open={sheet === 'ask'}
        onClose={() => setSheet(null)}
        title={doc.name}
        docId={id}
        lang={flowRef.current?.dataset.lang}
        getText={getDocText}
        selection={askSel}
      />
      <Sheet open={sheet === 'ocr'} onClose={() => setSheet(null)} title={tr("Recognised text")}>
        <div className="sheet-body">
          {ocrText?.busy ? (
            <div style={{ padding: '20px 0 30px', display: 'grid', gap: 14, justifyItems: 'center' }}>
              <PixelLoader grid={4} size={6} label="reading the page" />
              <PixelBar value={ocrText.p} />
            </div>
          ) : (
            <>
              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--serif)', fontSize: 16, lineHeight: 1.5, userSelect: 'text', WebkitUserSelect: 'text' }}>{ocrText?.text || 'No text found.'}</pre>
              {!!ocrText?.text && content?.type === 'image' && (
                <div style={{ display: 'flex', gap: 8, padding: '6px 0 12px' }}>
                  <button
                    className="pill"
                    onClick={async () => {
                      const blob = new Blob([ocrText.text], { type: 'text/plain' });
                      await importFile(blob, `${doc.name} (text).txt`);
                      setSheet(null);
                      toast('Saved to your shelf');
                    }}
                  >{tr("Save as document")}</button>
                  <button
                    className="pill ghost"
                    onClick={() => {
                      navigator.clipboard?.writeText(ocrText.text);
                      toast('Copied');
                    }}
                  >{tr("Copy")}</button>
                </div>
              )}
            </>
          )}
        </div>
      </Sheet>
    </div>
  );
}
