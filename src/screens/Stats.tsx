import { tr, loc } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, streakInfo, dayKey, updateSettings, freezeStatus, COUNT_MS } from '../lib/store';
import { fmtMs, glyphFor, legendFor } from '../lib/glyphs';
import { plantStage } from '../lib/ascii';
import { lightsFor, renderGlobe } from '../lib/globe';
import { Icon } from '../ui/Icon';
import { FlapCount } from '../ui/Flap';
import { Pixel, Sheet, toast } from '../ui/kit';
import { Ring } from './Library';
import { cheer, displayName, say } from '../lib/cheer';
import { harvestRecent, type Harvest } from '../lib/harvest';
import { pickQuote, quoteArt } from '../lib/quotes';
import { onBack, tap } from '../lib/native';
import { IconChooser, applyIcon, iconInUse, longestFullRun } from './WeekAward';
import type { AppIconId } from '../lib/types';
import { FrogScene } from './FrogScene';
import { Blocks } from './Games';

const MESSAGES: [number, string][] = [
  [0, 'Every shelf starts with a single page.'],
  [1, 'Day one. The first light is on.'],
  [2, 'Two days running. Something is starting.'],
  [3, 'Three days. A rhythm is forming.'],
  [5, 'Five days. Reading is becoming a place you return to.'],
  [7, 'A full week. Quietly impressive.'],
  [14, 'Two weeks. This is who you are now.'],
  [30, 'A month of pages. The world is lighting up.'],
  [60, 'Sixty days. Few people get here.'],
  [100, 'One hundred days. Legendary, honestly.'],
];

/** The reading globe: spins slowly; one light per day you've read, today’s light blinks. */
function Globe({ lights, view, onToggle, enter }: { lights: ReturnType<typeof lightsFor>; view: 'globe' | 'plant'; onToggle: () => void; enter?: boolean }) {
  const pre = useRef<HTMLPreElement>(null);
  const rot = useRef(-20);
  const drag = useRef<{ x: number; rot: number; moved: boolean } | null>(null);
  const cols = 42;
  const rows = 21;
  useEffect(() => {
    if (view !== 'globe') return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 110 || document.hidden) return;
      const dt = (now - last) / 1000;
      last = now;
      if (!drag.current) rot.current = (rot.current + 14 * Math.min(dt, 0.3)) % 360;
      if (pre.current) pre.current.innerHTML = renderGlobe({ cols, rows, rot: rot.current, lights, t: now / 1000 });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lights, view]);
  return (
    <div
      className={`ascii-card globe${enter ? " enter" : ""}`}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, rot: rot.current, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
        rot.current = d.rot - (e.clientX - d.x) * 0.6;
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) {
          tap('select');
          onToggle();
        }
      }}
      role="img"
      aria-label={tr("A rotating globe. Each day you have read lights one place on it.")}
    >
      {view === 'globe' ? <pre ref={pre} /> : <pre className="plant">{plantStage(lights.length)}</pre>}
      <span className="sig mono">{view === 'globe' ? 'drag to spin · tap for seedling' : 'tap for the globe'}</span>
    </div>
  );
}


/** Hours of the day along the bottom, minutes read in each hour as thin bars. */
function DayChart({ date, ms, hours, ice, heard = 0 }: { date: Date; ms: number; hours?: number[]; ice?: boolean; heard?: number }) {
  const max = Math.max(1, ...(hours ?? [0]));
  const peak = hours ? hours.indexOf(Math.max(...hours)) : -1;
  const W = 300;
  const H = 70;
  const bw = W / 24;
  const hr = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
  return (
    <div className="daychart" aria-live="polite">
      <div className="daychart-head">
        <b className="mono">{date.toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' })}</b>
        <span className="mono">
          {ms >= 1000 ? fmtMs(ms) : ice ? `~ ${tr('freeze day')}` : tr('rest day')}
          {heard >= 60_000 && ms >= 1000 && (
            <span className="daychart-heard">
              <Icon name="ear" size={11} stroke={2.2} />
              {fmtMs(heard)}
            </span>
          )}
        </span>
      </div>
      {hours && ms >= 1000 ? (
        <>
          <svg viewBox={`0 0 ${W} ${H + 16}`} role="img" aria-label={`Reading time by hour. Busiest around ${hr(peak)}.`}>
            <line x1="0" x2={W} y1={H} y2={H} stroke="currentColor" strokeOpacity=".25" />
            {hours.map((v, h) => {
              const bh = v > 0 ? Math.max(3, (v / max) * (H - 14)) : 0;
              return v > 0 ? <rect key={h} x={h * bw + 2} y={H - bh} width={bw - 4} height={bh} rx="2" fill="currentColor" opacity={h === peak ? 1 : 0.45} /> : <circle key={h} cx={h * bw + bw / 2} cy={H - 1.5} r="1" fill="currentColor" opacity=".3" />;
            })}
            {[0, 6, 12, 18, 24].map((h) => (
              <text key={h} x={h === 24 ? W : h * bw} y={H + 13} textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'} fontSize="9" fill="currentColor" opacity=".55" fontFamily="var(--mono)">
                {h === 24 ? '12a' : hr(h)}
              </text>
            ))}
          </svg>
          <p className="mono daychart-note">{tr("mostly around ")}{hr(peak)}{tr(" · ")}{Math.round(hours[peak] / 60000)}{tr(" min")}</p>
        </>
      ) : (
        <p className="mono daychart-note">{tr(ms >= 1000 ? 'no hour-by-hour detail was kept for this day.' : ice ? 'a freeze day kept your streak going.' : 'nothing read — the shelf waited.')}</p>
      )}
    </div>
  );
}

export function StatsBubble({ open, onClose, reward, onRewardDone }: { open: boolean; onClose: () => void; reward?: string | null; onRewardDone?: () => void }) {
  const days = useStore((s) => s.days);
  const readCount = useStore((s) => s.readIds.length);
  const hours = useStore((s) => s.hours);
  const listened = useStore((s) => s.listened);
  const frozen = useStore((s) => s.freeze);
  const fz = freezeStatus(frozen);
  const [pick, setPick] = useState<string | null>(null);
  const [scene, setScene] = useState(false);
  useEffect(() => {
    setScene(!!(open && reward));
  }, [open, reward]);
  const docs = useStore((s) => s.docs);
  const settings = useStore((s) => s.settings);
  const [full, setFull] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const view = settings.streakView ?? 'globe';
  const setView = (f: (v: 'globe' | 'plant') => 'globe' | 'plant') => updateSettings({ streakView: f(view) });
  const [harvest, setHarvest] = useState<Record<string, Harvest>>({});
  const [nameDraft, setNameDraft] = useState('');
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // the card follows the finger: its height is set directly (never through a CSS transition) and let go with a spring that keeps the finger's speed
  const drag = useRef<{ y: number; h: number; moved: boolean; pts: { t: number; h: number }[] } | null>(null);
  const hNow = useRef(0);
  const raf = useRef(0);
  const frame = useRef(0);
  const pendingV = useRef(0);
  const geom = useRef({ h0: 0, h1: 0 });
  const info = streakInfo(days);
  const goal = settings.dailyGoal * 60_000;
  // listening counts for the day like reading; the two are also shown apart
  const todayKey = dayKey();
  const heardAll = Object.values(listened).reduce((a, b) => a + b, 0);
  const short = (ms: number) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)}h` : `${Math.round(ms / 60000)}m`);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      const t = setTimeout(() => {
        setMounted(false);
        setClosing(false);
        setFull(false);
      }, 240);
      return () => clearTimeout(t);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  /** the two resting heights: a half card, and (nearly) the whole screen */
  const measure = () => {
    const el = box.current;
    if (!el) return geom.current;
    const cur = el.style.height;
    el.style.height = 'min(66vh, 580px)';
    const h0 = el.offsetHeight;
    el.style.height = 'calc(100vh - var(--safe-t) - var(--safe-b) - 20px)';
    el.style.height = 'calc(100dvh - var(--safe-t) - var(--safe-b) - 20px)';
    const h1 = el.offsetHeight;
    el.style.height = cur;
    geom.current = { h0, h1 };
    return geom.current;
  };
  const setH = (h: number) => {
    hNow.current = h;
    if (box.current) box.current.style.height = `${h}px`;
  };
  const spring = (to: number, v0 = 0) => {
    cancelAnimationFrame(raf.current);
    let x = hNow.current;
    let v = v0;
    let last = performance.now();
    const k = 420;
    const c = 2 * Math.sqrt(k) * 0.9;
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      v += (-k * (x - to) - c * v) * dt;
      x += v * dt;
      setH(x);
      if (Math.abs(x - to) < 0.4 && Math.abs(v) < 10) return setH(to);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  // a half card when it opens; the other buttons that open or close it fully glide there too
  useEffect(() => {
    if (!mounted || !box.current || drag.current) return;
    const g = measure();
    const to = full ? g.h1 : g.h0;
    if (!hNow.current) return setH(to);
    if (Math.abs(hNow.current - to) > 1) {
      const v = pendingV.current;
      pendingV.current = 0;
      spring(to, v);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, full]);
  useEffect(() => {
    if (!mounted) return;
    const on = () => {
      if (drag.current) return;
      const g = measure();
      setH(full ? g.h1 : g.h0);
    };
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('resize', on);
      cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, full]);
  useEffect(() => {
    if (!mounted) hNow.current = 0;
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    return onBack(() => {
      if (full) setFull(false);
      else onClose();
      return true;
    });
  }, [open, full, onClose]);

  // quotes & favourite words from your own documents (computed once, cached)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(() => harvestRecent(docs).then((h) => alive && setHarvest(h)), 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, docs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // a light per day you reached your goal; today's blinks until midnight, then it stays
  const readingDays = useMemo(
    () =>
      Object.keys(days)
        .filter((k) => days[k] >= goal)
        .sort(),
    [days, goal],
  );
  const lights = useMemo(() => lightsFor(readingDays, reward ?? dayKey()), [readingDays, reward]);
  const msg = [...MESSAGES].reverse().find(([n]) => info.current >= n)?.[1] ?? MESSAGES[0][1];
  const met = info.today >= goal;
  const words = cheer({ name: settings.name, todayMs: info.today, goalMs: goal, days, streak: info.current, docs, harvest });
  const quote = useMemo(() => pickQuote(docs, harvest), [docs, harvest]);
  const art = useMemo(() => quoteArt(quote), [quote]);
  const needsName = !displayName(settings.name);

  const grid = useMemo(() => {
    const cells: { key: string; ms: number; date: Date; today: boolean; future: boolean }[] = [];
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 7 * 17 - ((end.getDay() + 6) % 7));
    for (let d = new Date(start); cells.length < 18 * 7; d.setDate(d.getDate() + 1)) {
      const k = dayKey(d);
      const ms = days[k] ?? 0;
      cells.push({ key: k, ms, date: new Date(d), today: k === dayKey(), future: d > end });
    }
    return cells;
  }, [days]);
  const sel = grid.find((c) => c.key === (pick ?? dayKey())) ?? grid[grid.length - 1];

  if (!mounted) return null;
  const finished = docs.filter((d) => d.finished).length;
  const today = new Date();

  const onDown = (e: React.PointerEvent) => {
    cancelAnimationFrame(raf.current);
    measure();
    drag.current = { y: e.clientY, h: hNow.current, moved: false, pts: [{ t: performance.now(), h: hNow.current }] };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) > 4) d.moved = true;
    const { h1 } = geom.current;
    const raw = d.h - dy;
    // past the top it gives a little and resists; down it follows all the way
    const h = raw > h1 ? h1 + (raw - h1) * 0.22 : Math.max(48, raw);
    hNow.current = h;
    d.pts.push({ t: performance.now(), h });
    if (d.pts.length > 8) d.pts.shift();
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        if (box.current) box.current.style.height = `${hNow.current}px`;
      });
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (!d) return;
    const { h0, h1 } = geom.current;
    if (!d.moved) {
      setFull((f) => !f);
      return;
    }
    const a = d.pts[0];
    const b = d.pts[d.pts.length - 1];
    const v = b.t > a.t ? ((b.h - a.h) / (b.t - a.t)) * 1000 : 0; // px per second, positive = growing
    const projected = hNow.current + v * 0.16;
    if (projected < h0 * 0.72) return onClose();
    const wantFull = projected > (h0 + h1) / 2;
    if (wantFull === full) spring(wantFull ? h1 : h0, v);
    else {
      pendingV.current = v;
      setFull(wantFull);
    }
  };

  return (
    <>
      <div className={`scrim${closing ? ' out' : ''}`} style={{ background: full ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.12)' }} onClick={onClose} />
      <div ref={box} className={`bubble${full ? ' full' : ''}${closing ? ' out' : ''}${met ? ' met' : ''}`} role="dialog" aria-label={tr("Reading streak")}>
        <div className="bubble-drag" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="sheet-grip" />
          <div className="bubble-head">
            <span className="bubble-date">{today.toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            <div className="mini-icons" onPointerDown={(e) => e.stopPropagation()}>
              <button onClick={() => setGoalOpen(true)} aria-label={`Daily goal: ${Math.round(info.today / 60000)} of ${settings.dailyGoal} minutes`}>
                <Ring value={info.today / goal} size={20} stroke={2.4} />
              </button>
              <span aria-label={tr("Current streak")}>
                <Pixel name="sprout" size={14} />
                {info.current}
              </span>
              <span aria-label={tr("Longest streak")}>
                <Pixel name="crown" size={14} />
                {info.longest}
              </span>
              <span aria-label={tr("Books finished")}>
                <Icon name="book" size={14} stroke={2.2} />
                <FlapCount id="stats-corner" value={readCount} label="Books finished" />
              </span>
            </div>
          </div>
        </div>

        <div className="bubble-body">
          <div className="bubble-hello" aria-live="polite">
            <p className="main">{words.main}</p>
            {words.fun && <p className="fun">{words.fun}</p>}
            {needsName && (
              <form
                className="namefield"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (nameDraft.trim()) updateSettings({ name: nameDraft.trim() });
                }}
              >
                <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value.slice(0, 24))} placeholder={tr("what should I call you?")} maxLength={24} aria-label={tr("Your name")} />
                {nameDraft.trim() && <button>{tr("Save")}</button>}
              </form>
            )}
          </div>
          {scene && reward ? (
            <FrogScene
              key={reward}
              count={lights.length}
              minutes={Math.round((days[reward] ?? 0) / 60000)}
              goal={settings.dailyGoal}
              name={settings.name}
              onEnd={() => {
                setScene(false);
                onRewardDone?.();
                tap('medium');
              }}
            />
          ) : (
            <Globe enter={!!reward} lights={lights} view={reward ? 'globe' : view} onToggle={() => setView((v) => (v === 'globe' ? 'plant' : 'globe'))} />
          )}
          <div className="bubble-cap">
            <b className="mono">
              {say(lights.length === 1 ? '{n} light on your map' : '{n} lights on your map', { n: lights.length })}</b>
            <span>{lights.length ? 'One for every day you reached your goal.' : 'Reach your daily goal to light the first place.'}</span>
            <span className="muted">{info.today >= goal ? 'Today’s light is blinking — it joins the map at midnight.' : say('{n} min to today’s light.', { n: Math.max(1, Math.ceil((goal - info.today) / 60000)) })}</span>
          </div>
          <div className="bubble-line mono">
            <span>
              <b>{info.current}</b> {tr(info.current === 1 ? 'day in a row' : 'days in a row')}</span>
            <span>
              <b>{Math.round(info.today / 60000)}</b>{tr("/")}{settings.dailyGoal}{tr(" min today")}</span>
            <span>
              <b>{info.total >= 3_600_000 ? (info.total / 3_600_000).toFixed(1) + 'h' : Math.round(info.total / 60000) + 'm'}</b>{tr(" total")}</span>
          </div>
          {!full && (
            <button className="bubble-more" onClick={() => setFull(true)}>
              <Icon name="up" size={16} />{tr(" more")}</button>
          )}

          {full && (
            <>
              <p className="bubble-msg">{msg}</p>
              <div className="cal">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                  <span className="mono" style={{ fontSize: 12 }}>
                    {say(info.activeDays === 1 ? '{n} reading day' : '{n} reading days', { n: info.activeDays })}</span>
                  <span className="mono muted" style={{ fontSize: 11 }}>{tr("18 weeks")}</span>
                </div>
                <div className="cal-grid" role="grid" aria-label={tr("Reading days")}>
                  {grid.map((c) => {
                    const ice = c.ms < COUNT_MS && frozen.used.includes(c.key);
                    const g = ice ? { ch: '~', level: 0, met: false } : glyphFor(c.ms, goal);
                    return (
                      <button
                        key={c.key}
                        data-ice={ice || undefined}
                        data-l={g.level}
                        data-met={g.met || undefined}
                        className={`${c.today ? 'today' : ''}${c.key === sel.key ? ' sel' : ''}`}
                        style={{ visibility: c.future ? 'hidden' : 'visible' }}
                        aria-label={`${c.date.toDateString()}: ${ice ? 'freeze day' : fmtMs(c.ms)}`}
                        onClick={() => {
                          tap('select');
                          setPick(c.key === pick ? null : c.key);
                        }}
                      >
                        {g.ch}
                      </button>
                    );
                  })}
                </div>
                <div className="cal-legend mono" aria-hidden>
                  <span>· 0</span>
                  {legendFor(settings.dailyGoal).map((g) => (
                    <span key={g.ch} data-met={g.ch === '@' || undefined}>
                      {g.ch} {g.from}
                    </span>
                  ))}
                  <span>{tr("min")}</span>
                  <span data-ice>~ {tr("freeze")}</span>
                </div>
                <DayChart date={sel.date} ms={sel.ms} heard={listened[sel.key]} hours={hours[sel.key]} ice={sel.ms < COUNT_MS && frozen.used.includes(sel.key)} />
              </div>
              <div className="tiles">
                <div className="tile">
                  <div className="k">{tr("longest streak")}</div>
                  <div className="v">
                    {info.longest}
                    <small>{info.longest === 1 ? tr("day") : tr("days")}</small>
                  </div>
                </div>
                <div className="tile">
                  <div className="k">{tr("books read")}</div>
                  <div className="v">
                    <FlapCount id="stats" value={readCount} label="Books finished" />
                    <small>{docs.length ? `${finished} ${tr('of')} ${docs.length} ${tr('on the shelf')}` : tr("finished so far")}</small>
                  </div>
                </div>
                <div className="tile">
                  <div className="k">
                    <Icon name="ear" size={12} stroke={2.2} /> {tr('listened')}
                  </div>
                  <div className="v">
                    {short(heardAll)}
                    <small>{(listened[todayKey] ?? 0) >= 60_000 ? `${Math.round((listened[todayKey] ?? 0) / 60000)} ${tr('min today')}` : tr('none today')}</small>
                  </div>
                </div>
                <div className="tile">
                  <div className="k">
                    <Icon name="book" size={12} stroke={2.2} /> {tr('read')}
                  </div>
                  <div className="v">
                    {short(Math.max(0, info.total - heardAll))}
                    <small>{Math.max(0, info.today - (listened[todayKey] ?? 0)) >= 60_000 ? `${Math.round(Math.max(0, info.today - (listened[todayKey] ?? 0)) / 60000)} ${tr('min today')}` : tr('none today')}</small>
                  </div>
                </div>
                <div className="tile freeze" data-ready={fz.available > 0 || undefined}>
                  <div className="k">{tr("freeze day")}</div>
                  <div className="v mono">
                    {fz.available > 0 ? tr('ready') : tr('used')}
                    <small>{fz.bonus > 0 ? `+${fz.bonus} ${tr('won')}` : fz.weekly ? tr('back every 15 days') : `${tr('back in')} ${fz.back} ${tr(fz.back === 1 ? 'day' : 'days')}`}{frozen.used.length ? ` · ${frozen.used.length} ${tr('spent')}` : ''}</small>
                  </div>
                  <div className="tile-blocks">
                    <Blocks n={Math.min(4, fz.blocks)} />
                    <small className="mono">{fz.blocks}{tr("/5 · win the climb for more")}</small>
                  </div>
                </div>
              </div>
              <IconCards longest={info.longest} />
              <div className="ascii-card quote" style={{ marginTop: 10 }}>
                <pre aria-label={`${quote.text} — ${quote.from}`}>{art}</pre>
                <div className="msg" style={{ textAlign: 'center' }}>
                  {quote.own ? 'a line from your own shelf' : 'for the days you’d rather not read'}
                </div>
              </div>
              <div style={{ height: 26 }} />
            </>
          )}
        </div>
      </div>
      <Sheet open={goalOpen} onClose={() => setGoalOpen(false)} title={tr("Daily goal")} className="over">
        <div className="sheet-body" style={{ paddingBottom: 16 }}>
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>{tr("A day counts toward your streak after one minute of reading or listening. The goal fills the ring.")}</p>
          <div className="mono" style={{ fontSize: 28, fontWeight: 700, textAlign: 'center', margin: '14px 0 6px' }}>{settings.dailyGoal}{tr(" min")}</div>
          <p className="muted" style={{ textAlign: 'center', fontSize: 13, margin: 0 }}>{tr("You can change it in Settings → advanced.")}</p>
        </div>
      </Sheet>
    </>
  );
}


/**
 * The app's two icons as two cards that overlap: tap to bring one to the front. The gradient one is earned with the first full
 * week (seven days in a row); after that either can be chosen at any time.
 */
function IconCards({ longest: _longest }: { longest: number }) {
  const settings = useStore((st) => st.settings);
  const days = useStore((st) => st.days);
  const full = longestFullRun(days, settings.dailyGoal);
  const unlocked = !!settings.iconUnlocked || full >= 7;
  const using = iconInUse(settings.appIcon);
  const dark = settings.appTheme === 'dark' || (settings.appTheme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const [pick, setPick] = useState<AppIconId>(using);
  useEffect(() => setPick(using), [using]);
  return (
    <div className="icon-cards">
      <div className="section-label">{tr("app icon")}</div>
      <IconChooser
        pick={pick}
        dark={dark}
        onPick={(i) => {
          if (i !== 'classic' && !unlocked) return toast(`${7 - Math.min(7, full)} ${tr(7 - full === 1 ? 'more full day in a row to unlock it' : 'more full days in a row to unlock it')}`);
          setPick(i);
          if (i !== using) void applyIcon(i);
        }}
      />
      <p className="muted">
        {unlocked
          ? tr('A full week in a row made the frog on the gradient yours: switch between it and the wishing kid at any time.')
          : `${tr('Reach your goal seven days in a row — a full week — to unlock the frog on the gradient.')} ${Math.min(7, full)}/7`}
      </p>
    </div>
  );
}
