import { tr } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { updateSettings, useStore } from '../lib/store';
import type { Bookmark, Highlight, ReaderTheme, TocEntry } from '../lib/types';
import { Icon } from '../ui/Icon';
import { Pixel, Ruler, Segmented, Sheet, Toggle } from '../ui/kit';
import type { PixelName } from '../lib/pixels';
import { FONTS, fontById } from '../lib/fonts';
import type { Prep } from '../lib/scan';
import { LiquidStatus } from './LiquidStatus';

export const THEMES: { id: ReaderTheme; bg: string; ink: string; name: string }[] = [
  { id: 'paper', bg: '#eeedea', ink: '#141414', name: 'paper' },
  { id: 'white', bg: '#ffffff', ink: '#111', name: 'white' },
  { id: 'dusk', bg: '#1d1d1c', ink: '#d8d6d0', name: 'dusk' },
  { id: 'night', bg: '#000000', ink: '#bdbbb5', name: 'night' },
];

export function TypeSheet({ open, onClose, isPdf, mode, onMode, prep, pages, onRetry }: { open: boolean; onClose: () => void; isPdf: boolean; mode: 'page' | 'liquid'; onMode: (m: 'page' | 'liquid') => void; prep?: Prep; pages?: number; onRetry?: () => void }) {
  const s = useStore((x) => x.settings);
  const [fonts, setFonts] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={tr("Reading")}>
      <FontsSheet open={fonts} onClose={() => setFonts(false)} />
      <div className="sheet-body" style={{ paddingBottom: 12 }}>
        {/* the page's colours first: what was the light button on the reading bar */}
        <div className="section-label" style={{ marginTop: 2 }}>{tr("theme")}</div>
        <div className="themes">
          {THEMES.map((t) => (
            <button key={t.id} className={s.readerTheme === t.id ? 'on' : ''} style={{ background: t.bg, color: t.ink }} onClick={() => {
              // remembered for the app's current look: the page goes back to it whenever the app is light (or dark) again
              const mode = document.documentElement.dataset.appTheme === 'dark' ? 'dark' : 'light';
              const other = mode === 'dark' ? 'light' : 'dark';
              updateSettings({ readerTheme: t.id, readerFor: { [other]: s.readerFor?.[other] ?? (other === 'dark' ? 'night' : 'paper'), [mode]: t.id } as { light: ReaderTheme; dark: ReaderTheme } });
            }} aria-label={t.name}>
              {tr("Aa")}
              <small>{tr(t.name)}</small>
            </button>
          ))}
        </div>
        {isPdf && (
          <>
            <div className="section-label" style={{ marginTop: 4 }}>{tr("view")}</div>
            <Segmented
              light
              className="w100 halves"
              value={mode}
              onChange={onMode}
              options={[
                { value: 'page', label: <><Icon name="page" size={16} />{tr(" Page")}</> },
                { value: 'liquid', label: <><Icon name="liquid" size={16} />{tr(" Liquid")}</> },
              ]}
            />
            {prep && !prep.ready && prep.known ? (
              <div className="sheet-status">
                <LiquidStatus prep={prep} pages={pages} onRetry={() => onRetry?.()} compact />
                {!prep.error && !prep.none && <p className="muted">{tr("You can switch now: the pages that are ready are shown and the rest appear as they’re converted. Listen opens once it’s complete.")}</p>}
              </div>
            ) : (
              <p className="muted sheet-note">{tr("Liquid reflows the PDF to fit your screen, equations and figures are kept intact.")}</p>
            )}
          </>
        )}
        {/* always here, so the sheet keeps its shape when the view changes; in the pages view they wait for Liquid */}
        <div className={`type-block${isPdf && mode === 'page' ? ' idle' : ''}`} aria-disabled={isPdf && mode === 'page'}>
          <>
            <div className="section-label">{tr("typeface")}{isPdf && mode === 'page' && <span className="type-note">{tr(" · for the Liquid view")}</span>}
            </div>
            <div className="fontpick four">
              {s.fontFaves.slice(0, 4).map((id) => {
                const f = fontById(id);
                return (
                  <button key={id} className={s.font === id ? 'on' : ''} onClick={() => updateSettings({ font: id })}>
                    <b style={{ fontFamily: f.family }}>{tr("Aa")}</b>
                    <span>{f.name}</span>
                  </button>
                );
              })}
            </div>
            <button className="pill ghost sm" style={{ marginTop: 10 }} onClick={() => setFonts(true)}>{tr("More fonts · ")}{FONTS.length}
            </button>
            <div className="section-label">{tr("size")}</div>
            <Ruler value={s.fontSize} min={13} max={32} step={1} onChange={(v) => updateSettings({ fontSize: v })} format={(v) => `${v}px`} label="Font size" />
            <div className="section-label">{tr("line spacing")}</div>
            <Ruler value={s.lineHeight} min={1.2} max={2.2} step={0.05} onChange={(v) => updateSettings({ lineHeight: v })} format={(v) => v.toFixed(2)} label="Line spacing" />
            <div className="section-label">{tr("margins")}</div>
            <Ruler value={s.margin} min={8} max={56} step={2} onChange={(v) => updateSettings({ margin: v })} format={(v) => `${v}`} label="Margins" />
            <div className="section-label">{tr("layout")}</div>
            <Segmented
              light
              className="w100 halves"
              value={s.pageFlip ? 'pages' : 'scroll'}
              onChange={(v) => updateSettings({ pageFlip: v === 'pages' })}
              options={[
                { value: 'scroll', label: 'Scroll' },
                { value: 'pages', label: 'Flip pages' },
              ]}
            />
            <div className="row-sub" style={{ marginTop: 8, lineHeight: 1.45 }}>{tr("Pages: swipe sideways or tap the edges to turn, and the bar below moves through the book. (Text views only.)")}</div>
            <div className="row" style={{ marginTop: 8 }}>
              <div className="grow">
                <div className="row-label">{tr("Justify text")}</div>
                <div className="row-sub">{tr("Even edges with hyphenation")}</div>
              </div>
              <Toggle on={s.justify} onChange={(v) => updateSettings({ justify: v })} label="Justify" />
            </div>
          </>
        </div>
      </div>
    </Sheet>
  );
}

export function ContentsSheet({
  open,
  onClose,
  toc,
  marks,
  highlights,
  onGo,
  onGoMark,
  onGoHighlight,
  onDeleteMark,
  onDeleteHighlight,
  onAddMark,
}: {
  open: boolean;
  onClose: () => void;
  toc: TocEntry[];
  marks: Bookmark[];
  highlights: Highlight[];
  onGo: (t: TocEntry) => void;
  onGoMark: (b: Bookmark) => void;
  onGoHighlight: (h: Highlight) => void;
  onDeleteMark: (b: Bookmark) => void;
  onDeleteHighlight: (h: Highlight) => void;
  onAddMark: () => void;
}) {
  const [tab, setTab] = useState<'toc' | 'marks'>(toc.length ? 'toc' : 'marks');
  useEffect(() => {
    if (open) setTab(toc.length ? 'toc' : 'marks');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet open={open} onClose={onClose}>
      <div style={{ padding: '6px 22px 12px', display: 'flex', justifyContent: 'center' }}>
        <Segmented
          light
          value={tab}
          onChange={setTab}
          options={[
            { value: 'toc', label: 'Contents' },
            { value: 'marks', label: `Marks · ${marks.length + highlights.length}` },
          ]}
        />
      </div>
      <div className="sheet-body" style={{ minHeight: '40vh' }}>
        {tab === 'toc' ? (
          toc.length ? (
            toc.map((t, i) => (
              <button key={i} className="toc-item" style={{ paddingLeft: (t.level - 1) * 14 }} onClick={() => onGo(t)}>
                <span style={{ fontWeight: t.level === 1 ? 600 : 400 }}>{t.title}</span>
                {t.page && <span className="pg">{t.page}</span>}
              </button>
            ))
          ) : (
            <p className="muted mono" style={{ fontSize: 12, textAlign: 'center', padding: 30 }}>{tr("no table of contents")}</p>
          )
        ) : (
          <>
            <button className="pill ghost sm" style={{ margin: '4px 0 10px' }} onClick={onAddMark}>
              <Icon name="bookmark" size={16} />{tr(" Bookmark this spot")}</button>
            {marks.map((b) => (
              <div key={b.id} style={{ display: 'flex', alignItems: 'center' }}>
                <button className="mark-item" onClick={() => onGoMark(b)}>
                  <span style={{ fontSize: 15 }}>{b.label}</span>
                  <small>{b.auto ? 'where you stopped' : 'bookmark'}{tr(" · ")}{Math.round(b.progress * 100)}{tr("%")}</small>
                </button>
                <button className="chip" onClick={() => onDeleteMark(b)} aria-label={tr("Delete bookmark")}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {highlights.map((h) => (
              <div key={h.id} style={{ display: 'flex', alignItems: 'center' }}>
                <button className="mark-item" onClick={() => onGoHighlight(h)}>
                  <q>{h.text.length > 220 ? h.text.slice(0, 220) + '…' : h.text}</q>
                  <small>{tr("highlight · ")}{new Date(h.at).toLocaleDateString()}</small>
                </button>
                <button className="chip" onClick={() => onDeleteHighlight(h)} aria-label={tr("Delete highlight")}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {!marks.length && !highlights.length && (
              <p className="muted" style={{ fontSize: 13.5, textAlign: 'center', padding: '24px 10px' }}>{tr("Select text to highlight it. Your bookmarks and highlights collect here.")}</p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

export interface MoreAction {
  id: string;
  label: string;
  icon?: string;
  pixel?: PixelName;
  right?: string;
  hidden?: boolean;
  /** shown as a tile in the row of quick actions at the top */
  quick?: boolean;
}

export function MoreSheet({ open, onClose, actions, onAction, title }: { open: boolean; onClose: () => void; actions: MoreAction[]; onAction: (id: string) => void; title: string }) {
  return (
    <Sheet open={open} onClose={onClose} title={<span className="mono" style={{ fontSize: 14 }}>{title.length > 28 ? title.slice(0, 28) + '…' : title}</span>}>
      <div className="sheet-body">
        <div className="quick-row">
          {actions
            .filter((a) => !a.hidden && a.quick)
            .map((a) => (
              <button
                key={a.id}
                className="quick"
                onClick={() => {
                  onClose();
                  setTimeout(() => onAction(a.id), 120);
                }}
              >
                {a.pixel ? <Pixel name={a.pixel} size={18} /> : <Icon name={a.icon ?? 'more'} size={21} />}
                <span>{a.label}</span>
              </button>
            ))}
        </div>
        <div className="actions">
          {actions
            .filter((a) => !a.hidden && !a.quick)
            .map((a) => (
              <button
                key={a.id}
                className="action"
                onClick={() => {
                  onClose();
                  setTimeout(() => onAction(a.id), 120);
                }}
              >
                <span className="ic">{a.pixel ? <Pixel name={a.pixel} size={16} /> : <Icon name={a.icon ?? 'more'} />}</span>
                {a.label}
                {a.right && <span className="r">{a.right}</span>}
              </button>
            ))}
        </div>
      </div>
    </Sheet>
  );
}

/** Browse every bundled typeface; the four starred ones appear in the reading sheet. */
export function FontsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore((x) => x.settings);
  const faves = s.fontFaves;
  const toggle = (id: string) => {
    if (faves.includes(id)) {
      if (faves.length > 1) updateSettings({ fontFaves: faves.filter((f) => f !== id) });
    } else {
      // at most four: the oldest favourite makes room
      updateSettings({ fontFaves: [...faves, id].slice(-4) });
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={tr("Fonts")}>
      <div className="sheet-body" style={{ paddingBottom: 16 }}>
        <p className="muted" style={{ margin: '-4px 4px 12px', fontSize: 13.5, textAlign: 'center' }}>{tr("Tap a font to read in it. Star up to four to keep them one tap away.")}</p>
        {FONTS.map((f) => (
          <div key={f.id} className={`fontrow${s.font === f.id ? ' on' : ''}`}>
            <button className="fontrow-main" onClick={() => updateSettings({ font: f.id })}>
              <span className="fontrow-aa" style={{ fontFamily: f.family }}>{tr("Aa")}</span>
              <span className="fontrow-text">
                <span style={{ fontFamily: f.family, fontSize: 17 }}>{tr("The quiet pleasure of a good page")}</span>
                <small className="mono">
                  {f.name}{tr(" · ")}{f.note}
                </small>
              </span>
              {s.font === f.id && <Icon name="check" size={18} />}
            </button>
            <button className={`star${faves.includes(f.id) ? ' on' : ''}`} onClick={() => toggle(f.id)} aria-label={faves.includes(f.id) ? `Remove ${f.name} from favourites` : `Add ${f.name} to favourites`}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill={faves.includes(f.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d="M12 3.5l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6-4.5-4.2 6.1-.8z" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
