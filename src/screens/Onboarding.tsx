import { tr } from '../lib/i18n';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore, updateSettings } from '../lib/store';
import { detectLang } from '../lib/voices';
import { VoiceChooser, VoiceHow, voicesOf } from '../ui/VoiceChooser';
import { LangChips } from '../ui/LangChips';
import { displayName } from '../lib/cheer';
import { lightsFor, renderGlobe } from '../lib/globe';
import { plantStage } from '../lib/ascii';
import { glyphFor, legendFor } from '../lib/glyphs';
import { Icon } from '../ui/Icon';
import { Pixel, Ruler, Segmented, Toggle, toast } from '../ui/kit';
import { AGE_OPTIONS } from '../lib/reminderWords';
import type { AgeBand } from '../lib/types';
import { isNative, tap } from '../lib/native';
import { notifyPermission, refreshReminder } from '../lib/reminders';
import type { PixelName } from '../lib/pixels';
import { PLAN_LANGS, langLabel, planItems, setPlan, totalMb, type DlItem } from '../lib/downloads';

export type Finish = 'add' | 'guide' | 'none';

/** Seconds since mount, ticking ~every `ms` (for ASCII animations). */
function useClock(ms = 100) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    const id = setInterval(() => !document.hidden && setT((performance.now() - t0) / 1000), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

const Card = ({ children }: { children: React.ReactNode; tall?: boolean }) => (
  <div className="ob-card">
    {children}
  </div>
);

// ------------------------------------------------------------------ stages
function GlobeStage({ n = 9, blinkToday }: { n?: number; blinkToday?: boolean }) {
  const t = useClock(110);
  const lights = useMemo(() => lightsFor(Array.from({ length: n }, (_, i) => `ob-${i}-day`), blinkToday ? 'ob-today' : ''), [n, blinkToday]);
  const all = useMemo(() => (blinkToday ? [...lights, ...lightsFor(['ob-today'], 'ob-today')] : lights), [lights, blinkToday]);
  const html = renderGlobe({ cols: 40, rows: 20, rot: -20 + t * 16, lights: all, t });
  return (
    <Card>
      <pre dangerouslySetInnerHTML={{ __html: html }} aria-hidden />
    </Card>
  );
}

function HelloStage({ name }: { name: string }) {
  const t = useClock(90);
  const full = `hello, ${name || '…'}`;
  const shown = full.slice(0, Math.min(full.length, Math.floor(t * 9)));
  const caret = Math.floor(t * 2.2) % 2 === 0 ? '█' : ' ';
  return (
    <Card>
      <pre className="ob-big" aria-hidden>
        {`\n\n${shown}${caret}\n\n`}
      </pre>
    </Card>
  );
}

const WHY = [
  { px: 'moon', text: 'Phones are loud. Pages are quiet.' },
  { px: 'clock', text: 'Ten minutes of reading is ten minutes that are only yours.' },
  { px: 'sprout', text: 'Attention grows back, the way a plant does, a little each day.' },
] as const;

function WhyStage() {
  const t = useClock(120);
  const stage = Math.floor(t / 2.4) % 4;
  const art = plantStage([1, 3, 7, 14][stage]);
  const lines = Math.min(3, 1 + Math.floor(t / 2.4)) ;
  return (
    <>
      <Card>
        <pre className="plant" aria-hidden>{art}</pre>
      </Card>
      <ul className="ob-why">
        {WHY.slice(0, lines).map((w) => (
          <li key={w.text}>
            <Pixel name={w.px as PixelName} size={16} />
            <span>{w.text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const EXTS = ['PDF', 'EPUB', 'DOCX', 'ODT', 'RTF', 'MD', 'HTML', 'TXT', 'PPTX', 'XLSX', 'CSV', 'JPG', 'PNG', 'MP3', 'MP4', 'JS', 'PY', 'URL'];
function AnythingStage() {
  return (
    <Card>
      {[0, 1, 2].map((row) => (
        <div className={`ob-belt r${row}`} key={row} aria-hidden>
          <div>
            {[...EXTS.slice(row * 3), ...EXTS.slice(0, row * 3), ...EXTS.slice(row * 3), ...EXTS.slice(0, row * 3)].map((e, i) => (
              <span key={i}>{e}</span>
            ))}
          </div>
        </div>
      ))}
      <pre aria-hidden>{`\n   \\   \\   |   /   /\n    \\   \\  |  /   /\n     '-._\\ | /_.-'\n         \\|/\n     .----'----.\n     | frogity |\n     '---------'`}</pre>
      <p className="ob-cap mono">{tr("opens in place · nothing is copied")}</p>
    </Card>
  );
}

const PARA = 'Selective state space models let a network filter what it remembers, so long sequences cost far less than attention while keeping accuracy.';
function wrap(text: string, w: number) {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    if ((cur + ' ' + word).trim().length > w) {
      out.push(cur);
      cur = word;
    } else cur = (cur + ' ' + word).trim();
  }
  if (cur) out.push(cur);
  return out;
}
function LiquidStage() {
  const t = useClock(90);
  const w = Math.round(34 + 12 * Math.sin(t * 0.9));
  const lines = wrap(PARA, w);
  const pad = (s: string) => s.padEnd(46, ' ');
  const eq = 'h′(t) = A h(t) + B x(t)';
  const body = lines.map((l) => pad(l)).join('\n');
  const col = (s: string) => s.split('\n').map((l) => l.slice(0, 46)).join('\n');
  return (
    <Card tall>
      <pre className="ob-left" aria-hidden>
        {col(body)}
        {'\n\n'}
        {eq.padStart(Math.round((w + eq.length) / 2), ' ')}
        {'\n\n'}
        {col(wrap('Each step carries a hidden state forward: nothing in the formula is lost on the way.', w).join('\n'))}
      </pre>
      <p className="ob-cap mono">
        {w >= 40 ? 'the page, as printed' : w >= 30 ? 'reflowing…' : 'liquid: one calm column'}{tr(" · ")}{w}{tr(" cols")}</p>
    </Card>
  );
}

function ListenStage() {
  const t = useClock(80);
  const words = 'Frogity reads every page aloud while the sentence stays lit.'.split(' ');
  const cur = Math.floor(t * 2.6) % (words.length + 3);
  const BL = '▁▂▃▄▅▆▇█';
  const bars = Array.from({ length: 34 }, (_, i) => BL[Math.floor((Math.sin(t * 5 + i * 0.7) * 0.5 + 0.5) * (Math.sin(t * 1.7 + i * 0.25) * 0.4 + 0.6) * 7.99)]).join('');
  return (
    <Card>
      <pre aria-hidden>{`\n${bars}\n${bars.split('').reverse().join('').replace(/./g, (c) => (c === '█' ? '▀' : c === '▇' ? '▀' : ' '))}\n`}</pre>
      <p className="ob-karaoke">
        {words.map((w, i) => (
          <span key={i} className={i === cur ? 'on' : i < cur ? 'done' : ''}>
            {w}{' '}
          </span>
        ))}
      </p>
    </Card>
  );
}

function LookupStage() {
  return (
    <Card tall>
      <p className="ob-sentence">{tr("A chance meeting, pure ")}<span className="ob-word">{tr("serendipity")}</span>{tr(", changed everything.")}<i className="ob-press" aria-hidden />
      </p>
      <div className="ob-lookup mono" aria-hidden>
        <b>{tr("serendipity")}</b> <em>{tr("noun")}</em>
        <p>{tr("luck that finds you while you were looking for something else.")}</p>
        <p className="muted">{tr("origin: Serendip (Sri Lanka) · Horace Walpole, 1754")}</p>
        <p className="muted">{tr("+ wikipedia · pictures · maths")}</p>
      </div>
    </Card>
  );
}

function AskStage() {
  const t = useClock(80);
  const q = 'What is the main idea?';
  const a = 'Slow reading is a different kind of attention, not a lack of speed.';
  const loop = t % 10;
  const showQ = loop > 0.4 && loop < 9.4;
  const typing = loop > 1.5 && loop < 2.9;
  const words = a.split(' ');
  const n = loop >= 2.9 && loop < 9.4 ? Math.min(words.length, Math.floor((loop - 2.9) * 3.4) + 1) : 0;
  return (
    <Card tall>
      <div className="ob-chat" aria-hidden>
        <div className={`u${showQ ? ' in' : ''}`}>{q}</div>
        <div className={`line${typing || n ? ' in' : ''}`}>
          <span className="av">
            <Pixel name="spark" size={13} />
          </span>
          <div className={`a${typing ? ' t' : ''}`}>
            {typing ? (
              <span className="typing">
                <i />
                <i />
                <i />
              </span>
            ) : (
              <>
                {words.slice(0, n).join(' ')}
                <span style={{ opacity: 0 }}>{n && n < words.length ? ' ' : ''}{words.slice(n).join(' ')}</span>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="ob-icons" aria-hidden>
        <span>
          <b>
            <Pixel name="spark" size={20} />
          </b>{tr("ask")}</span>
        <span>
          <b>
            <Pixel name="scan" size={20} />
          </b>{tr("scan")}</span>
        <span>
          <b>
            <Pixel name="convert" size={20} />
          </b>{tr("convert")}</span>
      </div>
    </Card>
  );
}

function StreakStage({ name }: { name: string }) {
  const t = useClock(60);
  const cells = 7 * 12;
  const upto = Math.min(cells, Math.floor(t * 18));
  const rows = Array.from({ length: 7 }, (_, r) =>
    Array.from({ length: 12 }, (_, c) => {
      const i = c * 7 + r;
      if (i >= upto) return '·';
      const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ms = h < 0.14 ? 0 : [2, 5, 9, 13, 16, 22, 30][Math.floor(h * 7.5) % 7] * 60000;
      const g = glyphFor(ms, 15 * 60_000);
      return g.met ? `<b>${g.ch}</b>` : g.ch;
    }).join(' '),
  );
  const streak = Math.min(12, Math.floor(upto / 7) + 1);
  return (
    <Card>
      <p className="ob-cap mono top">{displayName(name) || 'you'}{tr(" · day ")}{Math.min(streak, 12)} <Pixel name="flame" size={12} style={{ verticalAlign: -1 }} /></p>
      <pre aria-hidden dangerouslySetInnerHTML={{ __html: rows.join('\n') }} />
      <p className="ob-cap mono">{legendFor(15).map((g) => `${g.ch}${g.from}`).join('  ')}{tr(" min")}</p>
    </Card>
  );
}

function ReadyStage() {
  return (
    <>
      <GlobeStage n={0} blinkToday />
      <div className="ob-burst" aria-hidden>
        {Array.from({ length: 36 }, (_, i) => (
          <i key={i} style={{ ['--a' as string]: `${(i * 37) % 360}deg`, ['--d' as string]: `${70 + ((i * 53) % 90)}px`, animationDelay: `${(i % 6) * 70}ms` }} />
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ what to keep on the phone
/**
 * The languages read in, and whether their dictionaries and natural voices download. Everything is listed with its size, so the
 * reader knows what the phone is asked for, once.
 */
function KeepPanel({ value, onChange }: { value: { langs: string[]; dicts: boolean; voices: boolean }; onChange: (v: { langs: string[]; dicts: boolean; voices: boolean }) => void }) {
  const [items, setItems] = useState<DlItem[]>([]);
  useEffect(() => {
    let live = true;
    void planItems(value.langs, { dicts: true, voices: true }).then((x) => live && setItems(x));
    return () => {
      live = false;
    };
  }, [value.langs.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const dicts = items.filter((x) => x.kind === 'dict');
  const voices = items.filter((x) => x.kind === 'voice');
  const flip = (l: string) => {
    tap('select');
    const has = value.langs.includes(l);
    if (has && value.langs.length === 1) return;
    onChange({ ...value, langs: has ? value.langs.filter((x) => x !== l) : [...value.langs, l] });
  };
  return (
    <div className="ob-keep">
      <div className="ob-lang">
        <span className="mono">{tr('I read in')}</span>
        <div className="lang-chips three" role="group" aria-label={tr('Languages you read in')}>
          {PLAN_LANGS.map((l) => (
            <button key={l} type="button" aria-pressed={value.langs.includes(l)} className={value.langs.includes(l) ? 'on' : ''} onClick={() => flip(l)}>
              {langLabel(l)}
            </button>
          ))}
        </div>
      </div>
      <div className="ob-remind">
        <div className="grow">
          <b>{tr('Dictionaries')}</b>
          <small className="mono">
            {dicts.length ? `${dicts.map((d) => d.label).join(' · ')} · ${totalMb(dicts)} MB` : tr('meanings and translations, offline')}
          </small>
        </div>
        <Toggle on={value.dicts} label="Dictionaries" onChange={(v) => onChange({ ...value, dicts: v })} />
      </div>
      {voices.length > 0 && (
        <div className="ob-remind">
          <div className="grow">
            <b>{tr('Reading voices')}</b>
            <small className="mono">{tr('next: a woman’s or a man’s voice for each language, or the phone’s own')}</small>
          </div>
        </div>
      )}
      <small className="mono ob-keep-note">{tr('A book in another language offers its own when you open it, and asks which voice should read it.')}</small>
    </div>
  );
}

// ------------------------------------------------------------------ steps
interface StepDef {
  id: string;
  title: (n: string) => string;
  body: (n: string, goal: number) => React.ReactNode;
  cta: string;
}

const STEPS: StepDef[] = [
  { id: 'hello', title: () => 'Read anything. Beautifully.', body: () => 'Frogity is a quiet place for everything you read. Free, private, and yours, no account, no ads.', cta: 'Begin' },
  { id: 'name', title: () => 'What should I call you?', body: () => 'Only for little hellos. It never leaves this phone.', cta: 'Continue' },
  { id: 'why', title: (n) => (n ? `${n}, why read at all?` : 'Why read at all?'), body: () => 'Because the best part of your day might be the part where nothing is asking for you.', cta: 'I’m in' },
  { id: 'anything', title: () => 'Open absolutely anything.', body: () => 'PDFs, books, Word, slides, spreadsheets, web links, scans, even code. Files open where they live, no copies, no clutter.', cta: 'Next' },
  { id: 'liquid', title: () => 'Liquid mode keeps the maths.', body: () => 'Two-column papers become one calm column that fits your phone. Equations stay crisp. Flip back to the original page any time.', cta: 'Next' },
  { id: 'listen', title: () => 'Let it read to you.', body: () => 'Tap Listen and the page is read aloud in a natural voice, at your pace, sentence by sentence.', cta: 'Next' },
  { id: 'lookup', title: () => 'Press a word. Know it.', body: () => 'Hold any word for its meaning, origin, Wikipedia entry and pictures, in a card, without leaving the page.', cta: 'Next' },
  { id: 'ask', title: () => 'Meet Froggy.', body: () => 'Ask about what you read: Froggy answers on your phone, from the text itself. Scan paper with OCR, convert to other formats, and find something new every day in Interesting.', cta: 'Next' },
  { id: 'streak', title: (n) => (n ? `${n}, let’s keep a quiet streak.` : 'Let’s keep a quiet streak.'), body: () => 'Reach your daily goal and a place lights up on your globe at midnight, and a yellow @ appears in your calendar. Fall short and nothing shouts; any minute still keeps the streak alive.', cta: 'Sounds good' },
  {
    id: 'goal',
    title: () => 'How much, each day?',
    body: (_n, goal) => `${goal} minutes a day is about ${Math.round((goal * 365) / 60)} hours a year, a few very good books.`,
    cta: 'Set my goal',
  },
  { id: 'keep', title: () => 'What to keep on this phone.', body: () => 'Pick the languages you read in. Their dictionaries and the voices you choose download once, in the background, and then work offline.', cta: 'Keep these' },
  { id: 'voice', title: () => 'Your reading voice.', body: () => '', cta: 'Use this voice' },
  { id: 'ready', title: (n) => (n ? `${n}, day one starts now.` : 'Day one starts now.'), body: () => 'Your first light is blinking. Pick a book, or begin with the short guide. Everything stays on your phone.', cta: '' },
];

const GLOW: [string, string][] = [['#1b3cff', '#e8cf9a'], ['#e8cf9a', '#ff9bb0'], ['#7a4cff', '#e8cf9a'], ['#1fa2e8', '#ffd23f'], ['#1b3cff', '#7de0c0'], ['#ff7a3c', '#ffd23f'], ['#ffd23f', '#1b3cff'], ['#7a4cff', '#1fa2e8'], ['#ffc93c', '#ff7a3c'], ['#1b3cff', '#ffd23f'], ['#7de0c0', '#1b3cff'], ['#ff7a3c', '#7de0c0'], ['#ffd23f', '#1b3cff']];

export function Onboarding({ onDone }: { onDone: (f: Finish) => void }) {
  const settings = useStore((s) => s.settings);
  // the reading language starts as the phone's own (so there is no extra question); it can be changed on the name step
  const [lang, setLang] = useState(settings.lang || detectLang());
  useEffect(() => {
    if (!settings.lang) updateSettings({ lang });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [draft, setDraft] = useState(displayName(settings.name));
  const [keep, setKeep] = useState({ langs: settings.readLangs ?? [], dicts: settings.dlDicts !== false, voices: settings.dlVoices !== false });
  const step = STEPS[i];
  // until the reader picks, the plan is their reading language and English
  const keepLangs = keep.langs.length ? keep.langs : [...new Set([lang, 'en'])].filter((l) => PLAN_LANGS.includes(l));
  // the languages a voice is chosen for (those with natural voices), one after the other on the voice step
  const voiceLangs = keepLangs.filter((l) => voicesOf(l).length > 0);
  const [vi, setVi] = useState(0);
  const vlang = voiceLangs[Math.min(vi, voiceLangs.length - 1)];
  const at = (id: string) => STEPS.findIndex((x) => x.id === id);
  const name = displayName(draft || settings.name);
  const scroller = useRef<HTMLDivElement>(null);
  // Each step is centred in the screen's height *without* the keyboard: when the keyboard opens or closes (tapping the
  // name, then a language) the page stays where it is instead of re-centring under the finger.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return; // the keyboard is (probably) up
      el.style.setProperty('--ob-h', `${el.clientHeight}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const go = (d: number) => {
    // the voice step goes through its languages first
    if (step.id === 'voice' && ((d > 0 && vi < voiceLangs.length - 1) || (d < 0 && vi > 0))) {
      tap('select');
      setDir(d);
      setVi(vi + d);
      scroller.current?.scrollTo(0, 0);
      return;
    }
    let n = Math.max(0, Math.min(STEPS.length - 1, i + d));
    // no language with natural voices: nothing to choose
    if (STEPS[n].id === 'voice' && !voiceLangs.length) n = Math.max(0, Math.min(STEPS.length - 1, n + d));
    if (STEPS[n].id === 'voice') setVi(d > 0 ? 0 : voiceLangs.length - 1);
    if (n === i) return;
    tap('select');
    if (step.id === 'name') updateSettings({ name: draft.trim() || 'reader' });
    if (step.id === 'keep' && d > 0) void setPlan(keepLangs, { ...keep, voices: true }, !voiceLangs.length);
    setDir(d);
    setI(n);
    scroller.current?.scrollTo(0, 0);
  };

  const stage = (() => {
    switch (step.id) {
      case 'hello':
        return <GlobeStage n={14} />;
      case 'name':
        return <HelloStage name={name} />;
      case 'why':
        return <WhyStage />;
      case 'anything':
        return <AnythingStage />;
      case 'liquid':
        return <LiquidStage />;
      case 'listen':
        return <ListenStage />;
      case 'lookup':
        return <LookupStage />;
      case 'ask':
        return <AskStage />;
      case 'streak':
        return <StreakStage name={name} />;
      case 'keep':
      case 'voice':
        return null;
      case 'goal':
        return <GlobeStage n={Math.max(3, Math.round(settings.dailyGoal / 5))} />;
      default:
        return <ReadyStage />;
    }
  })();

  return (
    <div className="ob" role="dialog" aria-label={`Welcome, step ${i + 1} of ${STEPS.length}`} style={{ ['--g1' as string]: GLOW[i][0], ['--g2' as string]: GLOW[i][1] }}>
      <div className="ob-top">
      <button className="ob-back" onClick={() => go(-1)} aria-label={tr("Back")} style={{ visibility: i === 0 ? 'hidden' : 'visible' }}>
          <Icon name="back" size={22} />
        </button>
        <div className="ob-steps" aria-hidden>
          {STEPS.map((s, k) => (
            <i key={s.id} className={k < i ? 'done' : k === i ? 'now' : ''} />
          ))}
        </div>
        <span className="ob-count mono">
          {String(i + 1).padStart(2, '0')}{tr("/")}{STEPS.length}
        </span>
      </div>

      <div className="ob-scroll" ref={scroller}>
        <div className="ob-page" key={step.id} data-dir={dir}>
          {stage && <div className="ob-stage">{stage}</div>}
          {step.id === 'hello' && <img className="ob-mark" src="./mark.png" alt="" width={56} height={56} />}
          <h1>{step.id === 'voice' && vlang ? `${tr('A voice for books in')} ${langLabel(vlang)}.` : step.title(name)}</h1>
          {step.id === 'voice' ? (
            <p className="ob-body">
              {tr('Choose a woman’s or a man’s voice, then the one you like best, or the phone’s own.')}
              {voiceLangs.length > 1 && <small className="mono ob-vcount"> {vi + 1} / {voiceLangs.length}</small>}
            </p>
          ) : (
            <p className="ob-body">{step.body(name, settings.dailyGoal)}</p>
          )}
          {step.id === 'voice' && vlang && (
            <div className="ob-voice">
              <VoiceHow />
              <VoiceChooser key={vlang} lang={vlang} value={settings.voiceByLang?.[vlang]} onChange={(v) => updateSettings({ voiceByLang: { ...settings.voiceByLang, [vlang]: v } })} />
            </div>
          )}

          {step.id === 'name' && (
            <form
              className="ob-name"
              onSubmit={(e) => {
                e.preventDefault();
                go(1);
              }}
            >
              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 16))} placeholder={tr("your first name")} maxLength={16} aria-label={tr("Your name")} enterKeyHint="next" />
            </form>
          )}
          {step.id === 'name' && (
            <div className="ob-lang">
              <span className="mono">{tr("reading language")}</span>
              <LangChips
                value={lang}
                onChange={(v) => {
                  setLang(v);
                  updateSettings({ lang: v });
                }}
              />
              <small className="mono">{tr("picked from your phone · your natural reading voice downloads in this language")}</small>
            </div>
          )}
          {step.id === 'name' && (
            <div className="ob-lang ob-age">
              <span className="mono">{tr("your age")}</span>
              <Segmented<AgeBand> value={(settings.age ?? '') as AgeBand} onChange={(v) => updateSettings({ age: v })} options={AGE_OPTIONS} className="w100" light />
              <small className="mono">{tr("optional · stays on this phone")}</small>
            </div>
          )}
          {step.id === 'keep' && <KeepPanel value={{ ...keep, langs: keepLangs }} onChange={setKeep} />}
          {step.id === 'goal' && (
            <div className="ob-ruler">
              <Ruler value={settings.dailyGoal} min={5} max={120} step={5} onChange={(v) => updateSettings({ dailyGoal: v })} format={(v) => `${v} min`} label="Daily goal" />
              {isNative && (
                <div className="ob-remind">
                  <div className="grow">
                    <b>{tr("Remind me each evening")}</b>
                    <small className="mono">{settings.reminders ? 'a quiet nudge, never when you’ve done your day' : 'optional: you can change this any time'}</small>
                  </div>
                  {settings.reminders && (
                    <input type="time" className="time-field" value={settings.reminderTime} onChange={(e) => (updateSettings({ reminderTime: e.target.value || '20:30' }), setTimeout(refreshReminder, 450))} aria-label={tr("Reminder time")} />
                  )}
                  <Toggle
                    on={settings.reminders}
                    label="Remind me each evening"
                    onChange={async (v) => {
                      if (v && !(await notifyPermission(true))) return toast('Allow notifications for Frogity in Android settings');
                      updateSettings({ reminders: v });
                      setTimeout(refreshReminder, 450);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="ob-foot">
        {step.id === 'ready' ? (
          <>
            <button className="ob-cta" onClick={() => onDone('add')}>
              <Pixel name="plus" size={16} />{tr(" Add my first file")}</button>
            <button className="ob-ghost" onClick={() => onDone('guide')}>{tr("Open the short guide")}</button>
            <button className="ob-link mono" onClick={() => onDone('none')}>{tr("explore on my own")}</button>
          </>
        ) : (
          <>
            <button className="ob-cta" onClick={() => go(1)} disabled={step.id === 'voice' && !!vlang && !settings.voiceByLang?.[vlang]}>
              {step.id === 'voice' && vi < voiceLangs.length - 1 ? `${tr('Next')} · ${langLabel(voiceLangs[vi + 1])}` : step.cta} <Icon name="right" size={18} stroke={2.4} />
            </button>
            {step.id === 'name' ? (
              <button className="ob-link mono" onClick={() => { setDraft(''); go(1); }}>{tr("skip: just “reader”")}</button>
            ) : (
              // (skipping the intro still leads to what is kept on the phone and the voices: those are the reader's to decide)
              <button
                className="ob-link mono"
                onClick={() => {
                  tap('select');
                  setDir(1);
                  setI(at('keep'));
                  scroller.current?.scrollTo(0, 0);
                }}
                style={{ visibility: i < at('goal') ? 'visible' : 'hidden' }}
              >
                {tr('skip intro')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
