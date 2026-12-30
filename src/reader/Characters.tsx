import { bareQuote } from './character';
import { tr } from '../lib/i18n';
import { useEffect, useState } from 'react';
import * as db from '../lib/db';
import { NAME_PALETTE, colourFor, type CharEntry, type NameColours } from '../lib/characters';
import { openExternal, tap } from '../lib/native';
import { reportAiMail } from '../lib/ai';
import { Icon } from '../ui/Icon';
import { PixelLoader, Toggle } from '../ui/kit';

const sumKey = (docId: string, name: string) => `charsum:${docId}:${name}`;

/**
 * Everyone in a book so far, each with what the book says about them: how often they come up, the other names they go by, what
 * they are like, who they are with, where they first appeared and were last seen, and (if wanted) Froggy's few lines. Each name
 * can be given a colour in the text, or all of them at once. Used in the book's ⋯ menu and on the book's page in Saved.
 */
export function CharacterList({
  docId,
  list,
  busy,
  colours,
  onColours,
  summary,
  aiOk,
  note,
}: {
  docId: string;
  list: CharEntry[] | null;
  busy?: boolean;
  colours: NameColours;
  onColours: (c: NameColours) => void;
  /** Froggy's few lines on someone (only inside the book, where its text is at hand) */
  summary?: (c: CharEntry) => Promise<string>;
  aiOk?: boolean;
  note?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [sums, setSums] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<string | null>(null);
  // Froggy's lines from before (kept with the book)
  useEffect(() => {
    if (!list?.length) return;
    let live = true;
    void Promise.all(list.map(async (c) => [c.name, await db.get<string>('kv', sumKey(docId, c.name)).catch(() => undefined)] as const)).then((r) => {
      if (live) setSums(Object.fromEntries(r.filter(([, v]) => !!v)) as Record<string, string>);
    });
    return () => {
      live = false;
    };
  }, [docId, list]);
  const ask = async (c: CharEntry) => {
    if (!summary) return;
    setAsking(c.name);
    try {
      const t = await summary(c);
      setSums((s) => ({ ...s, [c.name]: t }));
      await db.put('kv', sumKey(docId, c.name), t);
    } catch (e) {
      setSums((s) => ({ ...s, [c.name]: `⚠ ${(e as Error).message}` }));
    }
    setAsking(null);
  };

  if (!list) return <div style={{ padding: '18px 0' }}>{busy ? <PixelLoader size={4} label="finding the characters" /> : null}</div>;
  if (!list.length)
    return (
      <p className="muted chars-empty">
        {note ?? tr('No characters yet, as far as you have read. They appear here as the story introduces them.')}
      </p>
    );
  const setOne = (name: string, col: string) => onColours({ ...colours, by: { ...colours.by, [name]: col } });
  return (
    <div className="chars">
      <div className="chars-all">
        <div className="grow">
          <b>{tr('Colour every name in the text')}</b>
          <small className="mono">{tr('or tap a dot to colour one character')}</small>
        </div>
        <Toggle on={!!colours.all} label="Colour every name" onChange={(v) => onColours({ all: v, by: v ? colours.by : Object.fromEntries(Object.entries(colours.by).filter(([, c]) => c)) })} />
      </div>
      {note && <p className="mono chars-note">{note}</p>}
      {list.map((c) => {
        const col = colourFor(colours, list, c.name);
        const isOpen = open === c.name;
        return (
          <div key={c.name} className={`char-row${isOpen ? ' open' : ''}`} style={col ? { ['--nm' as string]: col } : undefined}>
            <div className="char-head">
              <button className={`char-dot${col ? ' on' : ''}`} aria-label={`${tr('Colour for')} ${c.name}`} onClick={() => (tap('select'), setPick(pick === c.name ? null : c.name))} />
              <button className="char-face" onClick={() => (tap('select'), setOpen(isOpen ? null : c.name))} aria-expanded={isOpen}>
                <span className="char-name">{c.name}</span>
                <span className="char-n mono">{c.count}×</span>
                <Icon name={isOpen ? 'up' : 'down'} size={16} />
              </button>
            </div>
            {pick === c.name && (
              <div className="char-palette" role="radiogroup" aria-label={`${tr('Colour for')} ${c.name}`}>
                <button className={`none${!col ? ' on' : ''}`} aria-label={tr('No colour')} onClick={() => (setOne(c.name, ''), setPick(null))}>
                  <Icon name="close" size={14} />
                </button>
                {NAME_PALETTE.map((p) => (
                  <button key={p} className={col === p ? 'on' : ''} style={{ background: p }} aria-label={p} onClick={() => (tap('select'), setOne(c.name, p), setPick(null))} />
                ))}
              </div>
            )}
            {!!c.aka.length && (
              <div className="char-aka">
                <small className="mono">{tr('also')}</small> {c.aka.join(' · ')}
              </div>
            )}
            {(!!c.traits.length || !!c.with.length) && (
              <div className="char-traits">
                {c.traits.map((t) => (
                  <span key={t} className="char-trait">
                    {t}
                  </span>
                ))}
                {!!c.with.length && (
                  <span className="char-with mono">
                    {tr('often with')} {c.with.join(', ')}
                  </span>
                )}
              </div>
            )}
            {sums[c.name] && <p className="char-sum">{sums[c.name]}</p>}
            {sums[c.name] && isOpen && (
              <button className="ai-report mono" onClick={() => void openExternal(reportAiMail(`Who is ${c.name}?`, sums[c.name]))}>
                {tr('AI summary · report a problem')}
              </button>
            )}
            {isOpen && (
              <div className="char-more">
                {!sums[c.name] && summary && aiOk && (
                  <button className="lk-book-ask" disabled={asking === c.name} onClick={() => void ask(c)}>
                    {asking === c.name ? (
                      <PixelLoader size={4} label="reading the passages" />
                    ) : (
                      <>
                        <b>{tr('Who is this? Ask Froggy')}</b>
                        <small className="mono">{tr('AI, with your key · only the sentences you have already read are sent')}</small>
                      </>
                    )}
                  </button>
                )}
                {c.first && (
                  <div className="lk-book-q">
                    <small className="mono">{tr('first appears')}</small>
                    <q>{bareQuote(c.first)}</q>
                  </div>
                )}
                {c.recent && c.recent !== c.first && (
                  <div className="lk-book-q">
                    <small className="mono">{tr('most recently')}</small>
                    <q>{bareQuote(c.recent)}</q>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
