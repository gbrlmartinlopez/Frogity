import { tr } from '../lib/i18n';
import { prefetch } from '../lib/pdfCache';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, removeDoc, patchDoc, streakInfo, dayKey, COUNT_MS, minutesOf, minutesLeft } from '../lib/store';
import { coverUrl, coverInfo, ago, formatSize, getFile } from '../lib/library';
import { KIND_LABEL } from '../lib/formats/detect';
import type { DocMeta } from '../lib/types';
import { ConfirmSheet, Tick } from '../ui/Confirm';
import { JobMark } from './ScanBadge';
import { Icon } from '../ui/Icon';
import { Pixel, Screws, Sheet, toast } from '../ui/kit';
import { ASCII } from '../lib/ascii';
import { HomeTabs } from './HomeTabs';
import { CoverPicker } from './CoverPicker';
import { onBack, shareFile, tap } from '../lib/native';

export function useCover(doc?: DocMeta) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    if (doc) coverUrl(doc).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [doc?.coverId]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

/** Cover + frosted holder, sized from the cover's own proportions (tall, square or wide) so nothing is cropped. */
function Pocket({ doc, near, onClick, onMenu }: { doc: DocMeta; near: boolean; onClick: () => void; onMenu: () => void }) {
  const [info, setInfo] = useState<{ url: string; ar: number }>();
  const press = useRef(0);
  useEffect(() => {
    let alive = true;
    coverInfo(doc).then((i) => alive && setInfo(i));
    return () => {
      alive = false;
    };
  }, [doc.coverId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a sensible range: from a tall paperback to a slide deck; beyond it the cover is shown whole, not cut
  const ar = Math.min(1.8, Math.max(0.5, info?.ar ?? 0.72));
  return (
    <button
      className="pocket-wrap"
      style={{ ['--ar' as string]: ar }}
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu();
      }}
      onTouchStart={() => {
        press.current = window.setTimeout(() => {
          tap('medium');
          onMenu();
        }, 520);
      }}
      onTouchEnd={() => clearTimeout(press.current)}
      onTouchMove={() => clearTimeout(press.current)}
      aria-label={`Open ${doc.name}`}
      data-near={near ? '1' : undefined}
    >
      <div className="cover">{info && <img src={info.url} alt="" draggable={false} style={{ objectFit: Math.abs(info.ar - ar) < 0.02 ? 'cover' : 'contain' }} />}</div>
      <JobMark id={doc.id} className="on-pocket" />
      <div className="pocket">
        <Screws />
        {doc.progress > 0.005 && (
          <div className="pocket-progress">
            <i style={{ width: `${Math.round(doc.progress * 100)}%` }} />
          </div>
        )}
        <div className="pocket-label">
          {KIND_LABEL[doc.kind]}
          {doc.pages ? ` · ${doc.pages}p` : ''}
        </div>
      </div>
    </button>
  );
}

function Cover({ doc, className }: { doc: DocMeta; className?: string }) {
  const url = useCover(doc);
  return <div className={className}>{url && <img src={url} alt="" draggable={false} />}</div>;
}

export function Ring({ value, size = 24, stroke = 2.4 }: { value: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, value))}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset .6s' }}
      />
    </svg>
  );
}

const FILTERS: { id: string; label: string; kinds?: string[] }[] = [
  { id: 'all', label: 'all' },
  { id: 'reading', label: 'reading' },
  { id: 'pdf', label: 'pdf', kinds: ['pdf'] },
  { id: 'books', label: 'books', kinds: ['epub', 'zim'] },
  { id: 'docs', label: 'docs', kinds: ['docx', 'odt', 'rtf', 'markdown', 'text', 'html', 'slides', 'scan'] },
  { id: 'data', label: 'data', kinds: ['sheet', 'code'] },
  { id: 'media', label: 'media', kinds: ['image', 'audio', 'video'] },
  { id: 'done', label: 'finished' },
];

export function Library({
  onOpen,
  onAdd,
  onScan,
  onStats,
  onSettings,
  onConvert,
  onSample,
  onDiscover,
  onSaved,
  onInteresting,
}: {
  onOpen: (id: string) => void;
  onAdd: () => void;
  onScan: () => void;
  onStats: () => void;
  onSettings: () => void;
  onConvert: (doc: DocMeta) => void;
  onSample: () => void;
  onDiscover: () => void;
  onSaved?: () => void;
  onInteresting: () => void;
}) {
  const allDocs = useStore((s) => s.docs);
  // articles read from an archive on the shelf live under that archive, not on the shelf
  const docs = useMemo(() => {
    const archives = new Set(allDocs.filter((d) => d.kind === 'zim').map((d) => d.id));
    return archives.size ? allDocs.filter((d) => !d.zim || !archives.has(d.zim.archive)) : allDocs;
  }, [allDocs]);
  const [coverFor, setCoverFor] = useState<DocMeta | null>(null);
  const settings = useStore((s) => s.settings);
  const days = useStore((s) => s.days);
  const [burn, setBurn] = useState(0);
  const [searchText, setSearchText] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void import('../lib/db').then(async db => {
      const index: Record<string, string> = {};
      for (const [key, value] of await db.entries<string>('cache')) if (key.endsWith(':search') && typeof value === 'string') index[key.slice(0,-7)] = value;
      for (const [key, mark] of await db.entries<{ docId?: string; text?: string; note?: string; label?: string }>('marks')) {
        const id = mark.docId || key.split(':')[0];
        index[id] = ((index[id] ?? '') + ' ' + (mark.text ?? '') + ' ' + (mark.note ?? '') + ' ' + (mark.label ?? '')).toLowerCase();
      }
      if (alive) setSearchText(index);
    }).catch(() => {});
    return () => { alive = false; };
  }, [docs]);
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState<'recent' | 'title' | 'type' | 'size'>('recent');
  const [query, setQuery] = useState<string | null>(null);
  const [menu, setMenu] = useState<DocMeta | null>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null); // non-null while choosing several to remove
  const [confirmDel, setConfirmDel] = useState(false);
  const [active, setActive] = useState(0);
  const car = useRef<HTMLDivElement>(null);

  // the phone's back button closes the search or the selection before it leaves the app
  const searching = query !== null;
  const choosing = !!picked;
  useEffect(() => {
    if (!searching && !choosing) return;
    return onBack(() => {
      if (searching) setQuery(null);
      else setPicked(null);
      return true;
    });
  }, [searching, choosing]);

  // what is being read; when every book is finished, the latest ones stay on show instead of an empty stand
  const recent = useMemo(() => {
    const open = docs.filter((d) => !d.finished);
    return (open.length ? open : docs).slice(0, 8);
  }, [docs]);
  const hero = recent[active] ?? recent[0];
  const frozen = useStore((st) => st.freeze);
  const streak = streakInfo(days);
  const todayMs = days[dayKey()] ?? 0;
  const goal = settings.dailyGoal * 60_000;

  const list = useMemo(() => {
    let l = docs;
    const f = FILTERS.find((x) => x.id === filter);
    if (f?.kinds) l = l.filter((d) => f.kinds!.includes(d.kind));
    if (filter === 'reading') l = l.filter((d) => d.progress > 0.01 && !d.finished);
    if (filter === 'done') l = l.filter((d) => d.finished);
    if (query) {
      const q = query.toLowerCase();
      l = l.filter((d) => d.name.toLowerCase().includes(q) || d.fileName.toLowerCase().includes(q) || (d.author ?? '').toLowerCase().includes(q) || (d.tags ?? []).some(tag => tag.toLowerCase().includes(q)) || (searchText[d.id] ?? '').includes(q));
    }
    if (sort === 'title') l = [...l].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'type') l = [...l].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    else if (sort === 'size') l = [...l].sort((a, b) => b.size - a.size);
    return [...l].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }, [docs, filter, query, sort, searchText]);

  // New arrivals: bring the carousel back to the front.
  useEffect(() => {
    car.current?.scrollTo({ left: 0, behavior: 'smooth' });
  }, [recent[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Carousel: scale cards by distance from centre.
  useEffect(() => {
    const el = car.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      let bestD = Infinity;
      el.querySelectorAll<HTMLElement>('.slot').forEach((s, i) => {
        const c = s.offsetLeft + s.offsetWidth / 2;
        const d = (c - mid) / s.offsetWidth;
        const ad = Math.min(1.4, Math.abs(d));
        const w = s.firstElementChild as HTMLElement;
        w.style.transform = `translateX(${-d * 14}%) scale(${1 - ad * 0.16}) rotateY(${-d * 10}deg)`;
        w.style.opacity = String(1 - ad * 0.3);
        if (Math.abs(d) < bestD) {
          bestD = Math.abs(d);
          best = i;
        }
      });
      setActive((a) => {
        if (a !== best) tap('select');
        return best;
      });
    };
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    el.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      el.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [recent.length]);

  const last14 = useMemo(() => {
    const out: ('on' | 'ice' | 'off')[] = [];
    const d = new Date();
    d.setDate(d.getDate() - 13);
    for (let i = 0; i < 14; i++) {
      const k = dayKey(d);
      out.push((days[k] ?? 0) >= COUNT_MS ? 'on' : frozen.used.includes(k) ? 'ice' : 'off'); // a freeze day is drawn in blue
      d.setDate(d.getDate() + 1);
    }
    return out;
  }, [days, frozen.used]);

  const empty = docs.length === 0;

  return (
    <div className="lib">
      <div className={`lib-card${empty ? ' is-empty' : ''}`}>
        <div className="lib-top">
          <h1>
            <HomeTabs active="library" onPick={(t) => t === 'interesting' && onInteresting()} />
          </h1>
          <div className="lib-meta">
            {settings.name && <span className="who">{settings.name}</span>}

            <button className="ring-btn" onClick={onStats} aria-label={tr("Reading goal and streak")}>
              <Ring value={todayMs / goal} size={22} stroke={2} />
            </button>
          </div>
        </div>

        {empty ? (
          <div className="empty">
            <pre>{ASCII.shelf}</pre>
            <h2>{tr("A place to read")}</h2>
            <p>{tr("PDFs, books, documents, sheets, scans, opened beautifully, read comfortably, no paywalls.")}</p>
            <div className="empty-actions">
              <button className="pill" onClick={onAdd}>
                <Icon name="plus" size={18} />{tr(" Add a file")}</button>
              <button className="pill ghost" onClick={onDiscover}>{tr("Find free books")}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="carousel" ref={car}>
              {recent.map((d) => (
                <div className="slot" key={d.id}>
                  <Pocket
                    doc={d}
                    onMenu={() => setMenu(d)}
                    near={Math.abs(recent.indexOf(d) - active) <= 1}
                    onClick={() => {
                      const i = recent.indexOf(d);
                      if (i === active) onOpen(d.id);
                      else car.current?.querySelectorAll('.slot')[i]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                    }}
                  />
                </div>
              ))}
            </div>
            {hero && (
              <div className="hero-text" key={hero.id} style={{ animation: 'fade .35s' }}>
                <div className="q">
                  <b>{tr("“")}{hero.name}{tr("”")}</b>
                  {hero.author ? ` · ${hero.author}` : ''}
                </div>
                <div className="hint">{hero.finished ? '(finished, read it again?)' : hero.progress > 0.01 ? `(${Math.round(hero.progress * 100)}% in, keep going!)` : '(tap to read)'}</div>
              </div>
            )}
            <div className="hero-cta">
              <button className="pill ghost" onClick={() => hero && onOpen(hero.id)} style={{ padding: '0 22px', height: 46, fontSize: 16 }}>
                {hero?.finished ? 'Open again' : hero && hero.progress > 0.01 ? 'Continue' : 'Open Now'}
              </button>
            </div>
          </>
        )}
      </div>

      {!empty && (
        <div className="streak-strip" role="button" tabIndex={0} onClick={onStats} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onStats())}>
          {/* the flame only flares: it never opens anything */}
          <button
            key={burn}
            className={`flame${burn ? ' lit' : ''}${streak.current > 0 ? ' on' : ''}`}
            aria-label={tr("Streak")}
            onClick={(e) => {
              e.stopPropagation();
              tap('light');
              setBurn((n) => n + 1);
            }}
          >
            <Pixel name="flame" size={22} />
            <i />
            <i />
            <i />
          </button>
          <div className="t">
            <b>{streak.current}{tr(" day")}{streak.current === 1 ? '' : 's'}</b>
            <span>{todayMs >= goal ? 'today’s page is turned.' : todayMs >= 60_000 ? `${minutesOf(todayMs)} min read · ${minutesLeft(todayMs, settings.dailyGoal)} to go` : `${settings.dailyGoal} min to today’s goal`}</span>
          </div>
          <div className="blocks" aria-label={tr("Last 14 days")}>
            {last14.slice(-10).map((on, i) => (
              <i key={i} className={on === 'ice' ? 'ice' : undefined} style={{ opacity: on === 'off' ? 0.12 : 1 }} title={on === 'ice' ? 'freeze day' : undefined} />
            ))}
          </div>
        </div>
      )}

      {!empty && (
        <>
          <div className="shelf-head">
            <span className="mono">{tr("shelf · ")}{list.length}</span>
            <span style={{ display: 'flex', gap: 2 }}>
              <button
                className="txtbtn mono"
                onClick={() => {
                  const order = ['recent', 'title', 'type', 'size'] as const;
                  setSort(order[(order.indexOf(sort) + 1) % order.length]);
                  tap('select');
                }}
                aria-label={`Sort by ${sort}`}
              >
                {sort}
              </button>
              <button
                className={`txtbtn mono${picked ? ' on' : ''}`}
                onClick={() => {
                  tap('select');
                  setPicked((p) => (p ? null : new Set()));
                }}
                aria-label={tr("Choose several to remove")}
              >
                {picked ? 'done' : 'select'}
              </button>
              {onSaved && (
                <button className="chip saved-chip" onClick={() => (tap('select'), onSaved())} aria-label={tr("Saved")}>
                  <Icon name="bookmark" size={17} />
                </button>
              )}
              <button className="chip" onClick={() => setQuery((q) => (q === null ? '' : null))} aria-label={tr("Search")}>
                <Icon name="search" size={18} />
              </button>
            </span>
          </div>
          <div className="filters">
            {FILTERS.map((f) => (
              <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="shelf">
            {list.length === 0 && (
              <div style={{ padding: 30, textAlign: 'center' }} className="mono muted">
                {query ? `nothing on your shelf matches “${query.length > 24 ? query.slice(0, 24) + '…' : query}”` : filter === 'done' ? 'nothing finished yet' : filter === 'reading' ? 'nothing in progress: open a book to start' : filter === 'all' ? 'nothing here yet' : 'nothing of this kind on your shelf yet'}
              </div>
            )}
            {list.map((d) => (
              <ShelfRow
                key={d.id}
                doc={d}
                picked={picked ? picked.has(d.id) : undefined}
                onOpen={() =>
                  picked
                    ? setPicked((p) => {
                        const n = new Set(p);
                        n.has(d.id) ? n.delete(d.id) : n.add(d.id);
                        return n;
                      })
                    : onOpen(d.id)
                }
                onMenu={() => setMenu(d)}
              />
            ))}
          </div>
          <div className="lib-foot">{'· · ·\nfrogity'}</div>
        </>
      )}
      <div className="lib-pad" />

      {query !== null && (
        <div className="search-bar">
          <Icon name="search" size={18} />
          <input autoFocus placeholder={tr("search your shelf")} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="pill sm round ghost" onClick={() => setQuery(null)} aria-label={tr("Close search")}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {picked && (
        <div className="dock sel-bar">
          <button className="pill ghost" onClick={() => setPicked(new Set(list.map((d) => d.id)))}>{tr("All")}</button>
          <button className="pill danger" disabled={!picked.size} onClick={() => setConfirmDel(true)}>
            <Icon name="trash" size={18} />{tr(" Remove ")}{picked.size || ''}
          </button>
          <button className="pill round ghost" onClick={() => setPicked(null)} aria-label={tr("Cancel")}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      <ConfirmSheet
        open={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={`Remove ${picked?.size ?? 0} ${picked?.size === 1 ? 'book' : 'books'}?`}
        body="Files you added are deleted from Frogity, with their bookmarks and highlights. Files you opened from your phone’s storage stay where they are; only their place on the shelf goes."
        names={[...(picked ?? [])].map((id) => docs.find((x) => x.id === id)?.name ?? '').filter(Boolean)}
        total={picked?.size}
        confirmLabel={`Remove ${picked?.size ?? ''}`}
        onConfirm={async () => {
          const ids = [...(picked ?? [])];
          for (const id of ids) {
            const d = docs.find((x) => x.id === id);
            if (d?.uri) (await import('../lib/linked')).ignoreUri(d.uri);
            await removeDoc(id);
          }
          setConfirmDel(false);
          setPicked(null);
          toast(`Removed ${ids.length} · Undo`, undefined, () => { void import('../lib/store').then(s => s.undoRemoval()); });
        }}
      />
      <div className="dock" style={picked ? { display: 'none' } : undefined}>
        <button className="pill" onClick={onAdd} style={{ paddingLeft: 16 }}>
          <Icon name="plus" size={18} />{tr(" Add")}</button>
        <button className="pill round" onClick={onScan} aria-label={tr("Scan a document")}>
          <Pixel name="scan" size={18} />
        </button>
        <button className="pill round" onClick={onStats} aria-label={tr("Streak and stats")}>
          <Pixel name="sprout" size={18} />
        </button>
        <button className="pill round" onClick={onSettings} aria-label={tr("Settings")}>
          <Pixel name="sun" size={18} />
        </button>
      </div>

      <DocMenu doc={menu} onClose={() => setMenu(null)} onOpen={onOpen} onConvert={onConvert} onSelect={(d) => setPicked(new Set([d.id]))} onCover={(d) => (setMenu(null), setCoverFor(d))} />
      <CoverPicker doc={coverFor} onClose={() => setCoverFor(null)} />
    </div>
  );
}

function ShelfRow({ doc, onOpen, onMenu, picked }: { doc: DocMeta; onOpen: () => void; onMenu: () => void; picked?: boolean }) {
  const press = useRef<number>(0);
  return (
    <button
      className={`shelf-row${picked !== undefined ? ' choosing' : ''}${picked ? ' picked' : ''}`}
      onClick={onOpen}
      onPointerDown={() => picked === undefined && prefetch(doc)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu();
      }}
      onTouchStart={() => {
        press.current = window.setTimeout(() => {
          tap('medium');
          onMenu();
        }, 520);
      }}
      onTouchEnd={() => clearTimeout(press.current)}
      onTouchMove={() => clearTimeout(press.current)}
    >
      {picked !== undefined && (
        <span className={`tick${picked ? ' on' : ''}`} aria-hidden>
          <Tick on={!!picked} />
        </span>
      )}
      <Cover doc={doc} className="thumb" />
      <div className="info">
        <div className="name">{doc.name}</div>
        <JobMark id={doc.id} className="on-row" />
        <div className="sub">
          {KIND_LABEL[doc.kind]}
          {doc.finished ? ' · finished' : doc.progress > 0.01 ? ` · ${Math.round(doc.progress * 100)}%` : ''}{tr(" · ")}{ago(doc.openedAt)}
        </div>
        {doc.progress > 0.01 && !doc.finished && (
          <div className="minibar">
            <i style={{ width: `${doc.progress * 100}%` }} />
          </div>
        )}
      </div>
      <span
        className="dots"
        role="button"
        aria-label={tr("More")}
        onClick={(e) => {
          e.stopPropagation();
          onMenu();
        }}
      >
        <Icon name="more" size={20} stroke={2.6} />
      </span>
    </button>
  );
}

function DocMenu({ doc, onClose, onOpen, onConvert, onSelect, onCover }: { doc: DocMeta | null; onClose: () => void; onOpen: (id: string) => void; onConvert: (d: DocMeta) => void; onSelect: (d: DocMeta) => void; onCover: (d: DocMeta) => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setRenaming(false);
    setConfirm(false);
    setName(doc?.name ?? '');
  }, [doc]);
  const d = doc;
  return (
    <Sheet open={!!doc} onClose={onClose} title={d ? <span className="mono" style={{ fontSize: 15 }}>{d.name.length > 26 ? d.name.slice(0, 26) + '…' : d.name}</span> : ''}>
      {d && (
        <div className="sheet-body">
          <div className="mono muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 2, marginBottom: 12 }}>
            {d.fileName}{tr(" · ")}{formatSize(d.size)}
          </div>
          {renaming ? (
            <form
              style={{ display: 'flex', gap: 8, padding: '8px 0 16px' }}
              onSubmit={async (e) => {
                e.preventDefault();
                await patchDoc(d.id, { name: name.trim() || d.name });
                toast('Renamed');
                onClose();
              }}
            >
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, height: 46, borderRadius: 14, border: '1px solid var(--line-2)', padding: '0 14px', background: 'var(--surface-2)' }} />
              <button className="pill">{tr("Save")}</button>
            </form>
          ) : (
            <div className="actions">
              <button className="action" onClick={async () => { await patchDoc(d.id, { pinned: !d.pinned }); onClose(); }}>{d.pinned ? 'Unpin book' : 'Pin to top'}</button>
              <button className="action" onClick={async () => { const value = window.prompt('Collections / tags (comma separated)', (d.tags ?? []).join(', ')); if (value !== null) { await patchDoc(d.id, { tags: [...new Set(value.split(',').map(t => t.trim()).filter(Boolean))].slice(0, 20) }); onClose(); } }}>{tr("Edit collections / tags")}</button>
              <button className="action" onClick={() => (onClose(), onOpen(d.id))}>
                <span className="ic">
                  <Icon name="book" />
                </span>{tr("Open")}</button>
              <button className="action" onClick={() => (onClose(), window.dispatchEvent(new CustomEvent('frogity:show-saves', { detail: { docId: d.id, tab: 'chars' } })))}>
                <span className="ic">
                  <Icon name="people" />
                </span>{tr("Characters")}</button>
              <button className="action" onClick={() => (onClose(), window.dispatchEvent(new CustomEvent('frogity:show-saves', { detail: { docId: d.id } })))}>
                <span className="ic">
                  <Icon name="bookmark" />
                </span>{tr("Saved & characters")}</button>
              <button className="action" onClick={() => (onClose(), onConvert(d))}>
                <span className="ic">
                  <Pixel name="convert" size={16} />
                </span>{tr("Convert…")}</button>
              {d.url && (
                <button className="action" onClick={() => (onClose(), window.open(d.url, '_blank', 'noopener'))}>
                  <span className="ic">
                    <Icon name="globe" />
                  </span>{tr("Open original page")}</button>
              )}
              <button className="action" onClick={() => onCover(d)}>
                <span className="ic">
                  <Icon name="image" />
                </span>{tr("Change cover")}</button>
              <button className="action" onClick={() => setRenaming(true)}>
                <span className="ic">
                  <Icon name="edit" />
                </span>{tr("Rename")}</button>
              <button
                className="action"
                onClick={async () => {
                  const f = await getFile(d.id);
                  if (f) await shareFile(f, d.fileName).catch(() => {});
                }}
              >
                <span className="ic">
                  <Icon name="share" />
                </span>{tr("Share original")}</button>
              <button
                className="action"
                onClick={async () => {
                  toast('Making the card…');
                  await (await import('../lib/shareCard')).shareBookCard(d).catch(() => toast('Couldn’t make the card'));
                }}
              >
                <span className="ic">
                  <Pixel name="page" size={16} />
                </span>{tr("Share as a book card")}</button>
              <button
                className="action"
                onClick={async () => {
                  await patchDoc(d.id, { finished: !d.finished, progress: d.finished ? d.progress : 1 });
                  toast(d.finished ? 'Back on the reading pile' : 'Finished. Nicely done.');
                  onClose();
                }}
              >
                <span className="ic">
                  <Pixel name="check" size={16} />
                </span>
                {d.finished ? 'Mark as unread' : 'Mark as finished'}
              </button>
              <button className="action" onClick={() => (onClose(), onSelect(d))}>
                <span className="ic">
                  <Icon name="check" />
                </span>{tr("Select several…")}</button>
              <button
                className="action danger"
                onClick={() => setConfirm(true)}
              >
                <span className="ic">
                  <Icon name="trash" />
                </span>
                {d.uri ? 'Remove from shelf' : 'Delete from Frogity'}
              </button>
            </div>
          )}
          <ConfirmSheet
            open={confirm}
            onClose={() => setConfirm(false)}
            art={d.uri ? 'shelf' : 'bin'}
            title={d.uri ? 'Remove from your shelf?' : 'Delete this file?'}
            body={d.uri ? 'The file stays where it is on your phone; only its place on your shelf, with bookmarks and highlights, goes.' : 'The copy inside Frogity, with its bookmarks and highlights, is deleted. Originals you opened from other apps are untouched.'}
            names={[d.name]}
            confirmLabel={d.uri ? 'Remove' : 'Delete'}
            onConfirm={async () => {
              if (d.uri) (await import('../lib/linked')).ignoreUri(d.uri);
              await removeDoc(d.id);
              toast(d.uri ? 'Removed from shelf · Undo' : 'Deleted · Undo', undefined, () => { void import('../lib/store').then(s => s.undoRemoval()); });
              setConfirm(false);
              onClose();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
