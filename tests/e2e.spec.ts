// @ts-nocheck
// End to end, as a reader would: onboarding and the tour, every kind of file opening, and the word flow (select → define →
// highlight → remove). Any uncaught error on the way fails the test.
import { test, expect } from '@playwright/test';

/** "skip intro" now leads to what is kept on the phone and the reading voice: keep the plan, take the phone's voice, open the guide */
const skipIntro = async (page) => {
  await page.getByRole('button', { name: 'skip intro', exact: true }).click();
  for (let i = 0; i < 8; i++) {
    const guide = page.getByRole('button', { name: 'Open the short guide' });
    if (await guide.isVisible().catch(() => false)) return guide.click();
    await obNext(page);
  }
};
/** one step of the welcome: on a voice step, first choose a voice (the phone's own) */
const obNext = async (page) => {
  const phone = page.locator('.vc-kinds button', { hasText: 'The phone’s voice' });
  if (await phone.isVisible().catch(() => false)) await phone.click();
  await page.locator('.ob-cta').click();
  await page.waitForTimeout(450);
};

import path from 'node:path';
import fs from 'node:fs';

const FX = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures');
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });

const watch = (page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const noCrash = async (page) => expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0);
const openByName = async (page, name: string) => {
  for (let k = 0; k < 3 && !(await page.locator('.reader').count()); k++) {
    await page.evaluate((n) => {
      const row = [...document.querySelectorAll('.shelf-row')].find((r) => r.innerText.split('\n').some((l) => l.trim() === n));
      (row ?? document.querySelector(`[aria-label="Open ${n}"]`))?.click();
    }, name);
    await page.waitForTimeout(800);
  }
  await expect(page.locator('.reader')).toBeVisible();
};

test('onboarding with the guide, then the tour to its end', async ({ page }) => {
  test.setTimeout(60000);
  const errors = watch(page);
  await page.goto('/');
  for (let i = 0; i < 22; i++) {
    const name = page.getByRole('textbox', { name: 'Your name' });
    if (await name.isVisible().catch(() => false)) await name.fill('Ada');
    const guide = page.getByRole('button', { name: 'Open the short guide' });
    if (await guide.isVisible().catch(() => false)) {
      await guide.click();
      break;
    }
    await obNext(page);
  }
  await expect(page.getByRole('heading', { name: 'Welcome to Frogity', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.tour-next').waitFor({ timeout: 15000 });
  let steps = 0;
  while (await page.locator('.tour-next').isVisible().catch(() => false)) {
    await page.locator('.tour-next').click();
    await page.waitForTimeout(450);
    expect(++steps).toBeLessThan(15);
  }
  expect(steps).toBeGreaterThan(3);
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
  await noCrash(page);
  expect(errors).toEqual([]);
});

test('explore on my own: an empty shelf, no guide and no sample', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 22; i++) {
    const own = page.getByRole('button', { name: 'explore on my own' });
    if (await own.isVisible().catch(() => false)) {
      await own.click();
      break;
    }
    await obNext(page);
  }
  await page.waitForTimeout(800);
  expect(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().docs.length)).toBe(0);
});

test('every kind of file opens in the reader without an error', async ({ page }) => {
  test.setTimeout(120000);
  const errors = watch(page);
  await page.goto('/');
  await skipIntro(page);
  // the welcome guide is saved to the shelf before the page is reloaded
  await expect.poll(() => page.evaluate(async () => (await (await import('/src/lib/db.ts')).all('docs')).length), { timeout: 15000 }).toBe(1);
  await page.evaluate(async () => (await import('/src/lib/db.ts')).put('kv', 'tour', 'done'));
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  const files = fs.readdirSync(FX).map((f) => path.join(FX, f));
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles(files);
  await expect.poll(() => page.evaluate(async () => (await import('/src/lib/store.ts')).getState().docs.length), { timeout: 60000 }).toBeGreaterThanOrEqual(files.length + 1);
  const names = await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().docs.map((d) => d.name));
  for (const n of names) {
    await page.goto('/');
    await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
    await openByName(page, n);
    await page.waitForTimeout(1200);
    await noCrash(page);
  }
  expect(errors).toEqual([]);
});

test('select a word: define it, highlight it, tap the highlight and remove it', async ({ page }) => {
  test.setTimeout(60000);
  const errors = watch(page);
  await page.goto('/');
  await skipIntro(page);
  await page.evaluate(async () => (await import('/src/lib/db.ts')).put('kv', 'tour', 'done'));
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(FX, 'notes.md')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  const para = page.locator('.flow p').first();
  await para.dblclick();
  await page.getByRole('button', { name: 'Define' }).click();
  await expect(page.locator('.lk-save').first()).toBeVisible({ timeout: 20000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await para.dblclick();
  await page.locator('.sm-hl').first().click();
  await page.getByRole('button', { name: 'Got it' }).click({ timeout: 2000 }).catch(() => {});
  const mark = page.locator('.flow mark, .flow .hl').first();
  await expect(mark).toBeVisible();
  await mark.click();
  await page.getByRole('button', { name: /Remove/ }).click();
  await expect(page.locator('.flow mark, .flow .hl')).toHaveCount(0);
  await noCrash(page);
  expect(errors).toEqual([]);
});

test('a passage is only ever highlighted once: again is refused, overlapping joins, inside removes', async ({ page }) => {
  test.setTimeout(60000);
  const errors = watch(page);
  await page.goto('/');
  await skipIntro(page);
  await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'saves:intro', true);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(FX, 'story.txt')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.flow p')].some((p) => (p.textContent ?? '').length > 400));
  // select characters [a, b) of the first long paragraph
  const select = async (a: number, b: number) => {
    await page.evaluate(([a, b]) => {
      const p = [...document.querySelectorAll('.flow p')].find((x) => (x.textContent ?? '').length > 400)!;
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t as Text);
      const at = (off: number) => {
        for (const n of nodes) {
          if (off <= n.data.length) return [n, off] as const;
          off -= n.data.length;
        }
        return [nodes[nodes.length - 1], nodes[nodes.length - 1].data.length] as const;
      };
      const r = document.createRange();
      r.setStart(...at(a));
      r.setEnd(...at(b));
      const sel = getSelection()!;
      sel.removeAllRanges();
      sel.addRange(r);
    }, [a, b]);
    await page.waitForTimeout(450);
  };
  const stored = () => page.evaluate(async () => (await (await import('/src/lib/db.ts')).entries('marks')).filter(([, v]) => v && 'text' in v).map(([, v]) => v.text));
  const marks = () => page.evaluate(() => new Set([...document.querySelectorAll('.flow mark.hl')].map((m) => m.dataset.id)).size);

  await select(10, 40);
  await page.locator('.sm-hl').click();
  await expect.poll(stored).toHaveLength(1);
  // the same words again: nothing new
  await select(10, 40);
  await expect(page.getByRole('button', { name: 'Remove highlight' })).toBeVisible();
  await select(12, 30); // inside it, but not the same: still "remove", never a second layer
  await expect(page.getByRole('button', { name: 'Remove highlight' })).toBeVisible();
  await page.evaluate(() => getSelection()?.removeAllRanges());
  // overlapping and running on: one highlight covering both
  await select(30, 80);
  await page.locator('.sm-hl').click();
  await expect.poll(stored).toHaveLength(1);
  expect(await marks()).toBe(1);
  const joined = (await stored())[0];
  expect(joined.length).toBeGreaterThanOrEqual(65);
  // select inside it and take it away: once, and it is gone
  await select(40, 50);
  await page.getByRole('button', { name: 'Remove highlight' }).click();
  await expect.poll(stored).toHaveLength(0);
  expect(await marks()).toBe(0);
  // Undo brings it back once
  await page.locator('.frogity-toast, [role=status]').filter({ hasText: 'Undo' }).first().click();
  await expect.poll(stored).toHaveLength(1);
  // tapping it offers Remove; removing leaves nothing behind
  await page.locator('.flow mark.hl').first().click();
  await page.getByRole('button', { name: /Remove/ }).first().click();
  await expect.poll(stored).toHaveLength(0);
  expect(await marks()).toBe(0);
  expect(errors).toEqual([]);
});

test('highlights saved twice by an earlier version become one when the book opens', async ({ page }) => {
  await page.goto('/');
  await skipIntro(page);
  await page.evaluate(async () => (await import('/src/lib/db.ts')).put('kv', 'tour', 'done'));
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(FX, 'story.txt')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  const docId = await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().docs.find((d) => d.name === 'story').id);
  await page.evaluate(async (docId) => {
    const db = await import('/src/lib/db.ts');
    for (const id of ['a', 'b', 'c']) await db.put('marks', `${docId}:h:${id}`, { id, docId, text: 'a frog read a book', prefix: 'Once upon a time ', at: Date.now(), progress: 0 });
  }, docId);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.evaluate((n) => [...document.querySelectorAll('.shelf-row')].find((r) => r.innerText.includes(n))?.click(), 'story');
  await expect(page.locator('.reader')).toBeVisible();
  await expect.poll(() => page.evaluate(async (docId) => (await (await import('/src/lib/db.ts')).entries('marks')).filter(([k]) => k.startsWith(docId + ':h:')).length, docId)).toBe(1);
  expect(await page.locator('.flow mark.hl').count()).toBeGreaterThan(0);
});

// ---- Liquid: real PDFs, checked for what a reader would notice ----
const PDFS = path.join(path.dirname(new URL(import.meta.url).pathname), 'pdfs');
const liquidOf = (page, file: string) =>
  page.evaluate(async (file) => {
    const { pdfToLiquid, blocksToHtml } = await import('/src/lib/formats/liquidPdf.ts');
    const blob = await (await fetch('/__pdfs/' + file)).blob();
    const { blocks } = await pdfToLiquid(blob, () => {});
    const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/\u0001\w+\u0001/g, ' ').replace(/\s+/g, ' ').trim();
    return {
      list: blocks.filter((b) => b.t !== 'inl' && b.t !== 'page').map((b) => (b.t === 'img' ? { t: 'img', kind: b.kind, page: b.page } : { t: b.t, page: b.page, cap: !!b.cap, toc: !!b.toc, cont: !!b.cont, text: plain(b.html) })),
      html: blocksToHtml(blocks, []),
    };
  }, file);

test('Liquid: a two-column research paper reads in order, with only its real titles', async ({ page }) => {
  test.setTimeout(120000);
  await page.route('**/__pdfs/*', (r) => r.fulfill({ path: path.join(PDFS, r.request().url().split('/__pdfs/')[1]), contentType: 'application/pdf' }));
  await page.goto('/');
  const { list } = await liquidOf(page, 'tracemonkey.pdf');
  const heads = list.filter((b) => b.t === 'h').map((b) => b.text);
  for (const t of ['Abstract', '1. Introduction', '3.1 Traces', '4.1 Nesting Algorithm', '6.4 Preemption', '8. Related Work', 'References']) expect(heads).toContain(t);
  // no figure label, no bold opening of a sentence, no sentence fragment as a title
  for (const h of heads) {
    expect((h.match(/\p{L}/gu) ?? []).length, h).toBeGreaterThan(2);
    expect(h, h).not.toMatch(/\b(the|a|an|of|and|or|to|in|for|with)$/i);
  }
  // the columns of the first page are not woven together
  const abstract = list.find((b) => b.t === 'p' && b.text.startsWith('Dynamic languages such as JavaScript are more difficult'));
  expect(abstract?.text).not.toMatch(/Categories|application logic/);
  // the copyright box at the foot of the first column is not in the middle of the text
  const intro = list.find((b) => b.t === 'p' && b.text.startsWith('Dynamic languages such as JavaScript, Python'));
  expect(intro?.text).not.toMatch(/Permission to make/);
  // the benchmark table is one whole table, its column titles with it
  expect(list.filter((b) => b.t === 'img' && b.kind === 'table' && b.page === 12)).toHaveLength(1);
  expect(list.some((b) => b.t === 'p' && /^Loops Trees Traces/.test(b.text))).toBe(false);
  // captions are captions
  expect(list.find((b) => b.t === 'p' && b.text.startsWith('Figure 13.'))?.cap).toBe(true);
  // no sentence is cut in two: a paragraph starting in lower case goes on from the one before (or is marked as going on)
  for (let i = 1; i < list.length; i++) {
    const b = list[i];
    const a = list[i - 1];
    if (b.t === 'p' && !b.cap && !b.cont && /^[a-z]/.test(b.text) && a.t === 'p' && !a.cap && !/<small|^Copyright/.test(a.text)) expect(/[.!?:;)"”]$/.test(a.text), `${a.text.slice(-40)} ⟶ ${b.text.slice(0, 40)}`).toBe(true);
  }
});

test('Liquid: a list of contents stays a list, and its entries and the Contents sheet lead to the chapters themselves', async ({ page }) => {
  test.setTimeout(120000);
  await page.route('**/__pdfs/*', (r) => r.fulfill({ path: path.join(PDFS, r.request().url().split('/__pdfs/')[1]), contentType: 'application/pdf' }));
  await page.goto('/');
  const { list } = await liquidOf(page, 'pdflatex-outline.pdf');
  const entries = list.filter((b) => b.toc);
  expect(entries.length).toBeGreaterThanOrEqual(9);
  expect(list.filter((b) => b.t === 'h' && /^Contents$/.test(b.text))).toHaveLength(1);
  // in the reader
  await skipIntro(page);
  await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'lq-intro', true);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(PDFS, 'pdflatex-outline.pdf')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Got it' }).click({ timeout: 3000 }).catch(() => {});
  await expect.poll(() => page.evaluate(async () => {
    const st = (await import('/src/lib/store.ts')).getState();
    const d = st.docs.find((x) => x.kind === 'pdf');
    return d ? (await import('/src/lib/db.ts')).get('kv', 'liquid:' + d.id) : null;
  }), { timeout: 60000 }).toBe('ready');
  const clickText = (t: string) => page.evaluate((t) => {
    const el = [...document.querySelectorAll('button, [role=button], .row')].reverse().find((e) => e.textContent?.trim().startsWith(t) && e.getBoundingClientRect().width);
    (el as HTMLElement | undefined)?.click();
    return !!el;
  }, t);
  const more = () => page.evaluate(() => (document.querySelector('.reader button[aria-label="More"]') as HTMLElement | null)?.click());
  await more();
  await page.waitForTimeout(500);
  expect(await clickText('Liquid view')).toBe(true);
  await page.locator('.flow p.toc').first().waitFor({ timeout: 20000 });
  const topTitle = () => page.evaluate(() => {
    const r = document.querySelector('.reader-scroll')!.getBoundingClientRect();
    const h = [...document.querySelectorAll('.flow h2, .flow h3, .flow h4')].find((e) => {
      const b = e.getBoundingClientRect();
      return b.top >= r.top - 4 && b.top < r.top + 140;
    });
    return h?.textContent ?? '';
  });
  // an entry of the book's own list of contents
  await page.locator('.flow p.toc', { hasText: 'Baz' }).nth(1).click();
  await page.waitForTimeout(700);
  expect(await topTitle()).toMatch(/Baz/);
  // the Contents sheet: to the chapter's title, not the top of its page
  await page.evaluate(() => document.querySelector('.reader-scroll')!.scrollTo(0, 0));
  await more();
  await page.waitForTimeout(500);
  await clickText('Contents');
  await page.waitForTimeout(700);
  await page.locator('.sheet .toc-item', { hasText: 'Bar' }).nth(1).click();
  await page.waitForTimeout(800);
  expect(await topTitle()).toMatch(/Bar/);
});

// ---- reading: the place is kept, bookmarks show on the bar, the end needs a deliberate pull ----
const longBook = () =>
  Array.from({ length: 40 }, (_, c) => `## Chapter ${c + 1}\n\n` + Array.from({ length: 12 }, (_, p) => `Paragraph ${p + 1} of chapter ${c + 1}. ` + 'The river ran slowly past the mill, and the miller watched it. '.repeat(6)).join('\n\n')).join('\n\n');

async function openFresh(page) {
  await page.goto('/');
  await skipIntro(page);
  await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'saves:intro', true);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
}
const bar = (page) => page.evaluate(() => Number(document.querySelector('.scrub[role=slider]')?.getAttribute('aria-valuenow') ?? -1));
const clickText = (page, t: string) =>
  page.evaluate((t) => {
    const el = [...document.querySelectorAll('button, [role=button], .row')].reverse().find((e) => e.textContent?.trim().startsWith(t) && e.getBoundingClientRect().width);
    (el as HTMLElement | undefined)?.click();
    return !!el;
  }, t);
const more = (page) => page.evaluate(() => (document.querySelector('.reader button[aria-label="More"]') as HTMLElement | null)?.click());

test('a bookmark shows on the bar, and closing with Back and reopening comes back to the same place', async ({ page }) => {
  test.setTimeout(90000);
  await openFresh(page);
  const id = await page.evaluate(async (text) => (await (await import('/src/lib/library.ts')).importText(text, 'Long book')).id, longBook());
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.evaluate(() => ([...document.querySelectorAll('.shelf-row')].find((r) => r.textContent?.includes('Long book')) as HTMLElement | undefined)?.click());
  await page.locator('.flow p').first().waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const sc = document.querySelector('.reader-scroll')!;
    sc.scrollTop = 0.4 * (sc.scrollHeight - sc.clientHeight);
    sc.dispatchEvent(new Event('scroll'));
  });
  await page.waitForTimeout(1200);
  await page.mouse.click(195, 420);
  await page.waitForTimeout(500);
  expect(Math.abs((await bar(page)) - 40)).toBeLessThanOrEqual(2);
  await more(page);
  await page.waitForTimeout(400);
  expect(await clickText(page, 'Bookmark this spot')).toBe(true);
  await expect(page.locator('.scrub-mark')).toHaveCount(1);
  // the phone's Back (not the on-screen arrow) saves where the reader is, not where the book was opened
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
  const saved = await page.evaluate(async (id) => (await import('/src/lib/store.ts')).getState().docs.find((d) => d.id === id).progress, id);
  expect(Math.abs(saved - 0.4)).toBeLessThan(0.03);
  await page.evaluate(() => ([...document.querySelectorAll('.shelf-row')].find((r) => r.textContent?.includes('Long book')) as HTMLElement | undefined)?.click());
  await page.locator('.flow p').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(2500);
  await page.mouse.click(195, 420);
  await page.waitForTimeout(500);
  expect(Math.abs((await bar(page)) - 40)).toBeLessThanOrEqual(2);
  await expect(page.locator('.scrub-mark')).toHaveCount(1);
  // the chapters are marked along the bar too, as a few calm marks (never closer than about a twelfth of the bar)
  const ticks = await page.locator('.scrub-tick').count();
  expect(ticks).toBeGreaterThan(4);
  expect(ticks).toBeLessThanOrEqual(12);
});

test('reaching the end finishes nothing; only a pull past it, held, finishes the book', async ({ page }) => {
  test.setTimeout(90000);
  await openFresh(page);
  const id = await page.evaluate(async (text) => (await (await import('/src/lib/library.ts')).importText(text, 'Long book')).id, longBook());
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.evaluate(() => ([...document.querySelectorAll('.shelf-row')].find((r) => r.textContent?.includes('Long book')) as HTMLElement | undefined)?.click());
  await page.locator('.flow p').first().waitFor();
  await page.waitForTimeout(1500);
  // scroll to the very end, as a reader does: the last pieces of a long book load on the way, so keep going until the end stays put
  const toEnd = () =>
    page.evaluate(async () => {
      const sc = document.querySelector('.reader-scroll')!;
      let h = -1;
      for (let k = 0; k < 40 && (sc.scrollHeight !== h || sc.scrollHeight - sc.clientHeight - sc.scrollTop > 60); k++) {
        h = sc.scrollHeight;
        sc.scrollTop = sc.scrollHeight;
        sc.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 400));
      }
    });
  await toEnd();
  await page.waitForTimeout(2500);
  expect(await page.evaluate(async (id) => (await import('/src/lib/store.ts')).getState().docs.some((d) => d.id === id && !d.finished), id)).toBe(true);
  const pull = (hold: number) =>
    page.evaluate(async (hold) => {
      const sc = document.querySelector('.reader-scroll')!;
      const t = (y: number) => new Touch({ identifier: 1, target: sc, clientX: 200, clientY: y });
      const fire = (type: string, y: number) => sc.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t(y)], changedTouches: [t(y)], bubbles: true }));
      fire('touchstart', 700);
      for (let k = 1; k <= 20; k++) {
        fire('touchmove', 700 - k * 16);
        await new Promise((r) => setTimeout(r, 16));
      }
      await new Promise((r) => setTimeout(r, hold));
      fire('touchend', 380);
    }, hold);
  await pull(150);
  await page.waitForTimeout(1000);
  await expect(page.locator('.reader')).toBeVisible();
  const state = () => page.evaluate(() => {
    const sc = document.querySelector('.reader-scroll')!;
    const box = sc.getBoundingClientRect();
    const kids = [...document.querySelectorAll('.flow > *')];
    const last = kids[kids.length - 1]?.getBoundingClientRect();
    return { left: Math.round(sc.scrollHeight - sc.clientHeight - sc.scrollTop), client: sc.clientHeight, boxBottom: Math.round(box.bottom), lastBottom: last && Math.round(last.bottom), lastTag: kids[kids.length - 1]?.className, pulling: sc.className };
  });
  await toEnd();
  const before = await state();
  await pull(1500);
  const shown = await page.locator('.fl-row').first().isVisible().catch(() => false) || (await page.locator('.fl-row').first().waitFor({ timeout: 5000 }).then(() => true, () => false));
  if (!shown) console.log('END PULL DIAG', JSON.stringify({ before, after: await state(), finished: await page.evaluate(async (id) => (await import('/src/lib/store.ts')).getState().docs.find((d) => d.id === id)?.finished ?? 'gone', id) }));
  expect(shown).toBe(true);
});

test('Liquid: a book without a contents page is given one at its start, each entry leading to its part', async ({ page }) => {
  test.setTimeout(120000);
  await openFresh(page);
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(PDFS, 'tracemonkey.pdf')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Got it' }).click({ timeout: 3000 }).catch(() => {});
  await expect.poll(() => page.evaluate(async () => {
    const st = (await import('/src/lib/store.ts')).getState();
    const d = st.docs.find((x) => x.kind === 'pdf');
    return d ? (await import('/src/lib/db.ts')).get('kv', 'liquid:' + d.id) : null;
  }), { timeout: 60000 }).toBe('ready');
  await more(page);
  await page.waitForTimeout(400);
  expect(await clickText(page, 'Liquid view')).toBe(true);
  await page.locator('nav.gen-toc').waitFor({ timeout: 20000 });
  const entries = await page.locator('nav.gen-toc p.toc').allInnerTexts();
  expect(entries.length).toBeGreaterThan(15);
  expect(entries[0]).not.toMatch(/Trace-based/); // the paper's own title is not one of its parts
  expect(entries).toContain('4.1 Nesting Algorithm');
  await page.locator('nav.gen-toc p.toc', { hasText: '4.1 Nesting Algorithm' }).click();
  await page.waitForTimeout(800);
  const top = await page.evaluate(() => {
    const r = document.querySelector('.reader-scroll')!.getBoundingClientRect();
    return [...document.querySelectorAll('.flow h2, .flow h3, .flow h4')].find((e) => {
      const b = e.getBoundingClientRect();
      return b.top >= r.top - 4 && b.top < r.top + 140;
    })?.textContent;
  });
  expect(top).toBe('4.1 Nesting Algorithm');
});

test('the first book in a language asks for its voice once; the choice holds for every book in it and shows in Settings', async ({ page }) => {
  test.setTimeout(90000);
  const errors = watch(page);
  await openFresh(page);
  const es = Array.from({ length: 20 }, () => 'El viejo pescador caminaba por la playa cuando el sol se escondía detrás de las montañas. Los niños del pueblo corrían hacia él para escuchar sus historias sobre el mar.').join('\n\n');
  await page.evaluate(async (t) => {
    const lib = await import('/src/lib/library.ts');
    await lib.importText('# Primero\n\n' + t, 'Primero');
    await lib.importText('# Segundo\n\n' + t, 'Segundo');
  }, es);
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  const listen = async (name: string) => {
    await page.evaluate((n) => ([...document.querySelectorAll('.shelf-row')].find((r) => r.textContent?.includes(n)) as HTMLElement | undefined)?.click(), name);
    await page.locator('.flow p').first().waitFor();
    await page.waitForTimeout(800);
    // (online, the book's language is offered for download first: not now)
    const offer = page.getByRole('dialog', { name: /This book is in/ });
    if (await offer.isVisible().catch(() => false) || (await page.waitForTimeout(1600), await offer.isVisible().catch(() => false))) {
      await offer.getByRole('button', { name: 'Not now' }).click();
      await page.waitForTimeout(600);
    }
    if (!(await page.locator('.r-dock .seg button', { hasText: 'Listen' }).evaluate((e) => e.getBoundingClientRect().bottom < innerHeight))) await page.mouse.click(195, 420);
    await page.waitForTimeout(400);
    await page.locator('.r-dock .seg button', { hasText: 'Listen' }).click();
    await page.waitForTimeout(1200);
  };
  await listen('Primero');
  await expect(page.getByText('A voice for books in Español')).toBeVisible();
  // a woman's or a man's voice first, then which one (each with a sample), or the phone's own; nothing is kept until it is confirmed
  await page.locator('.vc-kinds button', { hasText: 'A man’s voice' }).click();
  await expect(page.getByRole('radio', { name: /^Dave/ })).toBeVisible();
  await page.locator('.vc-kinds button', { hasText: 'A woman’s voice' }).click();
  await expect(page.getByRole('radio', { name: /^Lucía/ })).toBeVisible();
  expect(await page.locator('.vc-list .voice-row').count()).toBeGreaterThan(2);
  expect(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.voiceByLang ?? {})).toEqual({ en: 'phone' }); // (English was chosen in the welcome)
  // the play button is a rounded rectangle, a little smaller than before
  const box = await page.locator('.listen-ctrl .big').boundingBox();
  expect(box!.width).toBeGreaterThan(box!.height);
  expect(box!.height).toBeLessThan(50);
  await page.locator('.vc-kinds button', { hasText: 'The phone’s voice' }).click();
  await page.getByRole('button', { name: 'Use the phone’s voice' }).click();
  await page.waitForTimeout(600);
  expect(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.voiceByLang)).toEqual({ en: 'phone', es: 'phone' });
  await page.waitForTimeout(1200);
  // another Spanish book: not asked again
  await listen('Segundo');
  await expect(page.getByText('A voice for books in Español')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
  // Settings lists it, and the voice for any language can be changed there
  await page.evaluate(() => (document.querySelector('.dock button[aria-label="Settings"]') as HTMLElement | null)?.click());
  const row = page.locator('.settings .row', { hasText: 'Voice for each language' });
  await expect(row).toContainText('Español · phone');
  await row.click();
  await expect(page.getByText('Voice for each language').last()).toBeVisible();
  await page.getByRole('radio', { name: 'Français' }).click();
  await page.locator('.vc-kinds button', { hasText: 'A woman’s voice' }).click();
  await expect(page.getByRole('radio', { name: /^Siwis/ }).first()).toBeVisible();
  await page.locator('.vc-kinds button', { hasText: 'The phone’s voice' }).click();
  await page.getByRole('button', { name: 'Use the phone’s voice' }).click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.voiceByLang)).toEqual({ en: 'phone', es: 'phone', fr: 'phone' });
  await noCrash(page);
  expect(errors).toEqual([]);
});

test('holding the bar opens the contents without moving the book; a tap on a yellow bookmark lands on it; the title shows the part you are in', async ({ page }) => {
  test.setTimeout(90000);
  const errors = watch(page);
  await openFresh(page);
  await page.evaluate(async (text) => (await import('/src/lib/library.ts')).importText(text, 'Long book'), longBook());
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await openByName(page, 'Long book');
  await page.locator('.flow p').first().waitFor();
  await page.waitForTimeout(1200);
  const scrollTo = (f: number) => page.evaluate((f) => {
    const sc = document.querySelector('.reader-scroll')!;
    sc.scrollTop = f * (sc.scrollHeight - sc.clientHeight);
    sc.dispatchEvent(new Event('scroll'));
  }, f);
  const topText = () => page.evaluate(() => {
    const sc = document.querySelector('.reader-scroll')!;
    const t = sc.getBoundingClientRect().top;
    return [...document.querySelectorAll('.flow p, .flow h2')].find((e) => e.getBoundingClientRect().bottom > t + 4)?.textContent?.slice(0, 40) ?? '';
  });
  // a bookmark at about 30%
  await scrollTo(0.3);
  await page.waitForTimeout(1200);
  await page.mouse.click(195, 420);
  await page.waitForTimeout(500);
  await page.locator('.r-top button[aria-label="Bookmark this spot"]').click();
  await page.waitForTimeout(600);
  const mark = await page.evaluate(async () => (await (await import('/src/lib/db.ts')).all('marks')).find((m) => !m.auto));
  expect(mark.block).toBeGreaterThan(0);
  // somewhere else
  await scrollTo(0.8);
  await page.waitForTimeout(1500);
  const controls = async () => {
    if (await page.locator('.r-top.hide').count()) await page.mouse.click(195, 420);
    await page.waitForTimeout(500);
  };
  await controls();
  // the title switches to the chapter you are in, and back
  const title = page.locator('.r-top .title .t1');
  await expect(title).toHaveText('Long book');
  await page.locator('.r-top .title').click();
  await expect(title).toHaveText(/^Chapter (3[0-9]|2[0-9])$/);
  await page.locator('.r-top .title').click();
  await expect(title).toHaveText('Long book');
  // hold the bar still: the contents open, the book stays where it is
  const before = await page.evaluate(() => document.querySelector('.reader-scroll')!.scrollTop);
  const bar = await page.locator('.r-dock .scrub-track').boundingBox();
  await page.mouse.move(bar!.x + bar!.width * 0.1, bar!.y + 2);
  await page.mouse.down();
  await page.mouse.move(bar!.x + bar!.width * 0.1 + 8, bar!.y + 3);
  await page.waitForTimeout(800);
  await page.mouse.up();
  await expect(page.locator('.scrub-list')).toBeVisible();
  expect(Math.abs((await page.evaluate(() => document.querySelector('.reader-scroll')!.scrollTop)) - before)).toBeLessThan(4);
  await expect(page.locator('.scrub-list button.here')).toHaveCount(1);
  await expect(page.locator('.scrub-list button.bm')).toHaveCount(1);
  // a chapter from the list
  await page.locator('.scrub-list button', { hasText: /^Chapter 12/ }).click();
  await page.waitForTimeout(1500);
  expect(await topText()).toMatch(/^(Chapter 12|Paragraph 1 of chapter 12)/);
  // a tap on the yellow dot: exactly the bookmarked paragraph
  await controls();
  const dot = await page.locator('.r-dock .scrub-mark').boundingBox();
  await page.mouse.click(dot!.x + dot!.width / 2 + 6, dot!.y + dot!.height / 2);
  await page.waitForTimeout(1800);
  expect(mark.label.startsWith(await topText())).toBe(true);
  expect(errors).toEqual([]);
});

test('a paragraph that runs over a page is one paragraph again, and ligatures written as odd letters are mended', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const t = await import('/src/reader/tidy.ts');
    const root = document.createElement('div');
    const L = String.fromCharCode(0x27d);
    root.innerHTML = `<p>always has something tear-her-down to</p><span class="pg" data-page="25"></span><p class="cont">say. She is a${L}rming it; the o${L}ce, the di${L}culty, an e${L}cient plan.</p><p>An end.</p><span class="pg" data-page="26"></span><p class="cont">But a new thought.</p>`;
    t.joinContinuations(root);
    t.fixLigatures(root);
    return { n: root.querySelectorAll('p').length, first: root.querySelector('p')!.textContent, marker: !!root.querySelector('p > .pg[data-page="25"]') };
  });
  expect(out.n).toBe(3);
  expect(out.first).toBe('always has something tear-her-down to say. She is affirming it; the office, the difficulty, an efficient plan.');
  expect(out.marker).toBe(true);
});

test('a bookmark is marked in the text itself, and with one bookmark per book a new one replaces the old', async ({ page }) => {
  test.setTimeout(90000);
  const errors = watch(page);
  await openFresh(page);
  await page.evaluate(async (text) => (await import('/src/lib/library.ts')).importText(text, 'Long book'), longBook());
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await openByName(page, 'Long book');
  await page.locator('.flow p').first().waitFor();
  await page.waitForTimeout(1200);
  const go = (f: number) => page.evaluate((f) => {
    const sc = document.querySelector('.reader-scroll')!;
    sc.scrollTop = f * (sc.scrollHeight - sc.clientHeight);
    sc.dispatchEvent(new Event('scroll'));
  }, f);
  const controls = async () => {
    if (await page.locator('.r-top.hide').count()) await page.mouse.click(195, 420);
    await page.waitForTimeout(500);
  };
  const mark = async () => {
    await controls();
    await page.locator('.r-top button[aria-label="Bookmark this spot"]').click();
    await page.waitForTimeout(600);
  };
  await go(0.2);
  await page.waitForTimeout(1000);
  await mark();
  await expect(page.locator('.flow .bm-at')).toHaveCount(1);
  await go(0.6);
  await page.waitForTimeout(1000);
  await mark();
  await expect(page.locator('.flow .bm-at')).toHaveCount(2);
  await expect(page.locator('.flow .bm-at.bm-last')).toHaveCount(1);
  // one bookmark per book: the next one moves the bookmark
  await page.evaluate(async () => (await import('/src/lib/store.ts')).updateSettings({ oneBookmark: true }));
  await go(0.8);
  await page.waitForTimeout(1000);
  await mark();
  await expect(page.locator('.flow .bm-at')).toHaveCount(1);
  expect((await page.evaluate(async () => (await (await import('/src/lib/db.ts')).all('marks')).filter((m) => !m.auto))).length).toBe(1);
  expect(errors).toEqual([]);
});

test('the reading page follows the app between light and dark, keeping the one chosen for each', async ({ page }) => {
  await openFresh(page);
  const st = () => page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.readerTheme);
  const set = (o) => page.evaluate(async (o) => (await import('/src/lib/store.ts')).updateSettings(o), o);
  await set({ appTheme: 'light' });
  await expect.poll(st).toBe('paper');
  await set({ appTheme: 'dark' });
  await expect.poll(st).toBe('night');
  await set({ readerTheme: 'dusk', readerFor: { light: 'paper', dark: 'dusk' } });
  await set({ appTheme: 'light' });
  await expect.poll(st).toBe('paper');
  await set({ appTheme: 'dark' });
  await expect.poll(st).toBe('dusk');
});

test('reaching the daily goal is said once a day', async ({ page }) => {
  await openFresh(page);
  await page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    await s.updateSettings({ dailyGoal: 5 });
    await s.addReading(5 * 60_000 + 1000);
    await s.updateSettings({ dailyGoal: 10 });
    await s.addReading(5 * 60_000 + 1000);
  });
  await page.waitForTimeout(600);
  expect(await page.getByText('Goal reached: today’s light is blinking').count()).toBe(1);
});

test('a name in the book opens on what the book has said about it; an ordinary word on its definition', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const c = await import('/src/reader/character.ts');
    const text =
      'Stately, plump Buck Mulligan came from the stairhead. He called up, and Mulligan laughed. Stephen watched. Then Mulligan shaved, and Stephen waited by the tower. ' +
      'Mr. Darcy bowed. Everyone looked at Darcy, and Mr. Darcy said nothing. Elizabeth smiled at Darcy. ' +
      '"Draw me a sheep," said the little prince. The little prince laughed. I looked at the little prince, and the little prince slept. Where was the little prince? ' +
      'Later, far ahead, Mulligan swam in the sea.';
    const upTo = text.indexOf('Later');
    const ref = c.findName(text, 'Mulligan');
    const info = c.charInfo(text, ref, upTo);
    const darcy = c.findName(text, 'Mr. Darcy');
    const prince = c.findName(text, 'the little prince');
    return {
      name: !!ref,
      word: c.findName(text, 'Stately'),
      sheep: c.findName(text, 'sheep'),
      count: info.count,
      total: info.total,
      ahead: info.passages.some((p) => p.includes('swam')),
      aka: info.aka,
      possessive: c.findName(text, 'Mulligan’s')?.name,
      full: c.findName(text, 'Buck Mulligan')?.forms,
      darcy: darcy && c.charInfo(text, darcy, upTo).count,
      prince: prince && { name: prince.name, n: c.charInfo(text, prince, upTo).count },
    };
  });
  expect(out).toEqual({ name: true, word: null, sheep: null, count: 3, total: 4, ahead: false, aka: [], possessive: 'Mulligan', full: ['Buck Mulligan', 'Mulligan'], darcy: 4, prince: { name: 'Little prince', n: 5 } });
});
