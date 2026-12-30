import { tr } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { acceptOffer, declineOffer, langLabel, totalMb, type DlItem } from '../lib/downloads';
import { NEURAL_PREFIX, NEURAL_VOICES, isNeural } from '../lib/neural';
import { tap } from '../lib/native';
import { stopSpeaking } from '../lib/tts';
import { Sheet, Toggle, toast } from '../ui/kit';
import { VoiceChooser, VoiceHow, voicesOf } from '../ui/VoiceChooser';

/**
 * A book in a language that is not on the phone yet: its dictionary (with the words in the reader's own language) and the voice that
 * will read it — a woman's or a man's natural voice, picked from many after hearing them, or the phone's own — are offered as soon
 * as the book opens, before a word is looked up or Listen pressed. "Don't ask for this language" is remembered.
 */
export function NewLangSheet({ offer, onClose }: { offer: { lang: string; items: DlItem[] } | null; onClose: () => void }) {
  const [dictOn, setDictOn] = useState(true);
  const [voice, setVoice] = useState<string | undefined>();
  const [how, setHow] = useState(false);
  useEffect(() => {
    if (offer) {
      setDictOn(true);
      setVoice(undefined);
    }
  }, [offer]);
  if (!offer) return null;
  const close = () => {
    void stopSpeaking();
    onClose();
  };
  const name = langLabel(offer.lang);
  const dicts = offer.items.filter((x) => x.kind === 'dict');
  const asksVoice = offer.items.some((x) => x.kind === 'voice') && voicesOf(offer.lang).length > 0;
  const nv = voice && isNeural(voice) ? NEURAL_VOICES.find((v) => NEURAL_PREFIX + v.id === voice) : undefined;
  // (the offer's own voice counts the speech engine when it is not on the phone yet: so does the one chosen)
  const offered = offer.items.find((x) => x.kind === 'voice');
  const engine = offered && !offered.have ? Math.max(0, offered.mb - (NEURAL_VOICES.find((v) => v.id === offered.id)?.mb ?? offered.mb)) : 0;
  const picked: DlItem[] = [...(dictOn ? dicts : []), ...(nv ? [{ kind: 'voice' as const, id: nv.id, lang: offer.lang, label: nv.label, mb: nv.mb + engine, have: false }] : [])];
  const ready = !asksVoice || !!voice;
  const get = async () => {
    tap('select');
    close();
    toast(`${tr('Getting')} ${name} ${tr('ready in the background')}`);
    await acceptOffer(offer.lang, picked, voice).catch((e) => console.warn('language download failed', e));
  };
  return (
    <Sheet open onClose={close} title={`${tr('This book is in')} ${name}`}>
      <div className="sheet-body newlang vpref">
        <p className="muted" style={{ marginTop: 0 }}>{tr('Keep what it needs on the phone, so words are explained and the book is read aloud well, offline.')}</p>
        {dicts.length > 0 && (
          <div className="newlang-row">
            <div className="grow">
              <b>{tr('Dictionary')}</b>
              <small className="mono">
                {dicts.map((d) => d.label).join(' · ')} · {totalMb(dicts)} MB
              </small>
            </div>
            <Toggle on={dictOn} label="Dictionary" onChange={setDictOn} />
          </div>
        )}
        {asksVoice && (
          <>
            <div className="vpref-h mono">
              {tr('the voice that reads it')}{' '}
              <button className="linkish" onClick={() => setHow((h) => !h)} aria-expanded={how}>
                {how ? tr('Less') : tr('How voices work')}
              </button>
            </div>
            {how && <VoiceHow />}
            <VoiceChooser lang={offer.lang} value={voice} onChange={setVoice} />
          </>
        )}
        <div className="vc-confirm">
          <button className="pill" disabled={!ready || (!picked.length && !voice)} onClick={() => void get()}>
            {picked.length ? `${tr('Download')} · ${totalMb(picked)} MB` : tr('Keep this choice')}
          </button>
          <button className="pill ghost" onClick={close}>
            {tr('Not now')}
          </button>
        </div>
        <button
          className="ob-link mono newlang-never"
          onClick={() => {
            void declineOffer(offer.lang);
            close();
          }}
        >
          {tr('Don’t ask for')} {name}
        </button>
      </div>
    </Sheet>
  );
}
