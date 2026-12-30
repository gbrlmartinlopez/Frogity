import { useState } from 'react';
import { aiKey, aiService, checkKey, KEY_URL, setAiKey } from '../lib/ai';
import { openExternal } from '../lib/native';
import { tr } from '../lib/i18n';
import { Icon } from '../ui/Icon';
import { toast } from '../ui/kit';

/** Settings › Froggy: it works by itself; a free key of the reader's own adds a language model for freer questions. */
export function FroggyKey() {
  const [have, setHave] = useState(aiService());
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const k = val.trim();
    if (!k) return;
    setBusy(true);
    try {
      await checkKey(k);
      setAiKey(k);
      await checkKey(k);
      setHave(aiService());
      setVal('');
      setOpen(false);
      toast(tr('Froggy now answers with AI as well'));
    } catch (e) {
      toast(tr(navigator.onLine === false ? 'No connection right now. Try again when there is one.' : (e as Error).message));
    }
    setBusy(false);
  };
  return (
    <>
      <div className="row">
        <Icon name="frog" />
        <div className="grow">
          <div className="row-label">{tr('Froggy, your reading companion')}</div>
          <div className="row-sub">{tr('Summaries, quizzes, hard words and answers, made on this phone from the text itself. Free, offline, nothing is sent.')}</div>
        </div>
      </div>
      <button className="row" style={{ width: '100%', textAlign: 'left' }} aria-expanded={open} onClick={() => (have ? (setAiKey(''), setHave('')) : setOpen((v) => !v))}>
        <Icon name="ask" />
        <div className="grow">
          <div className="row-label">{have ? `${tr('AI answers')} · ${have}` : tr('Add AI answers (optional)')}</div>
          <div className="row-sub">{have ? tr('On, with your own key. Your question and a few excerpts go to this service. Tap to remove the key.') : tr('For freer questions, with a free key of your own from Google AI Studio or Groq.')}</div>
        </div>
        <Icon name={have ? 'close' : open ? 'up' : 'right'} size={18} />
      </button>
      {open && !have && (
        <div className="froggy-key">
          <ol>
            <li>
              <button onClick={() => void openExternal(KEY_URL)}>{tr('Open Google AI Studio')}</button> {tr('and sign in.')}
            </li>
            <li>{tr('Tap “Create API key” and copy it.')}</li>
            <li>{tr('Paste it here. It stays on this phone and is never part of a backup.')}</li>
          </ol>
          <div className="froggy-key-in">
            <input className="field" type="password" autoComplete="off" spellCheck={false} placeholder={tr('your key')} aria-label={tr('AI key')} value={val} onChange={(e) => setVal(e.target.value)} />
            <button className="pill" disabled={busy || !val.trim()} onClick={() => void save()}>
              {busy ? tr('Checking…') : tr('Save')}
            </button>
          </div>
          <p className="mono">{tr('With a key, your question and a few short excerpts are sent to that service, under its own terms. Without one, nothing is.')}</p>
        </div>
      )}
    </>
  );
}
