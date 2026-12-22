export type DocKind =
  | 'fr' // a Frogity note: editable here and on the computer
  | 'pdf'
  | 'epub'
  | 'docx'
  | 'markdown'
  | 'html'
  | 'text'
  | 'code'
  | 'sheet'
  | 'slides'
  | 'odt'
  | 'rtf'
  | 'image'
  | 'audio'
  | 'video'
  | 'scan'
  | 'zim' // a Kiwix archive (Wikipedia, Gutenberg… offline): opened in place and browsed
  | 'unknown';

export interface DocMeta {
  id: string;
  name: string; // display title
  fileName: string;
  kind: DocKind;
  mime: string;
  size: number;
  addedAt: number;
  openedAt: number;
  progress: number; // 0..1
  /** scroll anchor; `pick` = the reader chose this way of viewing the document (otherwise the default one is used) */
  position?: { mode: ReadMode; value: number; pick?: boolean; /** a long Liquid book: the block at the top of the screen (exact, where the fraction only estimates) */ at?: number; /** `at` counts the blocks inside an e-book's parts (not the parts themselves) */ atn?: boolean; /** where that block sat on the screen */ atdy?: number };
  pages?: number;
  author?: string;
  coverId?: string; // key in blobs store
  readMs: number;
  url?: string; // source link for saved web pages
  uri?: string; // Android document URI: the file stays where it is (nothing is copied)
  folder?: string; // linked folder this file came from
  modified?: number;
  coverV?: number; // cover algorithm version (older covers are rebuilt in the background)
  /** the reader chose this cover: never replaced by itself */
  coverPicked?: boolean;
  enriched?: boolean; // real cover / title read from the file
  finished?: boolean;
  tags?: string[];
  fingerprint?: string;
  pinned?: boolean;
  /** an article read from a ZIM archive on the shelf: it is kept under that archive, not on the shelf itself */
  zim?: { archive: string; path: string; ns: string };
  /** For scans: ids of page images. */
  scanPages?: string[];
}

export type ReadMode = 'page' | 'liquid';

export interface Highlight {
  id: string;
  docId: string;
  text: string;
  prefix: string;
  note?: string;
  at: number;
  /** where in the book (0…1) it was saved */
  progress?: number;
  /** the book's language where it was saved (en, es…), so a saved word is looked up in it */
  lang?: string;
}

export interface Bookmark {
  id: string;
  docId: string;
  progress: number;
  label: string;
  at: number;
  page?: number;
  /** placed by the app when you stop reading (one per document, always the latest) */
  auto?: boolean;
  /** in a flowing view: the number of the block (paragraph, heading…) at the top of the screen when it was placed */
  block?: number;
  /** on a page of the original: how far down the page (0…1) the reader was */
  y?: number;
}

export type ReaderTheme = 'paper' | 'white' | 'dusk' | 'night';
export type ReaderFont = string;

/** the launcher icons: the frog or the kid with a star, on paper or on the gradient */
export type AppIconId = 'classic' | 'gradient' | 'kid' | 'gradient-kid';

/** under 18 · 18–29 · 30–49 · 50–64 · 65 and over */
export type AgeBand = 'u18' | '18' | '30' | '50' | '65';

export interface Settings {
  name: string;
  /** only to choose how the reminders speak (never leaves the phone) */
  age?: AgeBand;
  /** the reading language (en, es, fr, de, it, pt, other): chosen from the phone's, changeable in Settings */
  lang: string;
  appTheme: 'light' | 'system' | 'dark';
  readerTheme: ReaderTheme;
  font: ReaderFont;
  fontFaves: string[]; // up to four favourites shown in the reading sheet
  fontSize: number; // px
  lineHeight: number;
  margin: number; // px side padding
  justify: boolean;
  haptics: boolean;
  dailyGoal: number; // minutes
  reminders: boolean; // a gentle evening notification
  reminderTime: string; // HH:MM
  streakView: 'globe' | 'plant'; // the ASCII picture shown on the streak page (kept until you change it)
  wpm: number; // learned reading speed in liquid/text views (words per minute)
  secPerPage: number; // learned seconds per page in page view
  ttsRate: number;
  ttsVoice?: string;
  ttsPitch: number;
  focusListen: boolean; // dim non-active sentences while listening
  defaultPdfMode: ReadMode;
  onboarded: boolean;
  v: number; // settings schema version
  /** read each book with a voice of its own language (when one is installed) */
  autoVoice?: boolean;
  /** the page colour chosen for reading while the app is light, and while it is dark (the reader follows the app) */
  readerFor?: { light: ReaderTheme; dark: ReaderTheme };
  /** a new bookmark replaces the book's earlier one (one bookmark per book) instead of being added to them */
  oneBookmark?: boolean;
  /** the voice chosen for each reading language ('en' → 'neural:en_US-…', a phone voice id, or 'phone' for the phone's default) */
  voiceByLang?: Record<string, string>;
  /** the languages the reader reads in (asked once, in the welcome): their dictionaries and voices are kept on the phone */
  readLangs?: string[];
  /** download the offline dictionaries for those languages (default yes) */
  dlDicts?: boolean;
  /** download a natural voice for each of them that has one (default yes) */
  dlVoices?: boolean;
  /** save the day's news and articles to read without a connection (off until turned on), and only on Wi-Fi (default yes) */
  offlineNews?: boolean;
  offlineNewsWifi?: boolean;
  /** show a Liquid view as flipping pages instead of one long scroll */
  pageFlip?: boolean;
  /** the first full week of reading has been reached: the gradient app icon is unlocked */
  iconUnlocked?: boolean;
  /** which app icon is in use */
  appIcon?: AppIconId;
  aiOk: boolean; // user agreed to send questions + short excerpts to the free AI service
}

export const DEFAULT_SETTINGS: Settings = {
  name: 'reader',
  lang: '',
  appTheme: 'system',
  readerTheme: 'paper',
  font: 'garamond',
  fontFaves: ['garamond', 'literata', 'inter', 'mono'],
  fontSize: 20,
  lineHeight: 1.6,
  margin: 22,
  justify: true,
  haptics: true,
  dailyGoal: 15,
  reminders: false,
  reminderTime: '20:30',
  streakView: 'globe',
  wpm: 230,
  secPerPage: 100,
  ttsRate: 1,
  ttsPitch: 1,
  focusListen: true,
  defaultPdfMode: 'page',
  onboarded: false,
  v: 2,
  aiOk: false,
};

/** Liquid content produced by any format loader. Rendered as HTML into the reading column. */
export interface LiquidDoc {
  html: string;
  toc: TocEntry[];
  /** Object URLs created for this document (images, math crops) so we can revoke them. */
  urls: string[];
}

export interface TocEntry {
  title: string;
  anchor: string; // element id inside liquid html
  level: number;
  page?: number;
}
