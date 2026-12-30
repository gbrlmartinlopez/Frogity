import { getLang, tr } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NEURAL_PREFIX, NEURAL_VOICES, TIER_INFO, isNeural, neuralRemove, neuralStored, neuralSupported, sampleUrl, type NeuralVoice } from '../lib/neural';
import { LANG_NAME, listVoices, speak, stopSpeaking, type Voice } from '../lib/tts';
import { useRunningJobs } from '../lib/scan';
import { tap } from '../lib/native';
import { Icon } from './Icon';
import { toast } from './kit';

/** what the phone's voice says when ▶ is tapped */
const SAMPLE: Record<string, string> = {
  en: 'This is how your books will sound.',
  es: 'Así sonarán tus libros.',
  fr: 'Voici comment vos livres vont sonner.',
  de: 'So werden deine Bücher klingen.',
  it: 'Ecco come suoneranno i tuoi libri.',
  pt: 'É assim que os teus livros vão soar.',
};
/** a phone voice's names of a language, each once and each with a name of its own. Android gives every voice of a country the same
 * name ("Spanish Spain"), and lists most of them twice (on the phone and online): the copy on the phone is kept, and the voices of a
 * country are numbered. */
export function phoneVoices(all: Voice[], lang: string): (Voice & { title: string })[] {
  const mine = all.filter((v) => v.lang.toLowerCase().slice(0, 2) === lang && !/-language$/i.test(v.id)).sort((a, b) => b.score - a.score);
  const seen = new Map<string, Voice>();
  for (const v of mine) {
    const key = v.id.toLowerCase().replace(/[-_](local|network)$/, '');
    const had = seen.get(key);
    if (!had || (/network$/i.test(had.id) && /local$/i.test(v.id))) seen.set(key, v);
  }
  const place = (l: string) => {
    const r = l.split(/[-_]/).find((x, i) => i > 0 && /^([a-z]{2}|\d{3})$/i.test(x));
    try {
      return r ? new Intl.DisplayNames([getLang()], { type: 'region' }).of(r.toUpperCase()) ?? r : LANG_NAME[lang] ?? l;
    } catch {
      return r ?? l;
    }
  };
  const list = [...seen.values()].slice(0, 14).map((v) => ({ v, own: v.name.replace(/^(Google|Microsoft)\s*/, '').replace(/\s+(Desktop|Mobile)\b.*$/i, '').trim(), where: place(v.lang) }));
  const n = new Map<string, number>();
  const names = new Map<string, number>();
  list.forEach((x) => names.set(x.own, (names.get(x.own) ?? 0) + 1));
  return list.map(({ v, own, where }) => {
    // a real name ("Mónica") is kept; the country's name, or a name several voices share, becomes "Spain · voice 2"
    const real = own && names.get(own) === 1 && !/^[a-z]{2,3}[-_][a-z]{2}/i.test(own) && !/#|\b(female|male)_\d/i.test(own) && !isPlaceName(v);
    if (real) return { ...v, title: own };
    n.set(where, (n.get(where) ?? 0) + 1);
    return { ...v, title: `${where} · ${tr('voice')} ${n.get(where)}` };
  });
}
/** on the phone, `name` is always the language and the country, never the voice's own name */
const isPlaceName = (v: Voice) => v.index !== undefined;

type Kind = 'f' | 'm' | 'phone';

/** The natural voices of a language, of one kind: the recommended one first, then by accent (native accents before others), standard before HD. */
export function voicesOf(lang: string, g?: 'f' | 'm'): NeuralVoice[] {
  if (!neuralSupported()) return [];
  return NEURAL_VOICES.filter((v) => v.lang.slice(0, 2) === lang && (!g || v.g === g)).sort(
    (a, b) => Number(!!b.rec) - Number(!!a.rec) || Number(/accent/i.test(a.note)) - Number(/accent/i.test(b.note)) || a.note.localeCompare(b.note) || Number(a.tier === 'hd') - Number(b.tier === 'hd') || a.label.localeCompare(b.label, undefined, { numeric: true }),
  );
}
/** the voice offered first for a woman's or a man's voice */
export const firstOf = (lang: string, g: 'f' | 'm') => voicesOf(lang, g)[0];

/** How reading voices work, in four short lines. */
export function VoiceHow() {
  return (
    <ul className="vc-how">
      <li>{tr('A natural voice sounds like a person reading. It is made on your phone, so it reads offline, free, with no account.')}</li>
      <li>{tr('It downloads once (60–140 MB, best on Wi‑Fi), in the background. It reads by itself as soon as it is on the phone.')}</li>
      <li>{tr('The phone’s own voice needs no download and starts at once, but sounds flatter.')}</li>
      <li>{tr('Tap ▶ to hear any voice first. You can change it any time in Settings › Voice for each language.')}</li>
    </ul>
  );
}

/**
 * The voice that reads a language: first a woman's voice, a man's voice or the phone's own, then which one, out of many, each with a
 * sample to hear before choosing. Used in the welcome, for a book in a new language, in Listen and in Settings.
 */
export function VoiceChooser({ lang, value, onChange, manage = false }: { lang: string; value?: string; onChange: (voice: string) => void; manage?: boolean }) {
  const current = value && isNeural(value) ? NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === value) : undefined;
  const natural = voicesOf(lang).length > 0;
  const [kind, setKind] = useState<Kind | null>(current ? current.g : value ? 'phone' : natural ? null : 'phone');
  useEffect(() => {
    setKind(current ? current.g : value ? 'phone' : natural ? null : 'phone');
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const [playing, setPlaying] = useState<string | null>(null);
  const [phone, setPhone] = useState<Voice[]>([]);
  const [stored, setStored] = useState<string[]>([]);
  const jobs = useRunningJobs();
  const audio = useRef<HTMLAudioElement | null>(null);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    if (playing?.startsWith('p:')) void stopSpeaking();
    setPlaying(null);
  };
  useEffect(() => {
    void listVoices().then(setPhone);
    void neuralStored().then(setStored);
    const got = () => void neuralStored().then(setStored);
    window.addEventListener('frogity:voice', got);
    return () => {
      window.removeEventListener('frogity:voice', got);
      audio.current?.pause();
    };
  }, []);

  const hearNatural = (v: NeuralVoice) => {
    if (playing === 'n:' + v.id) return stop();
    stop();
    const a = new Audio(sampleUrl(v.id));
    audio.current = a;
    setPlaying('n:' + v.id);
    a.onended = () => setPlaying(null);
    a.onerror = () => {
      setPlaying(null);
      toast(tr('Samples need an internet connection'));
    };
    a.play().catch(() => setPlaying(null));
  };
  const hearPhone = async (id: string, vlang: string) => {
    if (playing === 'p:' + id) return stop();
    stop();
    setPlaying('p:' + id);
    await speak(SAMPLE[lang] ?? SAMPLE.en, { rate: 1, pitch: 1, voice: id === 'phone' ? undefined : id, lang: vlang });
    setPlaying((p) => (p === 'p:' + id ? null : p));
  };
  const pickKind = (k: Kind) => {
    tap('select');
    stop();
    setKind(k);
    // the first voice of that kind is chosen straight away (hear the others and change it with one tap)
    if (k === 'phone') {
      if (!value || isNeural(value)) onChange('phone');
    } else if (current?.g !== k) {
      const v = firstOf(lang, k);
      if (v) onChange(NEURAL_PREFIX + v.id);
    }
  };
  const pick = (voice: string) => {
    tap('select');
    onChange(voice);
  };

  const women = voicesOf(lang, 'f');
  const men = voicesOf(lang, 'm');
  const list = kind === 'f' ? women : kind === 'm' ? men : [];
  const mine = useMemo(() => phoneVoices(phone, lang), [phone, lang]);

  const tiles = (
    <div className="vc-kinds" role="radiogroup" aria-label={tr('Kind of voice')}>
      {women.length > 0 && (
        <button type="button" role="radio" aria-checked={kind === 'f'} className={kind === 'f' ? 'on' : ''} onClick={() => pickKind('f')}>
          <b>{tr('A woman’s voice')}</b>
          <small className="mono">
            {women.length} {tr('natural voices')}
          </small>
        </button>
      )}
      {men.length > 0 && (
        <button type="button" role="radio" aria-checked={kind === 'm'} className={kind === 'm' ? 'on' : ''} onClick={() => pickKind('m')}>
          <b>{tr('A man’s voice')}</b>
          <small className="mono">
            {men.length} {tr('natural voices')}
          </small>
        </button>
      )}
      <button type="button" role="radio" aria-checked={kind === 'phone'} className={kind === 'phone' ? 'on' : ''} onClick={() => pickKind('phone')}>
        <b>{tr('The phone’s voice')}</b>
        <small className="mono">{tr('no download')}</small>
      </button>
    </div>
  );

  // natural voices, under their accent
  let lastNote = '';
  return (
    <div className="vc">
      {tiles}
      {kind && kind !== 'phone' && (
        <div className="vc-list actions" role="radiogroup" aria-label={kind === 'f' ? tr('Women’s voices') : tr('Men’s voices')}>
          {list.map((v) => {
            const id = NEURAL_PREFIX + v.id;
            const on = value === id;
            const job = jobs.find((j) => j.id === 'voice:' + v.id);
            const have = stored.includes(v.id);
            const head = v.note !== lastNote && !v.rec ? v.note : '';
            if (!v.rec) lastNote = v.note;
            return (
              <div key={v.id}>
                {head && <div className="vpref-h mono">{head}</div>}
                <div className="voice-row">
                  <button className="vplay" aria-label={`${tr('Hear')} ${v.label}`} onClick={() => hearNatural(v)}>
                    <Icon name={playing === 'n:' + v.id ? 'pause' : 'play'} size={16} />
                  </button>
                  <button role="radio" aria-checked={on} className={`action${on ? ' on' : ''}`} onClick={() => pick(id)}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block' }}>
                        {v.label}
                        {v.rec && <b className="vtag">{tr('for you')}</b>}
                      </span>
                      <small className="muted mono" style={{ fontSize: 10.5 }}>
                        {v.note} · {TIER_INFO[v.tier].label} · {job ? `${tr('downloading')} ${Math.round((job.progress ?? 0) * 100)}%` : have ? tr('on this phone') : `${v.mb} MB`}
                      </small>
                    </span>
                    {on && <Icon name="check" />}
                  </button>
                  {manage && have && !on && (
                    <button
                      className="chip"
                      aria-label={`${tr('Remove')} ${v.label}`}
                      onClick={async () => {
                        await neuralRemove(v.id).catch(() => {});
                        setStored(await neuralStored());
                      }}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {kind === 'phone' && (
        <div className="vc-list actions" role="radiogroup" aria-label={tr('this phone’s voices')}>
          <div className="voice-row">
            <button className="vplay" aria-label={tr('Hear the phone’s voice')} onClick={() => void hearPhone('phone', lang)}>
              <Icon name={playing === 'p:phone' ? 'pause' : 'play'} size={16} />
            </button>
            <button role="radio" aria-checked={value === 'phone'} className={`action${value === 'phone' ? ' on' : ''}`} onClick={() => pick('phone')}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block' }}>{tr('Automatic')}</span>
                <small className="muted mono" style={{ fontSize: 10.5 }}>
                  {tr('the phone’s best voice for this language')} · {tr('instant')}
                </small>
              </span>
              {value === 'phone' && <Icon name="check" />}
            </button>
          </div>
          {mine.map((v) => (
            <div key={v.id} className="voice-row">
              <button className="vplay" aria-label={`${tr('Hear')} ${v.title}`} onClick={() => void hearPhone(v.id, v.lang)}>
                <Icon name={playing === 'p:' + v.id ? 'pause' : 'play'} size={16} />
              </button>
              <button role="radio" aria-checked={value === v.id} className={`action${value === v.id ? ' on' : ''}`} onClick={() => pick(v.id)}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.title}</span>
                  <small className="muted mono" style={{ fontSize: 10.5 }}>
                    {v.lang}
                    {/network$/i.test(v.id) ? ` · ${tr('needs a connection')}` : ''}
                  </small>
                </span>
                {value === v.id && <Icon name="check" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
