import { tr } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as db from '../lib/db';
import { aiKey, aiService, ask, reportAiMail, type Msg } from '../lib/ai';
import { line, type Mood } from '../lib/froggy';
import { Icon } from '../ui/Icon';
import { Froggy } from '../ui/Froggy';
import { PixelLoader, Sheet, toast } from '../ui/kit';
import { openExternal, shareText } from '../lib/native';
import { renderRich } from '../lib/formats/flow';

/** What Froggy can do with a book, one tap each. The label is what is shown; the question is what is asked. */
const BOOK_CHIPS: { label: string; q: string }[] = [
  { label: 'Summarise this', q: 'Summarise this document.' },
  { label: 'Key ideas', q: 'What are the key ideas? Give them as a short list.' },
  { label: 'Explain it simply', q: 'Explain this document simply, as if to a curious twelve-year-old.' },
  { label: 'Quiz me', q: 'Quiz me: ask me three questions about what I have been reading, one at a time. Start with the first.' },
  { label: 'Flashcards', q: 'Make eight flashcards from the main ideas. Format each as "Q: … / A: …" on two lines.' },
  { label: 'The argument', q: 'What is the central argument or story, and how is it built, step by step?' },
  { label: 'Push back', q: 'What are the strongest objections or counter-arguments to what this document says?' },
  { label: 'Hard words', q: 'Which words or terms here are hard or technical? Define each in a few words.' },
  { label: 'Think about', q: 'Give me three questions worth thinking about after reading this.' },
];
const SELECTION_CHIPS: { label: string; q: string }[] = [
  { label: 'Explain this', q: 'Explain this passage.' },
  { label: 'Say it simply', q: 'Say this passage in simpler words.' },
  { label: 'Translate', q: 'Translate this passage into English (or, if it is already English, into Spanish).' },
  { label: 'Why it matters', q: 'Why does this passage matter in the context of the whole document?' },
  { label: 'Hard words', q: 'Define the hard or technical words in this passage.' },
];

interface Saved {
  msgs: Msg[];
  at: number;
}

/**
 * Froggy: the reading companion. It remembers the conversation for each book (on the phone), comes with one-tap things to
 * ask, and its face follows what it is doing — thinking while it works, pleased when it answers, worried when something
 * goes wrong. Its answers are made on the phone from the text, or by a model when the reader has given it a key.
 */
export function AskSheet({
  open,
  onClose,
  title,
  docId,
  lang,
  getText,
  selection,
  chips: given,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  docId: string;
  lang?: string;
  getText: () => Promise<string>;
  selection?: string;
  /** what to offer as one-tap questions (the default is for a book) */
  chips?: { label: string; q: string }[];
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood>('neutral');
  const [talk, setTalk] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(t);
  }, [busy]);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const sel = useRef<string | undefined>(undefined);
  const loaded = useRef(false);
  const seed = useRef(String(Date.now()));

  useEffect(() => {
    if (!open) return;
    sel.current = selection;
    if (!loaded.current) {
      loaded.current = true;
      db.get<Saved>('kv', `froggy:${docId}`).then((s) => s?.msgs?.length && Date.now() - s.at < 30 * 864e5 && setMsgs(s.msgs));
    }
  }, [open, selection, docId]);
  useEffect(() => {
    const box = end.current?.parentElement;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [msgs, busy]);
  useEffect(() => () => abort.current?.abort(), []);
  // the conversation is kept for the next visit (never more than the last twelve turns)
  useEffect(() => {
    if (!loaded.current) return;
    if (msgs.length) db.put('kv', `froggy:${docId}`, { msgs: msgs.slice(-12), at: Date.now() } satisfies Saved).catch(() => {});
    else db.del('kv', `froggy:${docId}`).catch(() => {});
  }, [msgs, docId]);

  const send = async (q: string, retry = false) => {
    const question = q.trim();
    if (!question || busy) return;
    setInput('');
    setErr(null);
    const history = retry ? msgs.slice(0, -1) : msgs;
    setMsgs([...history, { role: 'user', content: question }]);
    setBusy(true);
    setMood('dizzy');
    abort.current = new AbortController();
    try {
      // (the thinking face is seen for a moment, also when the answer is there at once)
      const [text] = await Promise.all([getText(), new Promise((r) => setTimeout(r, 350))]);
      const r = await ask({ title, docId, text, question, history, selection: sel.current, lang, signal: abort.current.signal });
      setMsgs((m) => [...m, { role: 'assistant', content: r.text, sources: r.sources, here: r.here, note: r.note, quiz: r.quiz }]);
      setMood(r.text.length > 500 ? 'smug' : 'happy');
      setTalk(true);
      setTimeout(() => setTalk(false), Math.min(2600, 600 + r.text.length * 8));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setErr((e as Error).message || 'Something went wrong.');
        setMood('worried');
      }
    } finally {
      setBusy(false);
      sel.current = undefined;
    }
  };

  const chips = useMemo(() => (sel.current ? SELECTION_CHIPS : given ?? BOOK_CHIPS), [open, selection, given]); // eslint-disable-line react-hooks/exhaustive-deps
  const face: Mood = busy ? 'dizzy' : mood === 'neutral' && !msgs.length ? 'wink' : mood;

  return (
    <Sheet open={open} onClose={onClose} className="ask">
      <div className="ask-body">
        <>
            <div className="ask-head">
              <Froggy mood={face} talk={talk} size="sm" />
              <div className="ask-who">
                <b>{tr("Froggy")}</b>
                <span className="mono">{busy ? line('thinking', seed.current + msgs.length) : sel.current ? tr('about your selection') : title.length > 30 ? title.slice(0, 30) + '…' : title}</span>
              </div>
              {!!msgs.length && (
                <button
                  className="ask-new mono"
                  onClick={() => {
                    abort.current?.abort();
                    setMsgs([]);
                    setErr(null);
                    setMood('wink');
                  }}
                >{tr("new chat")}</button>
              )}
            </div>
            <div className="ask-scroll">
              {!msgs.length && (
                <div className="ask-empty">
                  <p className="ask-hello">{line('hello', seed.current)}</p>
                  {sel.current && <blockquote>{sel.current.slice(0, 220)}</blockquote>}
                  <div className="ask-chips">
                    {chips.map((c) => (
                      <button key={c.label} onClick={() => send(c.q)}>
                        {tr(c.label)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {msgs.map((m, i) =>
                m.role === 'assistant' ? (
                  <div key={i} className="ask-wrap">
                    <div className="ask-msg assistant rich" dangerouslySetInnerHTML={{ __html: renderRich(m.content, true) }} />
                    {!!m.sources?.length && <details className="answer-sources"><summary>{tr('Source excerpts used')}</summary>{m.sources.map((source, n) => <blockquote key={n}><b>[{n+1}]</b> {source}<button className="pill sm ghost" onClick={() => { window.dispatchEvent(new CustomEvent('frogity:passage', { detail: source.slice(0,60) })); onClose(); }}>{tr('Find passage')}</button></blockquote>)}</details>}
                    {m.note && <p className="ask-note mono">{tr(m.note)}</p>}
                    <div className="ask-acts">
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(m.content);
                          toast('Copied');
                        }}
                      >{tr("Copy")}</button>
                      <button onClick={() => shareText(`${m.content}\n\n- Froggy, reading “${title}”`)}>{tr("Share")}</button>
                      <button className="ask-report" onClick={() => openExternal(reportAiMail(msgs[i - 1]?.content ?? '', m.content))}>{tr("Report")}</button>
                    </div>
                  </div>
                ) : (
                  <div key={i} className={`ask-msg ${m.role}`}>
                    {m.content}
                  </div>
                ),
              )}
              {busy && (
                <div className="ask-msg assistant">
                  <PixelLoader size={4} gap={2} label="Froggy is thinking" />
                  {slow && (
                    <p className="ask-slow mono">{tr('still thinking…')}{' '}
                      <button onClick={() => abort.current?.abort()} style={{ textDecoration: 'underline' }}>{tr("stop")}</button>
                    </p>
                  )}
                </div>
              )}
              {err && (
                <div className="ask-msg err">
                  {err}{' '}
                  <button onClick={() => send(msgs[msgs.length - 1]?.content ?? '', true)} style={{ fontWeight: 600, textDecoration: 'underline' }}>{tr("Retry")}</button>
                </div>
              )}
              {!!msgs.length && !busy && !err && (
                <div className="ask-chips follow">
                  {msgs[msgs.length - 1].quiz
                    ? msgs[msgs.length - 1].quiz!.items[msgs[msgs.length - 1].quiz!.at].options.map((q) => (
                        <button key={q} onClick={() => send(q)}>
                          {q}
                        </button>
                      ))
                    : ['Tell me more', 'Shorter', 'An example'].map((q) => (
                        <button key={q} onClick={() => send(q === 'Shorter' ? 'Say that in two sentences.' : q === 'An example' ? 'Give me a concrete example.' : 'Tell me more about that.')}>
                          {tr(q)}
                        </button>
                      ))}
                </div>
              )}
              <div ref={end} />
            </div>
            <form
              className="ask-input"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={tr("Ask Froggy about this document")} enterKeyHint="send" />
              <button className="pill round sm" disabled={!input.trim() || busy} aria-label={tr("Send")}>
                <Icon name="up" size={18} stroke={2.4} />
              </button>
            </form>
            <p className="ask-ai mono">
              {aiKey() ? `${tr('Answers by')} ${aiService()} ${tr('(AI, with your key). It can be wrong: check anything that matters in the document itself.')}` : tr('Froggy answers on your phone, only from what the text says. Nothing is sent.')}{' '}
              <button onClick={() => window.dispatchEvent(new CustomEvent('frogity:about', { detail: 'ai' }))} style={{ textDecoration: 'underline' }}>{tr("How it works")}</button>
            </p>
        </>
      </div>
    </Sheet>
  );
}
