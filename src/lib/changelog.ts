// What each version brought, shown once after an update (the What's new card) and any time from Settings → Version.
// Only what a reader would notice: fixes for security, privacy or the app's insides are never listed here.
// Laid out like a folder of files: each area of the app is a folder, each change a file with one line about it.
import * as db from './db';
import { APP_VERSION } from './config';

export interface Change {
  file: string; // short, like a file name
  what: string; // one plain line
}
export interface Release {
  v: string;
  date: string; // yyyy-mm-dd
  areas: { dir: string; items: Change[] }[];
}

export const RELEASES: Release[] = [
  {
    v: '8.0.21',
    date: '2026-12-30',
    areas: [
      {
        dir: 'listen',
        items: [
          { file: 'natural-voice', what: 'Natural voices run on the phone’s own engine: much faster, and the phone’s voice no longer steps in by itself.' },
          { file: 'ready-ahead', what: 'What comes next is prepared and kept, so a book goes on in its natural voice as soon as you open it again.' },
          { file: 'voices', what: 'Every voice of the phone is listed once, with a name of its own.' },
        ],
      },
      {
        dir: 'froggy',
        items: [
          { file: 'always-there', what: 'Froggy answers on your phone, from the text itself: summaries, quizzes, cards, hard words. Offline, and never busy.' },
          { file: 'your-own-ai', what: 'If you want freer answers, add a free AI key of your own in Settings.' },
        ],
      },
      {
        dir: 'dictionary',
        items: [
          { file: 'base-word', what: '“hacía” now shows what “hacer” means: every form leads to its base word, in the language of the sentence.' },
          { file: 'selection', what: 'The marked word lies exactly on the printed one, whatever text size the phone uses.' },
        ],
      },
      {
        dir: 'app',
        items: [
          { file: 'goal', what: 'The daily goal counts what you have already read today, everywhere the same.' },
          { file: 'offline-news', what: 'Saving the news for later is offered when you are often without a connection, and stays out of the way when you are not.' },
          { file: 'back', what: 'Back on the main screen asks before leaving. You can turn that off.' },
          { file: 'privacy', what: 'The privacy policy opens inside the app. Rating and feedback have a place in Settings.' },
        ],
      },
    ],
  },
  {
    v: '8.0.20',
    date: '2026-12-22',
    areas: [
      {
        dir: 'listen',
        items: [
          { file: 'natural-voice', what: 'Natural voices start faster: the voice loads with the book and the first sentences are ready before you press Listen.' },
          { file: 'stand-in', what: 'If the phone’s voice has to stand in, the natural one takes over by itself as soon as it is ready.' },
        ],
      },
      {
        dir: 'reader',
        items: [
          { file: 'selection', what: 'On original pages, holding a word marks exactly that word, not the one beside it.' },
          { file: 'dictionary', what: 'Words are always looked up in the book’s own language, and only everyday, reliable translations are shown.' },
        ],
      },
      {
        dir: 'interesting',
        items: [
          { file: 'offline-news', what: 'The day’s news and articles can be saved by themselves to read without a connection: a few MB, replaced each day.' },
        ],
      },
      {
        dir: 'stats',
        items: [
          { file: 'listened', what: 'The headphones beside your listening time are the right size again.' },
        ],
      },
    ],
  },
  {
    v: '8.0.19',
    date: '2026-12-15',
    areas: [
      {
        dir: 'reader',
        items: [
          { file: 'progress', what: 'The progress line under a book shows its chapters as a few calm marks, not a row of dashes.' },
          { file: 'articles', what: 'Articles start right under the top bar, with no empty gap above their title.' },
          { file: 'characters', what: 'Quotes on character cards no longer show doubled quotation marks.' },
        ],
      },
    ],
  },
  {
    v: '8.0.18',
    date: '2026-12-15',
    areas: [
      {
        dir: 'frogity',
        items: [{ file: 'icon', what: 'Frogity’s icon is now the wishing kid, on the home screen, the opening screen and in notifications. A full week of reading still unlocks the frog on the gradient.' }],
      },
      {
        dir: 'settings',
        items: [
          { file: 'report', what: 'Every AI answer, character summaries included, can be reported with a link right under it.' },
          { file: 'privacy', what: 'Settings → About opens the updated privacy policy on the Frogity site, and Contact writes to the Frogity address.' },
        ],
      },
    ],
  },
  {
    v: '8.0.17',
    date: '2026-12-15',
    areas: [
      {
        dir: 'liquid',
        items: [
          { file: 'always', what: 'The Liquid view of a PDF always opens: if it is ever found empty, it is drawn again by itself within seconds, and a conversion left half done (the app closed in the middle) carries on.' },
          { file: 'status', what: 'While a PDF is being converted, how far it has got is always on screen, never a blank page.' },
          { file: 'faster', what: 'A PDF already converted opens straight in Liquid, without waiting for the PDF file itself to load.' },
        ],
      },
    ],
  },
  {
    v: '8.0.16',
    date: '2026-12-15',
    areas: [
      {
        dir: 'offline libraries',
        items: [
          { file: 'surprise', what: '“Surprise me” opens a real article to read, not a category page, a list or a stub of a few lines, and not one you already have.' },
        ],
      },
    ],
  },
  {
    v: '8.0.15',
    date: '2026-12-15',
    areas: [
      {
        dir: 'reading',
        items: [
          { file: 'steady', what: 'Long pages no longer jump while you scroll: pictures that arrive late and parts drawn as you go keep the text where it is.' },
          { file: 'tables', what: 'Tables stay tables. On a phone the column naming each row stays in view as you slide across, and long cells get room so rows are not screens tall.' },
        ],
      },
      {
        dir: 'offline libraries',
        items: [
          { file: 'cards', what: 'An archive’s articles show as small cards with their picture and first lines, or as a list. Your choice is remembered.' },
          { file: 'search', what: 'Search says how many it found and has a button to clear it.' },
          { file: 'surprise', what: '“Surprise me” opens an article at random.' },
          { file: 'faster', what: 'Articles with many pictures open faster, and an archive opened before shows its front page at once.' },
        ],
      },
    ],
  },
  {
    v: '8.0.14',
    date: '2026-12-15',
    areas: [
      {
        dir: 'tables',
        items: [
          { file: 'cards', what: 'Wide tables on a phone become one card per row: its picture, its name, then each column. A button above switches back to the table.' },
          { file: 'smooth', what: 'Long tables and pages full of pictures scroll smoothly.' },
          { file: 'references', what: 'Lists of references show their numbers, without slanted titles or stretched gaps between words.' },
        ],
      },
    ],
  },
  {
    v: '8.0.13',
    date: '2026-12-11',
    areas: [
      {
        dir: 'voices',
        items: [
          { file: 'your voice', what: 'The welcome asks which voice reads each of your languages: a woman’s or a man’s, then which one, or the phone’s own. Skipping the intro still asks.' },
          { file: 'many voices', what: 'About 160 natural voices to choose from in English, Spanish, French, German, Italian and Portuguese, each with a sample to hear first.' },
          { file: 'new language', what: 'A book in a new language asks which voice should read it, the same way, before anything downloads.' },
          { file: 'how it works', what: 'A short note explains natural voices and the phone’s own, wherever you choose one.' },
        ],
      },
      {
        dir: 'library',
        items: [{ file: 'liquid once', what: 'A book turned into Liquid stays that way: it is not converted again after the phone clears the app’s storage.' }],
      },
    ],
  },
  {
    v: '8.0.12',
    date: '2026-12-09',
    areas: [
      {
        dir: 'library',
        items: [
          { file: 'kept safe', what: 'Your books, places and saves are kept even if the phone clears the app’s storage while it is closed; you no longer start again from the welcome.' },
          { file: 'your place', what: 'Your exact place is saved the moment you put the app away, even right after a long jump through the book.' },
        ],
      },
      {
        dir: 'listening',
        items: [
          { file: 'nothing skipped', what: 'Tested on whole books in English, Spanish and French: every sentence is read, including headings, short lines of dialogue, numbers on their own line and very long sentences.' },
          { file: 'loose lines', what: 'Lines an e-book keeps outside its paragraphs (the cast of a scene, a notice at the top) are read too, in their place.' },
          { file: 'cleaner speech', what: 'Lines of dashes, table borders, _underscores_ and S P A C E D titles are no longer read out; decimals, French quotes and ranges like “10–20” are.' },
          { file: 'highlight', what: 'With voices that do not report each word, the highlight now learns the voice’s pace and keeps up with it.' },
        ],
      },
      {
        dir: 'reading',
        items: [
          { file: 'selection', what: 'The selection bar is one compact row; the double plus grows it to the sentence, then the paragraph.' },
          { file: 'smoother', what: 'Selecting a word no longer stutters, even in long books or while a dictionary installs.' },
          { file: 'long e-books', what: 'Very long e-books (a whole Don Quijote or Ulysses in one file) scroll, select and read aloud as smoothly as short ones.' },
          { file: 'pdf words', what: 'In Liquid mode, words a PDF broke at the end of a line are whole again ("edi- tion" is "edition"), while words written with a hyphen keep it ("peut-être").' },
          { file: 'menus', what: 'Opening a menu or a sheet closes the selection bar, so the two never overlap.' },
          { file: 'characters', what: 'A smaller colour dot and bigger quotes on each character; the book’s characters show when you open its page from inside the book.' },
        ],
      },
    ],
  },
  {
    v: '8.0.11',
    date: '2026-12-09',
    areas: [
      {
        dir: 'library',
        items: [{ file: 'covers', what: 'Offline archives get a cover of their own on the shelf: their icon, name, languages and how many entries they hold.' }],
      },
    ],
  },
  {
    v: '8.0.10',
    date: '2026-12-09',
    areas: [
      {
        dir: 'library',
        items: [
          { file: 'archives', what: 'A ZIM archive now stays on your shelf like a book, with its own cover. Open it to search it and to find what you have read from it.' },
          { file: 'links', what: 'Links in an archive’s articles open the linked article; Back returns to the one before.' },
        ],
      },
    ],
  },
  {
    v: '8.0.9',
    date: '2026-12-09',
    areas: [
      {
        dir: 'library',
        items: [
          { file: 'zim archives', what: 'Open Kiwix ZIM archives, Wikipedia, Wikisource, Project Gutenberg and more, offline. Search the archive and add any article or book to your shelf; the archive itself is read in place, never copied.' },
        ],
      },
    ],
  },
  {
    v: '8.0.7',
    date: '2026-12-05',
    areas: [
      {
        dir: 'listening',
        items: [
          { file: 'whole sentences', what: 'Listening no longer cuts sentences in half, skips the end of a paragraph or reads a paragraph twice.' },
          { file: 'steady voice', what: 'Natural voices keep an even tone: they are given whole sentences, never pieces of one.' },
          { file: 'pauses', what: 'The pause between paragraphs follows the book: short around a line of dialogue, longer after narration and headings.' },
          { file: 'your voice', what: 'English, Spanish and French each have natural voices and this phone’s own voices to choose from, with a sample of each. The one you pick stays.' },
          { file: 'backup', what: 'If a natural voice cannot start, the phone’s voice reads, with a small notice and “How to avoid this”. The natural voice is tried again next time you open the book.' },
        ],
      },
      {
        dir: 'downloads',
        items: [
          { file: 'once', what: 'The welcome asks which languages you read in; their dictionaries and natural voices download in the background, with their sizes shown first.' },
          { file: 'new language', what: 'A book in a new language offers its dictionary and voice as soon as it opens.' },
        ],
      },
      {
        dir: 'reading',
        items: [
          { file: 'selecting', what: 'After selecting a word, one tap takes in the whole sentence or paragraph, and again the next one; Save keeps it.' },
          { file: 'characters', what: 'The ⋯ menu lists the book’s characters so far, with what they are like, their other names and who they are with.' },
          { file: 'name colours', what: 'Give any character’s name, or all of them, its own colour in the text.' },
          { file: 'quotes', what: 'The quotes in a character’s card are a little larger.' },
        ],
      },
      {
        dir: 'saved',
        items: [{ file: 'book pages', what: 'Each book has a page with its saves and its characters, from Saved or from the book’s ⋯ menu.' }],
      },
    ],
  },
  {
    v: '8.0.6',
    date: '2026-12-04',
    areas: [
      {
        dir: 'listening',
        items: [
          { file: 'headphones', what: 'The Listen card shows when you are playing on headphones, with their name, and pauses if they come off.' },
          { file: 'fold', what: 'Switching to Read folds the Listen card into the progress ball; switching back opens it out again.' },
          { file: 'time listened', what: 'Your stats count the time you spent listening, next to the time you spent reading.' },
        ],
      },
      {
        dir: 'reading',
        items: [
          { file: 'time left', what: 'The corner of the bottom bar shows the minutes left; tap it for the page you are on.' },
          { file: 'names', what: 'Characters are recognised by their full names, surnames, titles and the names the book also calls them, and are no longer mistaken for ordinary words.' },
          { file: 'smoother', what: 'Reading while a PDF turns into Liquid no longer stutters.' },
          { file: 'tidier', what: 'Menus no longer cover the bottom bar, the lookup card keeps its buttons in view, and the text no longer runs under the status bar.' },
        ],
      },
      {
        dir: 'world',
        items: [{ file: 'markets', what: 'Companies show their own logo, with a small flag for their country.' }],
      },
    ],
  },
  {
    v: '8.0.5',
    date: '2026-12-03',
    areas: [
      {
        dir: 'bookmarks',
        items: [
          { file: 'in the text', what: 'Your bookmarks are marked in the text itself: a thin yellow ribbon in the margin beside the paragraph, or a small tab on the page.' },
          { file: 'one per book', what: 'In Settings, choose whether a new bookmark is added or moves the old one to where you are.' },
          { file: 'contents', what: 'Bookmarks in the contents look like the chapters around them.' },
        ],
      },
      {
        dir: 'reading',
        items: [
          { file: 'names', what: 'Look up a character or a place and see what the book has said about them so far, with a short summary from Froggy if you like. Nothing beyond where you are.' },
          { file: 'dark mode', what: 'The reading page follows the app: dark with dark, light with light, keeping the colour you chose for each.' },
        ],
      },
      {
        dir: 'world',
        items: [
          { file: 'markets', what: 'A new Markets tab: the main stock indices, the biggest companies, gold, oil and bitcoin, with three months of prices.' },
          { file: 'news', what: 'The news is checked again whenever you come back to the app or get a connection.' },
        ],
      },
      {
        dir: 'daily goal',
        items: [{ file: 'once', what: 'Reaching your goal is said once a day, and the evening reminder skips a day whose goal is already met.' }],
      },
    ],
  },
  {
    v: '8.0.4',
    date: '2026-12-01',
    areas: [
      {
        dir: 'contents',
        items: [
          { file: 'hold', what: 'Hold the position bar still for a moment: the book stays put and its contents open above it, with the part you are in marked and your bookmarks in their places.' },
          { file: 'jump', what: 'Chapters chosen from the contents land on their first line and stay there while the page settles.' },
          { file: 'title', what: 'Tap the book’s name at the top to see the chapter you are in; tap again for the name.' },
        ],
      },
      {
        dir: 'bookmarks',
        items: [{ file: 'tap', what: 'Tap a yellow bookmark on the bar to go to the very paragraph you marked.' }],
      },
      {
        dir: 'liquid',
        items: [
          { file: 'paragraphs', what: 'A paragraph that runs over a page is one paragraph again, with no gap where the page turned.' },
          { file: 'letters', what: 'Letters at the edges of the text are never cut, in any font, and words like “affirming” and “office” no longer show odd letters.' },
        ],
      },
    ],
  },
  {
    v: '8.0.3',
    date: '2026-12-01',
    areas: [
      {
        dir: 'listen',
        items: [
          { file: 'voices', what: 'Each language has its own voice. The first time you listen to a book in a new language, you choose the voice for every book in it.' },
          { file: 'ready', what: 'Your natural voice downloads and loads in the background as soon as a book in its language opens, so Listen starts in it straight away. Until then, the phone’s own voice reads.' },
          { file: 'settings', what: 'Change the voice for any language in Settings → Voice for each language.' },
          { file: 'play', what: 'A smaller play button, shaped to its icon.' },
        ],
      },
    ],
  },
  {
    v: '8.0.2',
    date: '2026-11-28',
    areas: [
      {
        dir: 'bookmarks',
        items: [
          { file: 'reopen', what: 'A book opens where you left it, in every mode, instead of jumping to the end.' },
          { file: 'bar', what: 'Your bookmarks sit on the position bar in yellow, the latest one a little larger.' },
        ],
      },
      {
        dir: 'reading',
        items: [
          { file: 'bar', what: 'The position bar moves with you through the book, with a small break where each chapter begins.' },
          { file: 'finish', what: 'In every mode, Liquid or not, by page or by scroll, a book is finished only when you hold its last page.' },
        ],
      },
      {
        dir: 'liquid',
        items: [
          { file: 'formatting', what: 'Only titles are set as titles. Bold, italic and coloured words stay exactly as the book printed them.' },
          { file: 'chapters', what: 'Chapters come from the titles in the text, not from the lines of the contents page.' },
          { file: 'contents', what: 'A book without a list of contents gets one, made from its own chapters, each a link.' },
          { file: 'lists', what: 'Lists of every kind keep their order and indent, and each line of dialogue starts on its own.' },
          { file: 'code', what: 'Program code stays code, line by line, with its indentation.' },
          { file: 'charts', what: 'Charts are shown as pictures, with their numbers and labels kept in them instead of read out as text.' },
          { file: 'quotes', what: 'A passage the book sets apart, like a quotation after “He remarked:”, is set in from the margins.' },
          { file: 'references', what: 'Each reference in a list of references starts on its own line.' },
          { file: 'margins', what: 'Running heads and page numbers are left out of the text.' },
          { file: 'scripts', what: 'Cyrillic and other alphabets, older files with odd encodings, and accented letters all read correctly.' },
        ],
      },
      {
        dir: 'updates',
        items: [{ file: 'name', what: 'Each update shows its name over a grainy picture.' }],
      },
    ],
  },
  {
    v: '8.0.1',
    date: '2026-11-28',
    areas: [
      {
        dir: 'highlights',
        items: [{ file: 'once', what: 'Words are highlighted once. Select them again and the button takes the highlight away; highlight across one and the two become one.' }],
      },
      {
        dir: 'liquid',
        items: [
          { file: 'columns', what: 'Pages in two or three columns read in order, column by column, with the notes at the foot gathered after the text.' },
          { file: 'titles', what: 'Only real titles become titles: bold openings, captions, chart labels and quotations stay as text, and titles set over two lines stay whole.' },
          { file: 'contents', what: 'A book’s own list of contents stays a list, and tapping an entry opens that chapter.' },
          { file: 'tables', what: 'Tables are kept whole, with their column titles.' },
          { file: 'code', what: 'Program code keeps its lines; typewritten pages read as text, without their line numbers.' },
          { file: 'symbols', what: 'Signs like ≠ and ∉ read as they are printed.' },
        ],
      },
      {
        dir: 'navigation',
        items: [{ file: 'chapters', what: 'Contents and the position bar go to each chapter’s own title, not just the top of its page.' }],
      },
    ],
  },
  {
    v: '8.0.0',
    date: '2026-11-27',
    areas: [
      {
        dir: 'frogity',
        items: [{ file: '8.0.0', what: 'The first complete Frogity: every screen gone over, end to end, with the small rough edges smoothed.' }],
      },
      {
        dir: 'shelf',
        items: [{ file: 'hint', what: 'The book in front of your shelf now simply says “tap to read”.' }],
      },
    ],
  },
  {
    v: '7.8',
    date: '2026-11-27',
    areas: [
      {
        dir: 'voices',
        items: [
          { file: 'studio', what: 'The studio voice you choose reads from the first word: it gets ready while you read, is given time to load, and rides out brief slow moments instead of switching.' },
          { file: 'lighter', what: 'If a voice is too heavy for your phone, a lighter studio voice of the same language takes over.' },
        ],
      },
      {
        dir: 'highlights',
        items: [
          { file: 'remove', what: 'Tap a highlight to remove it, with Undo.' },
          { file: 'save', what: 'The highlight button is yellow, with a small arrow: what you highlight is kept on your phone, in Saved.' },
        ],
      },
      {
        dir: 'words',
        items: [{ file: 'pictures', what: 'Words show photographs, paintings and old prints, never flat computer drawings.' }],
      },
      {
        dir: 'liquid',
        items: [{ file: 'titles', what: 'A paragraph that starts with a bold line stays a paragraph, and titles with a hyphen are recognised as titles.' }],
      },
      {
        dir: 'updates',
        items: [{ file: 'grain', what: 'Some update pictures have a fine film grain.' }],
      },
    ],
  },
  {
    v: '7.7',
    date: '2026-11-27',
    areas: [
      {
        dir: 'liquid',
        items: [
          { file: 'chapters', what: 'New chapters and sections start with space above them, and a break between scenes shows as a short line.' },
          { file: 'titles', what: 'Only real titles become headings, a line in the middle of a sentence stays in it, and headings are set in your reading font.' },
          { file: 'paragraphs', what: 'Sentences no longer break in two where the printed page had a wider gap or turned over.' },
          { file: 'drop-caps', what: 'A large first letter joins its word instead of floating above the paragraph.' },
          { file: 'printed-lines', what: 'Lines printed as pictures are read as text, so Listen reads them too.' },
          { file: 'equations', what: 'Equations stay whole: no more cut or repeated pieces.' },
          { file: 'page-numbers', what: 'Page numbers sit quietly in the margin instead of cutting across the text.' },
        ],
      },
      {
        dir: 'navigation',
        items: [{ file: 'sections', what: 'Hold the position bar to see where each chapter starts; hold it still to open the list and jump straight there.' }],
      },
      {
        dir: 'words',
        items: [
          { file: 'save', what: 'Highlight and save a word straight from its definition.' },
          { file: 'pictures', what: 'A word’s pictures are never shown twice.' },
          { file: 'menu', what: 'The menu over selected text uses clear icons.' },
        ],
      },
      {
        dir: 'reading',
        items: [{ file: 'one-button', what: 'Page colours now sit with type and layout under one button, and the reading bar is centred.' }],
      },
      {
        dir: 'shelf',
        items: [{ file: 'covers', what: 'Covers keep their own shape, tall, square or wide, instead of being cropped.' }],
      },
      {
        dir: 'streak',
        items: [{ file: 'full-week', what: 'Seven full days in a row now have a moment of their own, with four app icons to choose from: Inkwell, Daybreak, Wishing star and Afterglow.' }],
      },
      {
        dir: 'news',
        items: [
          { file: 'no-ads', what: 'Shopping deals and sponsored pieces are left out of the news.' },
          { file: 'logos', what: 'Local stories show their newspaper’s logo.' },
          { file: 'elections', what: 'On election day and the week after, the results appear as they are counted.' },
        ],
      },
      {
        dir: 'updates',
        items: [{ file: 'picture', what: 'Each update opens with its picture, shown simply, as it is.' }],
      },
    ],
  },
  {
    v: '7.6',
    date: '2026-11-27',
    areas: [
      {
        dir: 'saved',
        items: [{ file: 'word-pictures', what: 'Open a saved word to see its picture and meaning, just as in the book.' }],
      },
      {
        dir: 'updates',
        items: [{ file: 'cover-art', what: 'Each update now opens with a work of art or a photograph from the public domain, fifty of them, one after another.' }],
      },
    ],
  },
  {
    v: '7.5',
    date: '2026-11-27',
    areas: [
      {
        dir: 'notifications',
        items: [
          { file: 'pictures', what: 'Reminders come without a picture. Only a book whose Liquid mode is ready shows its cover.' },
        ],
      },
      {
        dir: 'news',
        items: [{ file: 'local', what: 'Your country’s news is back, with a Local tab that stays. Your country is found from where your phone is.' }],
      },
      {
        dir: 'covers',
        items: [{ file: 'picker', what: 'Choosing a cover works again: tap one and it is on your shelf.' }],
      },
      {
        dir: 'menus',
        items: [
          { file: 'one-at-a-time', what: 'Menus that slide up show one at a time and never overlap.' },
          { file: 'pull-to-close', what: 'Pull a menu down to close it: it follows your finger and lets go smoothly.' },
          { file: 'margins', what: 'Nothing reaches past the edges.' },
        ],
      },
      {
        dir: 'settings',
        items: [{ file: 'version', what: 'Your version and what changed, in Settings → Version.' }],
      },
    ],
  },
  {
    v: '7.4',
    date: '2026-11-25',
    areas: [
      { dir: 'words', items: [{ file: 'dictionaries', what: 'Offline dictionaries in English and your language, and in each book’s own language.' }] },
      { dir: 'saved', items: [{ file: 'highlights', what: 'What you highlight is kept as a card in Saved, from every book.' }] },
      { dir: 'scans', items: [{ file: 'structure', what: 'Scanned pages keep their titles, italics, bold, colours and paragraph spacing.' }] },
      { dir: 'covers', items: [{ file: 'open-covers', what: 'Pick a cover from open, high-resolution pictures.' }] },
    ],
  },
  {
    v: '7.3',
    date: '2026-11-23',
    areas: [{ dir: 'streak', items: [{ file: 'card', what: 'The streak card follows your finger and lets go with a spring.' }] }],
  },
];

export const releaseOf = (v: string) => RELEASES.find((r) => r.v === v) ?? RELEASES[0];

/** The reader has this version already (a new install): its card is not shown. */
export const markVersionSeen = () => db.put('kv', 'app:version', APP_VERSION).catch(() => {});

/** Should the What's new card show now? Once per version, for readers who used an earlier one (a new install just remembers it). */
export async function shouldShowWhatsNew(onboarded: boolean): Promise<boolean> {
  const seen = await db.get<string>('kv', 'app:version').catch(() => undefined);
  if (seen === APP_VERSION) return false;
  await db.put('kv', 'app:version', APP_VERSION).catch(() => {});
  // every update shows it (a version without its own notes shows the latest ones); a new install has nothing to compare with
  return onboarded;
}
