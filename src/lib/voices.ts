// The reading language, and the natural voices that go with it. Each language has its own voice, chosen once (asked the
// first time a book in that language is listened to, changeable in Settings). A natural voice is downloaded in the
// background and loaded as soon as a book in its language opens, so Listen starts in it straight away; until it is ready,
// or if it cannot run on the phone, the phone's own voice reads.
import { NEURAL_PREFIX, NEURAL_VOICES, VOICE_LANGS, neuralDownload, neuralDownloading, neuralId, neuralStored, neuralSupported, recommendedFor, isNeural, sharedEngine, type NeuralVoice } from './neural';
import { getState, updateSettings } from './store';
import { detectLanguage } from './tts';
import { reportJob } from './scan';
import * as db from './db';

export const LANGS: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'other', label: 'Another language' },
];

/** The language the phone is set to, as one of ours. */
export function detectLang(): string {
  const l = (navigator.languages?.[0] ?? navigator.language ?? 'en').slice(0, 2).toLowerCase();
  return LANGS.some((x) => x.code === l) ? l : 'other';
}

/** The natural voice for a language, with the accent of the phone's locale where there is a choice. */
export function naturalVoiceFor(lang: string): NeuralVoice | undefined {
  const loc = (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase();
  const pick = (id: string) => NEURAL_VOICES.find((v) => v.id === id);
  if (lang === 'en') return /^en-(gb|au|nz|ie|in|za)/.test(loc) ? pick('en_GB-alba-medium') : pick('en_US-hfc_female-medium');
  return recommendedFor(lang);
}

export const LANG_CODES: Record<string, string> = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-PT' };

/** The language a book is read in: the one set for it in Listen, otherwise the one its text is written in. */
export function bookLang(docId: string, text: () => string): string {
  let forced: string | null = null;
  try {
    forced = localStorage.getItem('lang:' + docId);
  } catch {
    /* private mode */
  }
  return forced && forced !== 'auto' ? LANG_CODES[forced] ?? forced : detectLanguage(text()).lang;
}

/** Languages that have natural voices (the ones a preferred voice is asked for). */
export const hasNaturalVoices = (lang: string) => neuralSupported() && VOICE_LANGS.some((l) => l.code === lang);

/** The voice chosen for a language, if one was. */
export const voicePref = (lang: string): string | undefined => getState().settings.voiceByLang?.[lang];

/**
 * Remembers the voice for a language; a natural voice that is not on the phone yet starts downloading in the background.
 * `load` also loads it now (chosen for the book that is open); otherwise it is loaded when a book in its language opens.
 */
export async function setVoicePref(lang: string, voice: string, load = true) {
  await updateSettings({ voiceByLang: { ...getState().settings.voiceByLang, [lang]: voice } });
  if (isNeural(voice)) void prepareVoice(neuralId(voice), load);
}

/**
 * A natural voice made ready in the background: downloaded if needed (shown with the other background work), then loaded,
 * so the next Listen starts in it. Resolves true when the voice is loaded. Safe to call again while it is under way.
 */
export async function prepareVoice(id: string, load = true): Promise<boolean> {
  if (!neuralSupported()) return false;
  try {
    if (!(await neuralStored()).includes(id)) {
      const label = NEURAL_VOICES.find((v) => v.id === id)?.label ?? id;
      const jobId = 'voice:' + id;
      reportJob(jobId, `Reading voice · ${label}`, 'voice', 0, 100);
      try {
        await neuralDownload(id, (f) => reportJob(jobId, `Reading voice · ${label}`, 'voice', Math.round(f * 100), 100));
      } finally {
        reportJob(jobId, '', 'voice', 1, 1, true);
      }
      window.dispatchEvent(new CustomEvent('frogity:voice', { detail: { id } }));
    }
    if (!load) return true;
    await sharedEngine.init(id);
    window.dispatchEvent(new CustomEvent('frogity:voice-ready', { detail: { id } }));
    return true;
  } catch (e) {
    console.warn('voice not ready', e);
    return false;
  }
}

/** A book opened: its language's natural voice is loaded now (or its interrupted download carries on), ready for Listen. */
export function warmVoiceFor(lang: string) {
  if (!neuralSupported()) return;
  const pref = voicePref(lang);
  if (isNeural(pref)) {
    const id = neuralId(pref);
    if (!sharedEngine.isReady(id) && !neuralDownloading(id)) void prepareVoice(id);
    return;
  }
  if (pref) return; // the phone's own voice was chosen
  // nothing chosen yet, but a natural voice of the language is on the phone: Listen will use it, so it is loaded too
  void neuralStored().then((have) => {
    const v = NEURAL_VOICES.filter((x) => x.lang.slice(0, 2) === lang && have.includes(x.id)).sort((a, b) => Number(!!b.rec) - Number(!!a.rec))[0];
    if (v && !sharedEngine.isReady(v.id)) void prepareVoice(v.id);
  }, () => {});
}
