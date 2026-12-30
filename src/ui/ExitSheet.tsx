import { useEffect, useState } from 'react';
import { EXIT_EVENT, leaveApp } from '../lib/native';
import { getState, updateSettings } from '../lib/store';
import { tr } from '../lib/i18n';
import { Sheet, Toggle } from './kit';

/** Back on the main screen: asks before leaving, unless the reader said not to (here or in Settings). */
export function ExitSheet() {
  const [open, setOpen] = useState(false);
  const [never, setNever] = useState(false);
  useEffect(() => {
    const f = () => {
      if (getState().settings.askExit === false) return leaveApp();
      setNever(false);
      setOpen(true);
    };
    window.addEventListener(EXIT_EVENT, f);
    return () => window.removeEventListener(EXIT_EVENT, f);
  }, []);
  const leave = () => {
    if (never) void updateSettings({ askExit: false });
    setOpen(false);
    leaveApp();
  };
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title={tr('Leave Frogity?')} className="over">
      <div className="sheet-body exit-ask">
        <p>{tr('Your place is saved. Downloads and read-aloud go on in the background.')}</p>
        <div className="row">
          <div className="grow">
            <div className="row-label">{tr('Don’t ask again')}</div>
          </div>
          <Toggle on={never} onChange={setNever} label="Don’t ask again" />
        </div>
        <div className="exit-acts">
          <button className="pill ghost" onClick={leave}>{tr('Leave')}</button>
          <button className="pill" onClick={() => setOpen(false)}>{tr('Stay')}</button>
        </div>
      </div>
    </Sheet>
  );
}
