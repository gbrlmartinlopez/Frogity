# Frogity

**A calm, ad-free, paywall-free reader for Android that opens almost anything.**

PDF · EPUB · DOCX · ODT · RTF · Markdown · HTML · TXT · PPTX · XLSX/CSV · images · audio · video · source code

🌐 [Project page](https://gbrlmartinlopez-08080808.github.io/Frogity/) · 📄 [Privacy policy](PRIVACY.md)

---

## Install

1. On your Android phone, download the latest APK from [Releases](https://github.com/gbrlmartinlopez-08080808/Frogity/releases/latest) and open it.
2. When asked, allow "Install unknown apps" for your browser or file manager. Xiaomi/HyperOS phones may also show a security prompt to confirm.

## Features

### Reading
- **Liquid mode for PDFs**: reflows fixed pages into a single phone-sized column. It handles two-column papers, running headers, footnotes and hyphenation. Equations, tables and figures are kept as sharp images that scale with your font size and follow dark themes.
- **Reading kit**: page and liquid views, scrolling or page-curl turning, pinch zoom, thumbnails, search, table of contents, bookmarks, highlights, four themes and typography controls.
- **Fonts**: twelve bundled typefaces, with four favourites for quick switching.

### Listening and learning
- **Listen**: read-aloud sentence by sentence with highlighting, speed control, voice choice, automatic language detection, sleep timer and focus mode. Uses natural studio voices or Android's built-in text-to-speech.
- **Look up**: select a word to see its definition, its origin (Greek and Latin roots) and a Wikipedia summary.
- **Froggy**: an optional reading companion that answers questions about the open document. It's off by default. When on, it sends only your question and a few short excerpts, and it remembers each book's conversation.

### Library
- **Save anything**: files, web links (saved as clean, readable pages), pasted text and scans. Sort and filter your shelf.
- **Scan**: photograph pages to get cleaned images, on-device OCR (Tesseract) and a searchable PDF.
- **Convert**: export to PDF, TXT, Markdown, HTML, PNG, CSV or JPEG.
- **Open with Frogity**: available in Android's "Open with…" and Share menus for every supported file type.

### Daily discovery
- **Interesting**: a daily home-screen page with headlines from public broadcasters (each story lists every outlet that reported it), a figure of the day, a fact, a picture, "this day in history" and a weekly article linked to your current book. A GitHub Actions workflow ([`feed.yml`](.github/workflows/feed.yml)) builds this shared feed a few times a day.
- **Reading globe**: a spinning ASCII globe that lights up a new place for every day you read.

## Privacy

Everything is stored on the device. Only word lookups, saved web links, the daily feed and the optional Froggy feature use the network. See [PRIVACY.md](PRIVACY.md) for details.

## Development

```bash
npm install
npm run dev        # web app at http://localhost:5173
npm run build      # production web build in dist/
npm test           # tests (run `npx playwright install chromium` first)
npx cap sync android && cd android && ./gradlew assembleRelease   # Android APK
```

- Release signing reads `android/keystore.properties`, which is git-ignored. Without it, builds use the debug key.
- Every push builds an APK in GitHub Actions (artifact `Frogity-apk`).
- Publishing notes are in [PUBLISHING.md](PUBLISHING.md) and store assets are in [`store/`](store/). Performance targets are in [UX_TIMINGS.md](UX_TIMINGS.md).

**Tech stack:** Vite, React, TypeScript, Capacitor 8, pdf.js, mammoth, JSZip, marked + KaTeX, SheetJS, jsPDF, tesseract.js

## Development notes

I designed and directed this project. Parts of the code were written with the help of AI coding assistants (Claude), and those commits show "Claude" as a co-author. I reviewed, tested and built all of the code.

## License

Released under the [MIT License](LICENSE).

## Author

**Gabriel** · [@gbrlmartinlopez-08080808](https://github.com/gbrlmartinlopez-08080808)
