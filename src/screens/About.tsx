import { tr } from '../lib/i18n';
import { APP_VERSION, SUPPORT_EMAIL } from '../lib/config';
import { openExternal } from '../lib/native';
import { useState } from 'react';
import { Sheet } from '../ui/kit';
import { PrivacySheet } from '../ui/PrivacySheet';

const LIBS: [string, string][] = [
  ['PDF.js', 'Apache-2.0 · Mozilla'],
  ['Tesseract.js + Tesseract OCR', 'Apache-2.0'],
  ['Capacitor', 'MIT · Ionic'],
  ['React', 'MIT · Meta'],
  ['KaTeX', 'MIT'],
  ['marked', 'MIT'],
  ['mammoth.js', 'BSD-2-Clause'],
  ['docx-preview (Word page view)', 'Apache-2.0'],
  ['JSZip', 'MIT'],
  ['jsPDF', 'MIT'],
  ['SheetJS Community Edition', 'Apache-2.0'],
  ['ONNX Runtime Web, vits-web / piper-phonemize loader (studio voices)', 'MIT'],
  ['ONNX Runtime for Android (natural voices)', 'MIT · Microsoft'],
  ['Piper voices (studio voices)', 'MIT · CC BY 4.0 (per voice)'],
  ['d3-geo, topojson (build time)', 'ISC · BSD-3-Clause'],
];
const FONTS: [string, string][] = [
  ['EB Garamond, Literata, Source Serif 4, Lora, Crimson Pro, Merriweather', 'SIL Open Font License 1.1'],
  ['Inter, JetBrains Mono, IBM Plex Mono, Atkinson Hyperlegible, Noto Serif/Mono', 'SIL Open Font License 1.1'],
  ['OpenDyslexic', 'SIL Open Font License 1.1'],
];

export function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [priv, setPriv] = useState(false);
  return (
    <>
    <Sheet open={open} onClose={onClose} title={tr("About Frogity")}>
      <div className="sheet-body about" style={{ paddingBottom: 18 }}>
        <p className="mono muted" style={{ textAlign: 'center', margin: '-4px 0 14px', fontSize: 12 }}>{tr("version ")}{APP_VERSION}{tr(" · free · no ads · no accounts · no tracking")}</p>

        <div className="section-label">{tr("your data")}</div>
        <p>{tr("Your library, notes, highlights and reading history live only on this phone. Frogity has no account system and no analytics.")}</p>
        <p>{tr("The internet is used only when you ask for it: opening the ")}<b>{tr("Interesting")}</b>{tr(" tab (one small shared file with the day’s news, a figure, a picture and an article is downloaded: it holds nothing about you), looking up a word (the word is sent to Wikipedia / Wiktionary / dictionaryapi.dev), saving a web link (the page is fetched), the optional ")}<b>{tr("Froggy")}</b>{tr(" with a key of your own (your question and a few short excerpts then go to the AI service you chose; without a key it works on the phone and nothing is sent), ")}<b>{tr("Find free books")}</b>{tr(" (your search goes to Project Gutenberg, the Internet Archive, arXiv, Google Books or Open Library, and the file you choose is downloaded), the ")}<b>{tr("World")}</b>{tr(" and ")}<b>{tr("Sports")}</b>{tr(" sheets (the country, league or team you open is looked up at Wikipedia/Wikidata, the World Bank, TheSportsDB, Nager.Date and Frankfurter; flags come from flagcdn), and the one-time download of a ")}<b>{tr("studio voice")}</b>{tr(" (from Hugging Face, with its speech engine from jsDelivr and cdnjs; after that it runs offline on the phone).")}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="pill sm ghost" onClick={() => setPriv(true)}>{tr("Privacy policy")}</button>
          <button className="pill sm ghost" onClick={() => openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Frogity feedback')}`)}>{tr("Contact")}</button>
        </div>

        <div className="section-label">{tr("how Frogity works")}</div>
        <p>{tr("Frogity is a reader. You bring PDFs, Word files, e-books, web links, notes or photos; it keeps them on this phone, lets you read them as pages or as reflowing “Liquid” text, reads them aloud with a voice that runs on the phone, and finds the text in scans with on-device OCR. Streaks, goals, the games and the free “freeze” days are only there to make daily reading a habit: nothing is sold and nothing is tracked.")}</p>
        <p>{tr("The ")}<b>{tr("Interesting")}</b>{tr(" tab shows a daily selection (news headlines, a figure, an article, sports, country facts). It is gathered once a day by a script that reads public feeds and open data (RSS from the outlets named on each story, Wikipedia, Wikidata, the World Bank, TheSportsDB, Nager.Date and Frankfurter) and published as one shared file. Headlines belong to their publishers and link back to them; Frogity does not write or edit them.")}</p>

        <p>{tr("If you turn on “News to read offline”, the day’s articles and their pictures are fetched from the news sites by themselves whenever there is a connection, as if you had opened them. Nothing about you is sent.")}</p>

        <div className="section-label">{tr("the AI, honestly")}</div>
        <p><b>{tr("Froggy")}</b>{tr(" works on this phone. It finds, quotes and sorts the sentences of the text you are reading, explains its hard words with the dictionaries you keep, and makes quizzes and cards from it. It needs no connection and sends nothing. It can pick a sentence that does not answer you, but it never writes one that is not in the text.")}</p>
        <p>{tr("If you want, you can add a free key of your own from Google AI Studio or Groq in Settings. Then your question, the document’s title, the last few messages and some short excerpts are sent to that service, never your whole library, and its own terms and privacy practices apply. Do not put passwords, health details or other secrets in a question.")}</p>
        <p>{tr("Language models can be wrong. They can state false things confidently, invent quotes, dates, numbers or sources, and misread a passage. ")}<b>{tr("Never rely on Froggy for medical, legal, financial or safety decisions, or for facts you need to be right.")}</b>{tr(" Check anything important in the document itself. Every answer says where it was made and can be reported.")}</p>

        <div className="section-label">{tr("ethics & limits")}</div>
        <p>{tr("Frogity does not use your documents to train anything, shows no ads, sells nothing and has no hidden data collection. The games never ask for money and reward at most a free streak “freeze”. Reading aloud uses synthetic voices that are clearly machine-made. Translated screens are a convenience; the text of your books and the news is never altered. If something looks wrong or unfair, tell us from “Contact” below.")}</p>
        <p>{tr("Frogity is a tool, not a news agency or an advisor. Sports results, country figures and exchange rates come from third-party sources and may be late or inaccurate.")}</p>

        <div className="section-label">{tr("fair use")}</div>
        <p>{tr("Everything in Frogity is free, and nothing has a limit set by Frogity. If you add an AI key of your own, that service sets its own limits.")}</p>

        <div className="section-label">{tr("sources")}</div>
        <p>{tr("Definitions, word origins and article summaries come from ")}<b>{tr("Wiktionary")}</b>{tr(" and ")}<b>{tr("Wikipedia")}</b>{tr(", licensed")}{' '}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" onClick={(e) => (e.preventDefault(), openExternal('https://creativecommons.org/licenses/by-sa/4.0/'))}>{tr("CC BY-SA 4.0")}</a>{'. '}{tr("Everyday translations are chosen with the FrequencyWords lists (CC BY-SA 4.0), shortened")}{tr(". Pictures belong to their authors (see the linked article). The reading globe uses Natural Earth data (public domain). Free books come from Project Gutenberg, the Internet Archive and arXiv; each work’s licence is its source’s own.")}</p>
        <p>{tr("The wildlife and history photographs on the Interesting tab come from free public-domain or openly licensed libraries (Wikimedia Commons, The Met Open Access, the Library of Congress). Each picture names its library and licence and links back to it.")}</p>
        <p>{tr("The two samples on your first shelf: ")}<i>{tr("Ulysses")}</i>{tr(" by James Joyce (1922, public domain, from Project Gutenberg) and ")}<i>{tr("The impact of life-saving interventions on fertility")}</i>{tr(" by David Roodman (CC BY-NC-SA 4.0, arXiv:2007.11388, for non-commercial sharing with credit). You can delete them like any other file.")}</p>

        <div className="section-label">{tr("open source")}</div>
        {LIBS.map(([n, l]) => (
          <div className="row" key={n} style={{ minHeight: 40 }}>
            <span className="grow" style={{ fontSize: 14 }}>
              {n}
            </span>
            <span className="mono muted" style={{ fontSize: 11 }}>
              {l}
            </span>
          </div>
        ))}
        <div className="section-label">{tr("fonts")}</div>
        {FONTS.map(([n, l]) => (
          <div className="row" key={n} style={{ minHeight: 40, alignItems: 'flex-start', padding: '8px 0' }}>
            <span className="grow" style={{ fontSize: 13.5 }}>
              {n}
            </span>
            <span className="mono muted" style={{ fontSize: 10.5, maxWidth: 120, textAlign: 'right' }}>
              {l}
            </span>
          </div>
        ))}
        <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>{tr("Full licence texts are available from each project. All trademarks belong to their owners.")}</p>
      </div>
    </Sheet>
    <PrivacySheet open={priv} onClose={() => setPriv(false)} />
    </>
  );
}
