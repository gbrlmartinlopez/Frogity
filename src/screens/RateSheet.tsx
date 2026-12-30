import { tr } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Sheet, toast } from '../ui/kit';
import { APP_VERSION, SUPPORT_EMAIL } from '../lib/config';
import * as db from '../lib/db';
import { grantFreeze } from '../lib/store';
import { openExternal, tap } from '../lib/native';
import { Art } from '../ui/Art';

/**
 * Feedback by email, from Settings (and once by itself where there is no Play card). The stars are only a mood check: the first
 * message wins a freeze day, never a rating on Google Play, which Play's policy doesn't allow; nor does it lead there.
 */
export function RateSheet({ open, onClose, streak }: { open: boolean; onClose: (sent: boolean) => void; streak: number }) {
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState('');
  const [first, setFirst] = useState(false);
  useEffect(() => {
    if (open) {
      setStars(0);
      setNote('');
      void db.get<{ done?: boolean }>('kv', 'rate').then((r) => setFirst(!r?.done), () => {});
    }
  }, [open]);

  const send = () => {
    const body = `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)} (${stars}/5)\n\n${note.trim()}\n\n-\nFrogity ${APP_VERSION} · ${streak}-day streak`;
    openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Frogity feedback')}&body=${encodeURIComponent(body)}`);
    tap('medium');
    if (first) {
      grantFreeze(1);
      toast('Thank you, you won a freeze day', 'award');
    } else toast('Thank you, that helps');
    onClose(true);
  };

  return (
    <Sheet open={open} onClose={() => onClose(false)} title={streak >= 3 ? `${streak} days in a row` : tr('Your thoughts')}>
      <div className="sheet-body rate">
        <Art name={stars === 0 ? 'froggy:happy' : stars >= 4 ? 'froggy:bigSmile' : 'froggy:worried'} />
        <p className="rate-lead">{tr("Enjoying Frogity so far?")}</p>
        <div className="rate-stars" role="radiogroup" aria-label={tr("Your rating")}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={stars === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              className={n <= stars ? 'on' : ''}
              onClick={() => {
                setStars(n);
                tap('select');
              }}
            >{tr("★")}</button>
          ))}
        </div>
        {stars > 0 && (
          <>
            <p className="rate-sub">{stars >= 4 ? 'Lovely. What do you like most?' : 'Sorry about that. What would make it better?'}</p>
            <textarea className="field rate-note" rows={3} placeholder={tr("A line is plenty (optional)")} value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="action rate-send" onClick={send}>{tr(first ? 'Send feedback, win a freeze day' : 'Send feedback')}</button>
          </>
        )}
        <button className="rate-later" onClick={() => onClose(false)}>{tr("Not now")}</button>
      </div>
    </Sheet>
  );
}
