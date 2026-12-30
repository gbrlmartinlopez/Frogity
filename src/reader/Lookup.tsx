import { bareQuote } from './character';
import { tr } from '../lib/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { define, origin, wiki, normalizeWord, sameSubject, translate, uniqueFiles, looksDrawn, type Definition, type Origin, type WikiCard, type WikiImage } from '../lib/lookup';
import { LANG_NAME, installPack, installedPacks, isDictLang, onDictChange, packIndex, packsForBook, userLang } from '../lib/dicts';
import { texToHtml } from '../lib/mathtext';
import { onBack, openExternal, tap } from '../lib/native';
import { reportAiMail } from '../lib/ai';
import { Icon } from '../ui/Icon';
import type { CharInfo } from './character';
import { PixelLoader } from '../ui/kit';

type Tab = 'define' | 'origin' | 'wiki' | 'book';

/** a name in the book: what the book has said about it so far, and (if the reader wants) Froggy's few lines */
export interface CharacterLookup {
  info: CharInfo;
  /** surely a name (opens first), or maybe a figure of the story ("the fox": offered after the dictionary) */
  strong: boolean;
  summary: () => Promise<string>;
  /** a model to summarise with (the reader's own key) */
  aiOk: boolean;
}

function InThisBook({ c }: { c: CharacterLookup }) {
  const [sum, setSum] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'err'>('idle');
  const [err, setErr] = useState('');
  const run = () => {
    setState('busy');
    c.summary().then(
      (t) => (setSum(t), setState('idle')),
      (e) => (setErr((e as Error).message), setState('err')),
    );
  };
  useEffect(() => {
    if (c.aiOk && c.info.count > 0 && navigator.onLine !== false) run();
  }, [c.info.name]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c.info.count) return <p className="lk-muted">{tr('Not mentioned yet, as far as you have read.')}</p>;
  return (
    <div className="lk-book">
      <p className="lk-book-n mono">
        {c.info.count === 1 ? tr('mentioned once so far') : `${tr('mentioned')} ${c.info.count} ${tr('times so far')}`}
      </p>
      {!!c.info.aka.length && (
        <p className="lk-book-aka">
          <small className="mono">{tr('also called')}</small> {c.info.aka.join(' · ')}
        </p>
      )}
      {sum ? (
        <>
          <p className="lk-book-sum">{sum}</p>
          <button className="ai-report mono" onClick={() => void openExternal(reportAiMail(`Who is ${c.info.name}?`, sum))}>
            {tr('AI summary · report a problem')}
          </button>
        </>
      ) : state === 'busy' ? (
        <div style={{ padding: '6px 0 10px' }}>
          <PixelLoader size={4} label="reading the passages" />
        </div>
      ) : state === 'err' ? (
        <p className="lk-muted">
          {err}{' '}
          <button style={{ color: '#6fa8ff', fontWeight: 600 }} onClick={run}>{tr('Try again')}</button>
        </p>
      ) : null}
      {c.info.first && (
        <div className="lk-book-q">
          <small className="mono">{tr('first appears')}</small>
          <q>{bareQuote(c.info.first)}</q>
        </div>
      )}
      {c.info.recent.map((r, i) => (
        <div key={i} className="lk-book-q">
          {i === 0 && <small className="mono">{tr('most recently')}</small>}
          <q>{bareQuote(r)}</q>
        </div>
      ))}
    </div>
  );
}

/** The highlighter, in highlight yellow, with a small arrow into the phone: highlighting also keeps the words in Saved. */
export function SaveMarkIcon({ size = 19, off = false }: { size?: number; off?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M14.6 3.4l5 5-8.3 8.3H6.3v-5z" fill="#FFD23F" stroke="#FFD23F" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M4 20.5h7.5" stroke="#FFD23F" strokeWidth="2" strokeLinecap="round" />
      {off ? (
        <path d="M3.5 3.5l17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path d="M18.2 13.2v7m-2.6-2.6l2.6 2.6 2.6-2.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function LookupCard({ word, lang = 'en', onClose, onHighlight, character }: { word: string | null; lang?: string; onClose: () => void; onHighlight?: () => void; character?: CharacterLookup | null }) {
  const [saved, setSaved] = useState(false);
  // (a base word can be opened from one of its forms, and back)
  const [over, setOver] = useState<{ from: string; w: string } | null>(null);
  useEffect(() => {
    if (!word) setOver(null);
  }, [word]);
  const asked = word ? normalizeWord(word) : '';
  const w = asked && over?.from === asked ? over.w : asked;
  const [tab, setTab] = useState<Tab>('define');
  const [def, setDef] = useState<Definition | null | undefined>();
  const [ety, setEty] = useState<Origin | null | undefined>();
  const [wk, setWk] = useState<WikiCard | null | undefined>();
  const [failed, setFailed] = useState<Record<Tab, boolean>>({ define: false, origin: false, wiki: false, book: false });
  const [attempt, setAttempt] = useState(0);
  const [closing, setClosing] = useState(false);
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [zoomImg, setZoomImg] = useState<WikiImage | null>(null);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  useEffect(() => {
    if (!w) return;
    setDef(undefined);
    setEty(undefined);
    setWk(undefined);
    setClosing(false);
    setBad(new Set());
    setZoomImg(null);
    setSaved(false);
    const multi = /\s/.test(w);
    setTab(multi ? 'wiki' : 'define');
    setFailed({ define: false, origin: false, wiki: false, book: false });
    const fail = (t: Tab) => () => setFailed((f) => ({ ...f, [t]: true }));
    define(w, lang).then(setDef, () => (setDef(null), fail('define')()));
    origin(w, lang).then(setEty, () => (setEty(null), fail('origin')()));
    wiki(w, false, lang).then(setWk, () => (setWk(null), fail('wiki')()));
  }, [w, attempt, lang]);

  // If there's no dictionary entry but Wikipedia knows it, lead with Wikipedia.
  useEffect(() => {
    if (def === null && !failed.define && wk && tab === 'define') setTab('wiki');
  }, [def, wk]); // eslint-disable-line react-hooks/exhaustive-deps
  // a name in this book: what the book says about it comes first
  useEffect(() => {
    if (character?.strong) setTab('book');
  }, [character]);

  const close = () => {
    setClosing(true);
    setTimeout(onClose, 200);
  };
  useEffect(() => {
    if (!w) return;
    return onBack(() => {
      close();
      return true;
    });
  }, [w]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!w) return null;
  const gallery = wk && tab !== 'book' && (tab === 'wiki' || sameSubject(w, wk)) ? uniqueFiles(wk.images).filter((i) => !bad.has(i.src)) : [];
  const rawTitle = wk?.title && tab === 'wiki' ? wk.title : def?.word ?? w;
  const title = tab === 'book' && character ? character.info.name : rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
  const loading = (tab === 'define' && def === undefined) || (tab === 'origin' && ety === undefined) || (tab === 'wiki' && wk === undefined);
  const inBook = tab === 'book' && character;
  const moreUrl = tab === 'wiki' && wk ? wk.url : tab === 'origin' ? `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#${lang === 'en' ? 'Etymology' : { es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese' }[lang] ?? 'Etymology'}` : `https://${isDictLang(lang) ? lang : 'en'}.wiktionary.org/wiki/${encodeURIComponent(w)}`;

  return createPortal(
    <>
      <div className={`scrim${closing ? ' out' : ''}`} style={{ background: 'rgba(0,0,0,.08)' }} onClick={close} />
      <div className={`lookup${closing ? ' out' : ''}`} role="dialog" aria-label={`Lookup ${w}`}>
        {w !== asked ? (
          <button className="lk-word lk-back" onClick={() => (tap('select'), setOver(null))}>
            ← {asked.toLowerCase()}
          </button>
        ) : (
          <div className="lk-word">{w.toLowerCase()}</div>
        )}
        {gallery.length > 0 && <Gallery key={`${w}-${tab === 'wiki'}`} images={gallery} onOpen={setZoomImg} onBroken={(src) => setBad((b) => new Set(b).add(src))} />}
        <div className="lk-title">
          <h2>{title}</h2>
          {tab === 'define' && def?.phonetic && <span className="lk-sub mono">{def.phonetic}</span>}
          {tab === 'wiki' && wk?.description && <span className="lk-sub">{wk.description}</span>}
          {tab === 'define' && !def?.phonetic && def?.source && <span className="lk-sub">{tr("via ")}{def.source}</span>}
          {tab === 'origin' && <span className="lk-sub">{tr("word origin & roots")}</span>}
          {tab === 'book' && <span className="lk-sub">{tr("in this book, as far as you have read")}</span>}
        </div>
        <div className="lk-tabs">
          {((character ? (character.strong ? ['book', 'define', 'origin', 'wiki'] : ['define', 'origin', 'wiki', 'book']) : ['define', 'origin', 'wiki']) as Tab[]).map((t) => (
            <button
              key={t}
              className={tab === t ? 'on' : ''}
              onClick={() => {
                tap('select');
                setTab(t);
              }}
            >
              {t === 'book' ? tr('This book') : t === 'define' ? tr('Define') : t === 'origin' ? tr('Origin') : 'Wikipedia'}
            </button>
          ))}
          {onHighlight && (
            <button
              className={`lk-save${saved ? ' done' : ''}`}
              aria-label={saved ? tr('Saved') : tr('Highlight and save')}
              title={saved ? tr('Saved') : tr('Highlight and save')}
              disabled={saved}
              onClick={() => {
                tap('medium');
                setSaved(true);
                onHighlight();
              }}
            >
              {saved ? <Icon name="check" size={18} /> : <SaveMarkIcon size={19} />}
            </button>
          )}
        </div>
        <div className="lk-body">
          {inBook ? (
            <InThisBook c={character!} />
          ) : failed[tab] ? (
            <p className="lk-muted">{tr("Couldn’t reach ")}{tab === 'wiki' ? 'Wikipedia' : tab === 'origin' ? 'Wiktionary' : 'the dictionary'}{tr(" right now.")}{' '}
              <button style={{ color: '#6fa8ff', fontWeight: 600 }} onClick={() => setAttempt((a) => a + 1)}>{tr("Try again")}</button>
            </p>
          ) : offline && loading ? (
            <p className="lk-muted">{tr("You're offline. Lookups need a connection: everything else works offline.")}</p>
          ) : loading ? (
            <div style={{ padding: '18px 0' }}>
              <PixelLoader size={5} label="looking up" />
            </div>
          ) : tab === 'define' ? (
            def ? (
              <>
                <DictExtras word={w} lang={lang} />
                {def.meanings.slice(0, 4).map((m, k) => (
                  <div key={k} className="lk-mean">
                    {m.base && m.base !== def.meanings[k - 1]?.base && (
                      <button className="lk-base" onClick={() => (tap('select'), setOver({ from: asked, w: m.base! }))} aria-label={`${tr('Base word')}: ${m.base}`}>
                        <small className="mono">{m.form && !m.defs.some((d) => d.d === m.form) ? m.form : tr('comes from')}</small>
                        <b>{m.base}</b>
                        <Icon name="right" size={14} />
                      </button>
                    )}
                    <div className="lk-pos mono">{m.pos}</div>
                    <ol>
                      {m.defs.slice(0, 3).map((d, i) => (
                        <li key={i}>
                          <span dangerouslySetInnerHTML={{ __html: texToHtml(d.d) }} />
                          {d.ex && <em dangerouslySetInnerHTML={{ __html: ` “${texToHtml(d.ex)}”` }} />}
                        </li>
                      ))}
                    </ol>
                    {m.synonyms.length > 0 && <div className="lk-syn mono">{tr("≈ ")}{m.synonyms.slice(0, 5).join(', ')}</div>}
                  </div>
                ))}
              </>
            ) : (
              <>
                <DictExtras word={w} lang={lang} />
                <p className="lk-muted">{tr("No dictionary entry for “")}{w}{tr("”.")}</p>
              </>
            )
          ) : tab === 'origin' ? (
            ety ? (
              <>
                {ety.roots.length > 0 && (
                  <div className="lk-roots">
                    {ety.roots.map((r, i) => (
                      <span key={i} className={/Greek/.test(r.lang) ? 'greek' : ''}>
                        <small>{r.lang}</small>
                        <b>{r.form}</b>
                        {r.gloss && <i>{r.gloss}</i>}
                      </span>
                    ))}
                  </div>
                )}
                {ety.text.map((p, i) => (
                  <p key={i} dangerouslySetInnerHTML={{ __html: texToHtml(p) }} />
                ))}
              </>
            ) : (
              <p className="lk-muted">{tr("No etymology found for “")}{w}{tr("”.")}</p>
            )
          ) : wk ? (
            wk.html ? (
              <div className="lk-rich" dangerouslySetInnerHTML={{ __html: wk.html }} />
            ) : (
              <p className="lk-muted">{tr("No article for “")}{w}{tr("”, but here are pictures from Wikimedia Commons.")}</p>
            )
          ) : (
            <p className="lk-muted">{tr("Nothing on Wikipedia for “")}{w}{tr("”.")}</p>
          )}
        </div>
        <div className="lk-foot">
          <span className="lk-credit">{tab === 'book' ? tr(character?.aiOk ? 'from the book itself · summary by Froggy' : 'from the book itself') : tab === 'define' || tab === 'origin' ? 'Wiktionary · CC BY-SA 4.0' : 'Wikipedia · CC BY-SA 4.0 · pictures: Wikimedia'}</span>
          {tab !== 'book' && (
            <button onClick={() => openExternal(moreUrl)}>{tr("More ")}<Icon name="right" size={14} />
            </button>
          )}
        </div>
      </div>
      <ZoomViewer src={zoomImg ? zoomImg.full ?? zoomImg.src : null} onClose={() => setZoomImg(null)} />
    </>,
    document.body,
  );
}

/** Swipeable pictures from the article (or Wikimedia Commons), with author + licence underneath. */
function Gallery({ images, onOpen, onBroken }: { images: WikiImage[]; onOpen: (i: WikiImage) => void; onBroken: (src: string) => void }) {
  const [idx, setIdx] = useState(0);
  const cur = images[Math.min(idx, images.length - 1)];
  return (
    <div className="lk-gal">
      <div
        className="lk-strip"
        onScroll={(e) => {
          const el = e.currentTarget;
          let best = 0;
          let bd = Infinity;
          Array.from(el.children).forEach((c, i) => {
            const d = Math.abs((c as HTMLElement).offsetLeft - el.scrollLeft - 14);
            if (d < bd) {
              bd = d;
              best = i;
            }
          });
          setIdx(best);
        }}
      >
        {images.map((im) => (
          <button key={im.src} className="lk-slide" onClick={() => onOpen(im)} aria-label={`Open picture: ${im.title}`}>
            <img src={im.src} alt={im.title} loading="lazy" crossOrigin="anonymous" draggable={false} onError={() => onBroken(im.src)} onLoad={(e) => looksDrawn(e.currentTarget) && onBroken(im.src)} />
          </button>
        ))}
      </div>
      {images.length > 1 && <span className="lk-count mono">{Math.min(idx, images.length - 1) + 1}{tr("/")}{images.length}</span>}
      {cur && (
        <div className="lk-cap">
          {cur.title.length > 52 ? cur.title.slice(0, 52) + '…' : cur.title}
          {cur.credit ? <span>{tr(" · ")}{cur.credit}</span> : null}
        </div>
      )}
    </div>
  );
}

/**
 * Where a menu for a selection goes: above it when there is room, otherwise below it, and never over the reading bar at the
 * bottom (or under the top bar) when the selection runs off or sits low on the page.
 */
function menuTop(rect: DOMRect, gap: number, h = 56) {
  const top = rect.top > 94 + h ? rect.top - h : rect.bottom + gap;
  return Math.max(56, Math.min(window.innerHeight - 112 - h, top));
}

export function SelectionMenu({
  rect,
  onDefine,
  onHighlight,
  onListen,
  onAsk,
  onCopy,
  onGrow,
  words = 0,
  highlighted = false,
}: {
  rect: DOMRect | null;
  /** make the selection the whole sentence, or whole paragraphs (again: the next one too) */
  onGrow?: () => void;
  /** how many words are selected */
  words?: number;
  onDefine: () => void;
  onHighlight?: () => void;
  /** the words are highlighted already: the button takes the highlight away */
  highlighted?: boolean;
  onListen?: () => void;
  onAsk?: () => void;
  onCopy: () => void;
  onShare?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // above the words when there is room; otherwise below, clear of the selection handles
  const top = rect ? menuTop(rect, 46) : 0;
  const centre = rect ? rect.left + rect.width / 2 : 0;
  // keep the whole menu on screen, however near the edge the word is
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !rect) return;
    const w = el.offsetWidth;
    el.style.left = `${Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, centre))}px`;
  }, [rect, centre]);
  if (!rect) return null;
  return createPortal(
    <div ref={ref} className="selmenu" style={{ top, left: centre }} onMouseDown={(e) => e.preventDefault()} onTouchStart={(e) => e.stopPropagation()}>
      {/* "Define" stays a word (no icon says it as clearly); the rest are icons that read at a glance */}
      {words <= 6 && <button className="sm-word" onClick={onDefine}>{tr("Define")}</button>}
      {onHighlight && (
        <button className={`sm-hl sm-save${highlighted ? ' on' : ''}`} onClick={onHighlight} aria-label={tr(highlighted ? 'Remove highlight' : 'Highlight and save')} title={tr(highlighted ? 'Remove highlight' : 'Highlight and save')}>
          <SaveMarkIcon off={highlighted} />
          <span>{tr(highlighted ? 'Saved' : 'Save')}</span>
        </button>
      )}
      {onGrow && (
        <button className="sm-more" onClick={onGrow} aria-label={tr('Select more')} title={tr('Select more')}>
          <MorePlus />
        </button>
      )}
      {onListen && (
        <button onClick={onListen} aria-label={tr("Listen")} title={tr("Listen")}>
          <Icon name="ear" size={18} />
        </button>
      )}
      {onAsk && (
        <button onClick={onAsk} aria-label={tr("Ask")} title={tr("Ask")}>
          <Icon name="ask" size={18} />
        </button>
      )}
      <button onClick={onCopy} aria-label={tr("Copy")} title={tr("Copy")}>
        <Icon name="copy" size={18} />
      </button>
    </div>,
    document.body,
  );
}

/** Two plus signs: the selection grows a step (to the sentence, then the paragraph, then the next paragraph). */
function MorePlus() {
  return (
    <svg width="22" height="18" viewBox="0 0 22 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 4v10M1 9h10M16 5.5v7M12.5 9h7" />
    </svg>
  );
}

/** Tapping a highlight: look it up, copy it, or take the highlight away (which also takes it out of Saved). */
export function HighlightMenu({ rect, onDefine, onCopy, onRemove, onClose }: { rect: DOMRect | null; onDefine: () => void; onCopy: () => void; onRemove: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const top = rect ? menuTop(rect, 14) : 0;
  const centre = rect ? rect.left + rect.width / 2 : 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !rect) return;
    const w = el.offsetWidth;
    el.style.left = `${Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, centre))}px`;
  }, [rect, centre]);
  useEffect(() => {
    if (!rect) return;
    const close = () => onClose();
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, [rect, onClose]);
  if (!rect) return null;
  return createPortal(
    <>
      <div className="hlm-scrim" onClick={onClose} />
      <div ref={ref} className="selmenu hlm" style={{ top, left: centre }}>
        <button className="sm-word" onClick={onDefine}>{tr('Define')}</button>
        <button className="sm-remove" onClick={onRemove} aria-label={tr('Remove highlight')}>
          <SaveMarkIcon off />
          <span>{tr('Remove')}</span>
        </button>
        <button onClick={onCopy} aria-label={tr('Copy')} title={tr('Copy')}>
          <Icon name="copy" size={18} />
        </button>
      </div>
    </>,
    document.body,
  );
}

export function ZoomViewer({ src, mask, ratio, onClose }: { src: string | null; mask?: boolean; ratio?: number; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  // the picture's place and size live outside React: moving it is one transform per frame, never a render
  const T = useRef({ s: 1, x: 0, y: 0 });
  const raf = useRef(0);
  useEffect(() => {
    T.current = { s: 1, x: 0, y: 0 };
    if (inner.current) inner.current.style.transform = '';
    if (!src) return;
    return onBack(() => {
      onClose();
      return true;
    });
  }, [src, onClose]);
  useEffect(() => {
    const el = box.current;
    const pic = inner.current;
    if (!src || !el || !pic) return;
    const MAX = 6;
    const ptr = new Map<number, { x: number; y: number }>();
    let g: { d: number; s: number; x: number; y: number; mx: number; my: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    let moved = 0;
    const size = () => {
      const c = pic.firstElementChild as HTMLElement | null;
      return { w: c?.offsetWidth ?? el.clientWidth, h: c?.offsetHeight ?? el.clientHeight };
    };
    /** keep the picture from being dragged away: its edges stop at the screen's edges (or it stays centred while it is smaller) */
    const clamp = () => {
      const t = T.current;
      const { w, h } = size();
      const mx = Math.max(0, (w * t.s - el.clientWidth) / 2);
      const my = Math.max(0, (h * t.s - el.clientHeight) / 2);
      t.x = Math.max(-mx, Math.min(mx, t.x));
      t.y = Math.max(-my, Math.min(my, t.y));
    };
    const paint = (smooth = false) => {
      pic.style.transition = smooth ? 'transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        const t = T.current;
        pic.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.s})`;
      });
    };
    const centre = () => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const begin = () => {
      const pts = [...ptr.values()];
      const t = T.current;
      g = {
        d: pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
        s: t.s,
        x: t.x,
        y: t.y,
        mx: pts.reduce((a, p) => a + p.x, 0) / pts.length,
        my: pts.reduce((a, p) => a + p.y, 0) / pts.length,
      };
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      el.setPointerCapture?.(e.pointerId);
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptr.size === 1) moved = 0;
      begin();
    };
    const move = (e: PointerEvent) => {
      if (!ptr.has(e.pointerId) || !g) return;
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...ptr.values()];
      const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
      const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
      const t = T.current;
      moved = Math.max(moved, Math.hypot(mx - g.mx, my - g.my));
      if (pts.length > 1 && g.d) {
        // pinch: the point of the picture that was between the fingers stays between them
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const s = Math.max(1, Math.min(MAX, (g.s * d) / g.d));
        const c = centre();
        const ux = (g.mx - c.x - g.x) / g.s;
        const uy = (g.my - c.y - g.y) / g.s;
        t.s = s;
        t.x = mx - c.x - ux * s;
        t.y = my - c.y - uy * s;
      } else if (t.s > 1.01) {
        t.x = g.x + (mx - g.mx);
        t.y = g.y + (my - g.my);
      }
      clamp();
      paint();
    };
    const up = (e: PointerEvent) => {
      const wasOne = ptr.size === 1;
      ptr.delete(e.pointerId);
      if (ptr.size) return begin();
      g = null;
      const t = T.current;
      if (t.s < 1.04) {
        T.current = { s: 1, x: 0, y: 0 };
        paint(true);
      }
      // a double tap: close in on the spot (a second one backs out)
      if (wasOne && moved < 8) {
        const now = Date.now();
        if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
          lastTap.t = 0;
          if (T.current.s > 1.05) T.current = { s: 1, x: 0, y: 0 };
          else {
            const c = centre();
            const s = 2.5;
            T.current = { s, x: (c.x - e.clientX) * (s - 1), y: (c.y - e.clientY) * (s - 1) };
            clamp();
          }
          paint(true);
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(raf.current);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [src]);
  if (!src) return null;
  return createPortal(
    <div className="zoomer" ref={box}>
      <div ref={inner} className="zoomer-inner">
        {mask ? <span className="mask" style={{ ['--m' as string]: `url(${src})`, aspectRatio: String(ratio ?? 1) }} /> : <img src={src} alt="" draggable={false} />}
      </div>
      <button className="pill round zoomer-close" onClick={onClose} aria-label={tr("Close")}>
        <Icon name="close" size={18} />
      </button>
      <div className="zoomer-hint mono">{tr("pinch to zoom · double-tap")}</div>
    </div>,
    document.body,
  );
}

/**
 * Above the definitions: the word in the reader's own language (from the downloaded translation tables; tap one to read what it means
 * there), and, for a book in a language whose dictionary isn't on the phone yet, the offer to download it.
 */
function DictExtras({ word, lang }: { word: string; lang: string }) {
  const u = userLang();
  const [tw, setTw] = useState<{ word: string; words: string[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [openDef, setOpenDef] = useState<Definition | null | undefined>();
  const [missing, setMissing] = useState<{ ids: string[]; mb: number } | null>(null);
  const [prog, setProg] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => onDictChange(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    setTw(null);
    setOpen(null);
    if (lang !== u) translate(word, lang, u).then(setTw);
  }, [word, lang, u, tick]);
  useEffect(() => {
    if (!isDictLang(lang)) return setMissing(null);
    let live = true;
    (async () => {
      const ins = await installedPacks();
      const idx = await packIndex();
      const ids = packsForBook(lang).filter((id) => !ins[id] && idx.some((p) => p.id === id));
      const mb = ids.reduce((n, id) => n + (idx.find((p) => p.id === id)?.bytes ?? 0), 0) / 1e6;
      if (live) setMissing(ids.length ? { ids, mb } : null);
    })();
    return () => {
      live = false;
    };
  }, [lang, tick]);
  const download = async () => {
    if (!missing) return;
    setErr('');
    try {
      for (let i = 0; i < missing.ids.length; i++) await installPack(missing.ids[i], (f) => setProg((i + f) / missing.ids.length));
    } catch (e) {
      setErr((e as Error).message);
    }
    setProg(null);
  };
  const show = async (w2: string) => {
    if (open === w2) return setOpen(null);
    setOpen(w2);
    setOpenDef(undefined);
    setOpenDef(await define(w2, u).catch(() => null));
  };
  return (
    <>
      {missing && (
        <div className="lk-dl">
          <span>
            {tr('Offline dictionary for ')}
            <b>{LANG_NAME[lang] ?? lang}</b>
            {lang !== u ? <>{tr(', with the words in ')}{LANG_NAME[u]}</> : null}
            <small className="mono"> · {Math.max(1, Math.round(missing.mb))} MB</small>
          </span>
          {prog == null ? (
            <button onClick={download}>{tr('Download')}</button>
          ) : (
            <span className="mono lk-dl-p">{Math.round(prog * 100)}%</span>
          )}
          {err && <small className="lk-dl-err">{tr(err)}</small>}
        </div>
      )}
      {tw && tw.words.length > 0 && (
        <div className="lk-tr">
          <div className="lk-pos mono">{tr('In ')}{LANG_NAME[u]}</div>
          <div className="lk-tr-chips">
            {tw.words.slice(0, 6).map((x) => (
              <button key={x} className={open === x ? 'on' : ''} onClick={() => (tap('select'), void show(x))}>
                {x}
              </button>
            ))}
          </div>
          {open && (
            <div className="lk-tr-def">
              {openDef === undefined ? (
                <span className="lk-muted">…</span>
              ) : openDef ? (
                openDef.meanings.slice(0, 2).map((m) => (
                  <p key={m.pos}>
                    <i className="mono">{m.pos}</i> {m.defs[0]?.d}
                  </p>
                ))
              ) : (
                <span className="lk-muted">{tr('No definition on the phone for this one.')}</span>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
