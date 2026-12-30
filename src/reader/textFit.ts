// The words you select on an original page lie in an invisible layer over its picture. pdf.js stretches each line of that layer to the
// right length, but in a stand-in font: inside the line the words drift, so holding "maestro" could mark "al mae" beside it. Here each
// line takes the font the page itself is drawn with, and what is left over (justified lines, spaced letters) goes where the page has it:
// between the words when the line has spaces, otherwise between the letters.
import { pdfjs, type PDFPageProxy } from '../lib/formats/pdf';

interface Item {
  str?: string;
  fontName?: string;
}

/** The page's fonts reach the browser when the page is drawn; one that has not come after a while is done without. */
function fontReady(page: PDFPageProxy, name: string, ms = 20000): Promise<string | null> {
  return new Promise((res) => {
    const t = setTimeout(() => res(null), ms);
    try {
      page.commonObjs.get(name, (f: { loadedName?: string; missingFile?: boolean; vertical?: boolean; isType3Font?: boolean; systemFontInfo?: { css?: string } | null } | null) => {
        clearTimeout(t);
        if (!f || f.isType3Font || f.vertical) return res(null);
        if (f.systemFontInfo?.css) return res(f.systemFontInfo.css);
        res(f.missingFile || !f.loadedName ? null : `"${f.loadedName}"`);
      });
    } catch {
      clearTimeout(t);
      res(null);
    }
  });
}

export async function fitText(page: PDFPageProxy, items: Item[], divs: HTMLElement[], alive: () => boolean) {
  const texts = items.filter((x) => x.str !== undefined);
  if (texts.length !== divs.length || !divs.length) return;
  const names = [...new Set(texts.map((x) => x.fontName).filter((x): x is string => !!x))];
  const fonts = new Map<string, string>();
  await Promise.all(names.map(async (n) => {
    const f = await fontReady(page, n);
    if (f) fonts.set(n, f);
  }));
  // (the browser may still be unpacking them)
  await Promise.all([...fonts.values()].map((f) => document.fonts.load(`16px ${f}`).catch(() => [])));
  if (!alive() || !fonts.size) return;
  type Row = { el: HTMLElement; font: string; name: string; was: string; gaps: number; chars: number; target: number; size: number; text: string };
  const rows: Row[] = [];
  // all the reads together, then all the writes: the page is laid out once or twice, not once per line
  divs.forEach((el, i) => {
    const name = texts[i].fontName ?? '';
    const font = fonts.get(name);
    const s = texts[i].str ?? '';
    if (!font || s.length < 2 || !el.isConnected) return;
    const scale = Number(el.style.getPropertyValue('--scale-x')) || 1;
    rows.push({ el, font, name, was: el.style.fontFamily, gaps: (s.trimEnd().match(/[ \u00a0]/g) ?? []).length, chars: [...s].length, target: el.offsetWidth ? widthOf(el) * scale : 0, size: parseFloat(getComputedStyle(el).fontSize) || 0, text: el.textContent ?? '' });
  });
  // at once with the page's fonts, which already puts the words in their places…
  fitRows(rows, new Map());
  // …and once more when the page has been drawn, for the letters the browser measures differently from it
  const widths = await drawnWidths(page, alive);
  if (!alive()) return;
  const bad = new Map([...fonts].map(([n, f]) => [n, misfits(f, widths.get(n))]));
  const sel = getSelection();
  fitRows(
    rows.filter((r) => bad.get(r.name)?.size && r.el.isConnected && !(sel && !sel.isCollapsed && sel.containsNode(r.el, true))), // (never under a selection)
    bad,
  );

  function fitRows(list: Row[], bad: Map<string, Map<string, number>>) {
    for (const r of list) {
      const st = r.el.style;
      st.fontFamily = `${r.font}, ${r.was}`;
      st.wordSpacing = st.letterSpacing = '';
      if (r.el.childElementCount) r.el.textContent = r.text;
    }
    const now = list.map((r) => widthOf(r.el));
    list.forEach((r, i) => fitRow(r, now[i], bad.get(r.name)));
  }
  function fitRow(r: Row, w: number, bad: Map<string, number> | undefined) {
    // words with letters the browser gets wrong are brought back to their own width first
    const s = r.text;
    const off = bad?.size ? s.split(/(\s+)/).map((t) => excess(t, bad) * r.size) : [];
    const left = r.target - (w - off.reduce((a, b) => a + b, 0));
    const st = r.el.style;
    // not a match (glyphs the font does not name, an odd encoding): as it was
    if (!r.target || !w || Math.abs(left) > r.target * 0.45) {
      st.fontFamily = r.was;
      return;
    }
    st.setProperty('--scale-x', '1');
    if (off.some((x) => Math.abs(x) > 0.3))
      r.el.replaceChildren(
        ...s.split(/(\s+)/).map((t, k) => {
          if (Math.abs(off[k]) <= 0.3) return document.createTextNode(t);
          const word = document.createElement('i');
          word.textContent = t;
          word.style.letterSpacing = `${(r.gaps ? 0 : left / r.chars) - off[k] / [...t].length}px`;
          return word;
        }),
      );
    if (r.gaps) st.wordSpacing = `${left / r.gaps}px`;
    else st.letterSpacing = `${left / r.chars}px`;
  }
}

/**
 * How wide each letter (or joined letters: "ti", "ffi") really is in each font, read from the page's own drawing instructions, once
 * they have all arrived. Empty when they cannot be had: the lines are then only fitted as a whole.
 */
async function drawnWidths(page: PDFPageProxy, alive: () => boolean): Promise<Map<string, Map<string, number>>> {
  type Ops = { fnArray: number[]; argsArray: unknown[][]; lastChunk?: boolean };
  type Glyph = { unicode?: string; width?: number } | number | null;
  const out = new Map<string, Map<string, number>>();
  const ops = () => [...((page as unknown as { _intentStates?: Map<string, { operatorList?: Ops | null }> })._intentStates?.values() ?? [])].map((x) => x.operatorList).find((x) => x?.lastChunk);
  let list = ops();
  // (a slow phone, or a page full of pictures, can take a good while to draw)
  for (let k = 0; !list && k < 100 && alive(); k++) {
    await new Promise((r) => setTimeout(r, k < 25 ? 120 : 300));
    list = ops();
  }
  if (!list) return out;
  let font = '';
  const stack: string[] = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    if (fn === pdfjs.OPS.save) stack.push(font);
    else if (fn === pdfjs.OPS.restore) font = stack.pop() ?? font;
    else if (fn === pdfjs.OPS.setFont) font = String(list.argsArray[i]?.[0] ?? '');
    else if (fn === pdfjs.OPS.showText) {
      let m = out.get(font);
      if (!m) out.set(font, (m = new Map()));
      for (const g of (list.argsArray[i]?.[0] as Glyph[]) ?? []) if (g && typeof g === 'object' && g.unicode && g.width) m.set(g.unicode, g.width / 1000);
    }
  }
  return out;
}

/** The letters the browser measures differently from the page, and by how much (in ems): what to take off each. */
function misfits(css: string, widths: Map<string, number> | undefined): Map<string, number> {
  const bad = new Map<string, number>();
  if (!widths) return bad;
  const cx = document.createElement('canvas').getContext('2d')!;
  cx.font = `100px ${css}, sans-serif`;
  for (const [u, w] of widths) {
    const d = cx.measureText(u).width / 100 - w;
    if (u.trim() && Math.abs(d) > 0.015) bad.set(u, d);
  }
  return bad;
}
/** how much too wide a word comes out, in ems */
function excess(word: string, bad: Map<string, number>): number {
  let x = 0;
  for (let i = 0; i < word.length; ) {
    let n = 1;
    for (let k = 4; k >= 1; k--) if (bad.has(word.slice(i, i + k))) {
      x += bad.get(word.slice(i, i + k))!;
      n = k;
      break;
    }
    i += n;
  }
  return x;
}

/** an element's own width, before its transform, to a fraction of a pixel */
const widthOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).width) || 0;
