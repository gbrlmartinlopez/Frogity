import policy from '../../PRIVACY.md?raw';
import { useMemo } from 'react';
import { renderRich } from '../lib/formats/flow';
import { PRIVACY_URL } from '../lib/config';
import { openExternal } from '../lib/native';
import { tr } from '../lib/i18n';
import { Sheet } from './kit';

/** The privacy policy, inside the app: the same text as on the site, and it opens without a connection. */
export function PrivacySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const html = useMemo(() => (open ? renderRich(policy.replace(/^# .*\n+/, '').replace(/^\|(?:.*)\|$\n^\|[-| ]+\|$\n((?:^\|.*\|$\n?)+)/gm, (_m, rows: string) => rows.trim().split('\n').map((r) => {
    // a table of three columns does not fit a phone: each row is a short entry instead
    const [what, sent, to] = r.split('|').slice(1, -1).map((x) => x.trim());
    return `**${what}**\n- ${sent}\n- *To:* ${to}\n`;
  }).join('\n') + '\n')) : ''), [open]);
  return (
    <Sheet open={open} onClose={onClose} title={tr('Privacy policy')} className="over">
      <div className="sheet-body about privacy">
        <div lang="en" className="no-i18n" dangerouslySetInnerHTML={{ __html: html }} />
        <div style={{ textAlign: 'center', padding: '8px 0 18px' }}>
          <button className="pill sm ghost" onClick={() => void openExternal(PRIVACY_URL)}>{tr('Open on the web')}</button>
        </div>
      </div>
    </Sheet>
  );
}
