// @ts-nocheck
// What 8.0.20 mends: words marked where they are printed, looked up in the book's own language with trustworthy translations, the
// day's news kept for offline within its limit, and a natural voice that comes back after the phone's voice stood in.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES' });

const fresh = async (page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'saltar introducción' }).click();
  for (let i = 0; i < 9; i++) {
    const guide = page.getByRole('button', { name: /guía/i });
    if (await guide.isVisible().catch(() => false)) {
      await guide.click();
      break;
    }
    const phone = page.locator('.vc-kinds button').last();
    if (await phone.isVisible().catch(() => false)) await phone.click();
    await page.locator('.ob-cta').click();
    await page.waitForTimeout(450);
  }
  await expect.poll(() => page.evaluate(async () => (await (await import('/src/lib/db.ts')).all('docs')).length), { timeout: 15000 }).toBe(1);
  await page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'saves:intro', true);
    await db.put('kv', 'tip:liquid', 1);
    await s.updateSettings({ readLangs: ['es', 'en'], dlDicts: false, dlVoices: false, voiceByLang: { es: 'phone', en: 'phone' } });
  });
  await page.reload();
  await page.locator('input[type=file][multiple]:not([capture])').waitFor({ state: 'attached', timeout: 10000 });
};
const packs = async (page, ids: string[]) => {
  await page.route(/\/dicts\/.*\.(gz|json)$/, (r) => {
    const f = path.join(HERE, '../dicts', path.basename(new URL(r.request().url()).pathname));
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), headers: { 'access-control-allow-origin': '*' } }) : r.abort();
  });
  await page.evaluate(async (l) => {
    const d = await import('/src/lib/dicts.ts');
    for (const id of l) await d.installPack(id);
  }, ids);
};

// (as sharp as a phone's screen: on an ordinary one the browser rounds the letters to whole dots and there is nothing exact to compare)
test.describe('on a phone’s screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
test('original pages: every word is marked where it is printed, and looked up as Spanish', async ({ page }) => {
  test.setTimeout(90000);
  await fresh(page);
  await packs(page, ['es', 'es_en']);
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(HERE, 'pdfs/justified-es.pdf')]);
  await page.locator('.textLayer span').first().waitFor({ timeout: 20000 });
  // the canvas under each word is asked where the ink is: a marked word starts and ends beside ink and has a gap on both sides
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('.textLayer span > i').length), { timeout: 15000 }).toBeGreaterThan(10);
  const where = () => page.evaluate(() => {
    const tl = document.querySelector('.textLayer');
    const cv = tl.parentElement.querySelector('canvas:not(.pv)');
    const cr = cv.getBoundingClientRect();
    const k = cv.width / cr.width;
    const cx = cv.getContext('2d');
    let bad = 0;
    let n = 0;
    const w = document.createTreeWalker(tl, 4);
    while (w.nextNode())
      for (const m of w.currentNode.data.matchAll(/[\p{L}]{4,}/gu)) {
        const r = document.createRange();
        r.setStart(w.currentNode, m.index);
        r.setEnd(w.currentNode, m.index + m[0].length);
        const b = r.getBoundingClientRect();
        const per = b.width / m[0].length;
        const ink = (x) => {
          const d = cx.getImageData(Math.round((x - cr.left) * k), Math.round((b.top + b.height * 0.2 - cr.top) * k), 1, Math.max(1, Math.round(b.height * 0.7 * k))).data;
          let s = 0;
          for (let i = 0; i < d.length; i += 4) s = Math.max(s, 255 - d[i]);
          return s > 90;
        };
        const some = (a, z) => {
          for (let x = a; x <= z; x += 0.5) if (ink(x)) return true;
          return false;
        };
        n++;
        if (!some(b.left - per * 0.1, b.left + per * 0.5) || !some(b.right - per * 0.6, b.right + per * 0.1)) bad++;
      }
    return { n, bad };
  });
  // (asked again while the picture of the page is still being drawn)
  await expect.poll(async () => (await where()).n, { timeout: 15000 }).toBeGreaterThan(60);
  await expect.poll(async () => (await where()).bad, { timeout: 15000 }).toBeLessThanOrEqual(1);
  const tip = page.getByRole('button', { name: 'Entendido' });
  if (await tip.isVisible().catch(() => false)) await tip.click();
  await expect(tip).toHaveCount(0);
  // hold "maestro": that word, whole
  const at = await page.evaluate(() => {
    const w = document.createTreeWalker(document.querySelector('.textLayer'), 4);
    while (w.nextNode()) {
      const i = w.currentNode.data.indexOf('maestro');
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(w.currentNode, i);
      r.setEnd(w.currentNode, i + 7);
      const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
  });
  const word = await page.evaluate(async ({ x, y }) => (await import('/src/reader/dom.ts')).wordAt(x, y)?.word, at);
  expect(word).toBe('maestro');
  await page.evaluate(async ({ x, y }) => {
    const r = (await import('/src/reader/dom.ts')).wordAt(x, y).range;
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }, at);
  await page.locator('.selmenu .sm-word').click();
  await expect(page.locator('.lookup')).toContainText('Persona que enseña');
  await expect(page.locator('.lookup')).toContainText('sustantivo');
});
});

test('dictionary: Spanish stays Spanish, forms lead to their word, translations are the everyday ones', async ({ page }) => {
  test.setTimeout(90000);
  await fresh(page);
  await packs(page, ['es', 'en', 'en_es', 'es_en']);
  const r = await page.evaluate(async () => {
    const l = await import('/src/lib/lookup.ts');
    const t = async (w) => (await l.translate(w, 'en', 'es'))?.words ?? [];
    return {
      insultan: await l.define('insultan', 'es'),
      red: await l.define('red', 'es'),
      vino: await l.define('vino', 'es'),
      desenlace: await l.define('desenlace', 'es'),
      tr: { run: await t('run'), house: await t('house'), child: await t('child'), tired: await t('tired'), walk: await t('walked'), leaf: await t('leaf'), window: await t('window') },
    };
  });
  expect(r.insultan.meanings[0]).toMatchObject({ pos: 'verbo', base: 'insultar' });
  expect(r.red.meanings[0].pos).toBe('sustantivo');
  expect(r.vino.meanings[0].defs[0].d).toMatch(/Bebida/);
  expect(r.vino.meanings.at(-1).base).toBe('venir');
  expect(JSON.stringify(r.desenlace)).not.toMatch(/[₀-₉]/);
  expect(r.tr.run[0]).toBe('correr');
  expect(r.tr.house[0]).toBe('casa');
  expect(r.tr.child[0]).toBe('niño');
  expect(r.tr.tired[0]).toBe('cansado');
  expect(r.tr.walk).toContain('caminar');
  expect(r.tr.leaf[0]).toBe('hoja');
  expect(r.tr.window[0]).toBe('ventana');
  expect(r.tr.run.join()).not.toMatch(/apeonar|candidat/);
});

test('news for offline: saved on request, read without a connection, never over its limit, gone when turned off', async ({ page, context }) => {
  test.setTimeout(60000);
  const now = Date.now();
  const png = fs.readFileSync(path.join(HERE, 'fixtures/photo.png'));
  const story = (i) => ({ id: 's' + i, title: `Story number ${i}`, summary: `The summary of story ${i}, which is long enough to be read.`, image: `https://pics.test/${i}.png`, imageFrom: 'Test', time: now, topic: i % 2 ? 'world' : 'science', sources: [{ id: 'a', title: 'x', url: `https://paywall.test/${i}` }, { id: 'b', title: 'x', url: `https://news.test/${i}` }] });
  const feed = { v: 2, date: '2026-12-22', generated: new Date(now).toISOString(), sources: { a: { name: 'Paywall', region: 'UK', domain: 'paywall.test', kind: 'commercial', lean: 0, about: '' }, b: { name: 'Open News', region: 'UK', domain: 'news.test', kind: 'public', lean: 0, about: '' } }, news: Array.from({ length: 20 }, (_, i) => story(i)), local: { es: [story(100), story(101)] }, reads: [{ id: 'r1', kind: 'long', source: 'b', title: 'A long read', summary: 'Long.', image: '', url: 'https://news.test/long' }] };
  const h = { 'access-control-allow-origin': '*' };
  await context.route(/daily\.json/, (r) => r.fulfill({ json: feed, headers: h }));
  await context.route('https://pics.test/**', (r) => r.fulfill({ body: png, contentType: 'image/png', headers: h }));
  await context.route('https://paywall.test/**', (r) => r.fulfill({ body: '<article><p>Subscribe.</p></article>', contentType: 'text/html', headers: h }));
  await context.route('https://news.test/**', (r) => r.fulfill({ body: `<html><head><title>T</title></head><body><article><h1>T</h1>${'<p>The full text of the article, told at some length so that it is worth reading.</p>'.repeat(12)}<img src="https://pics.test/1.png"></article></body></html>`, contentType: 'text/html', headers: h }));
  await fresh(page);
  await page.evaluate(() => localStorage.setItem('home', 'es'));
  // (nothing is fetched until it is asked for)
  const st = () => page.evaluate(async () => {
    const i = await (await import('/src/lib/newsStore.ts')).savedInfo();
    return { bytes: i.bytes, n: i.articles, keys: [...i.keys] };
  });
  expect((await st()).n).toBe(0);
  await page.getByRole('tab', { name: /interesante/ }).click();
  await page.locator('.int-off, .int-off-end').first().click();
  await expect(page.locator('.int-off')).toContainText('Guardado', { timeout: 20000 });
  const a = await st();
  expect(a.n).toBeGreaterThan(14);
  expect(a.keys.some((k) => k.startsWith('i:'))).toBe(true);
  expect(a.keys.some((k) => k.includes('paywall'))).toBe(false);
  expect(a.bytes).toBeLessThan(6_000_000);
  await page.screenshot({ path: 'test-results/offline-news.png' });
  // no connection: the story opens in full, from the outlet that could be read
  await context.unroute('https://news.test/**');
  await context.unroute('https://pics.test/**');
  await context.setOffline(true);
  await page.locator('.int-seg button, .int-seg [role=tab]').filter({ hasText: /news|noticias/i }).first().click();
  await page.locator('.reel .reel-act .pill.ghost').first().click();
  await expect(page.locator('.int-detail .article')).toContainText('The full text of the article');
  await context.setOffline(false);
  // the limit holds, and turning it off leaves nothing
  const after = await page.evaluate(async () => {
    const s = await import('/src/lib/newsStore.ts');
    for (let i = 0; i < 12; i++) await s.putSaved('a:big' + i, 'x', 3_000_000, true);
    await s.tidyNews();
    const full = (await s.savedInfo()).bytes;
    await (await import('/src/lib/offlineNews.ts')).setOfflineNews(false);
    return { full, off: (await s.savedInfo()).bytes };
  });
  expect(after.full).toBeLessThanOrEqual(25_000_000);
  expect(after.off).toBe(0);
});

test('stats: the headphones beside the time listened are the size of the text', async ({ page }) => {
  await fresh(page);
  await page.evaluate(async () => {
    await (await import('/src/lib/store.ts')).addReading(120000, undefined, true);
  });
  await page.getByRole('button', { name: 'Racha y estadísticas' }).click();
  // (nothing in English on a Spanish screen)
  await expect(page.locator('.bubble-cap')).toContainText('0 luces en tu mapa');
  await expect(page.locator('.bubble-cap')).toContainText('para la luz de hoy');
  await page.locator('.bubble-more').click();
  const icon = page.locator('.daychart-heard svg');
  await icon.waitFor();
  const b = await icon.boundingBox();
  expect(b.width).toBeLessThan(16);
  expect(b.height).toBeLessThan(16);
  expect((await page.locator('.daychart-head').boundingBox()).height).toBeLessThan(26);
  await page.locator('.daychart').scrollIntoViewIfNeeded();
  await page.locator('.daychart').screenshot({ path: 'test-results/daychart.png' });
});

test('a voice whose download was cut off does not count as being on the phone', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const n = await import('/src/lib/neural.ts');
    const root = await navigator.storage.getDirectory();
    const put = async (dir, name, bytes) => {
      const h = await (await root.getDirectoryHandle(dir, { create: true })).getFileHandle(name, { create: true });
      if (bytes) {
        const w = await h.createWritable();
        await w.write(new Uint8Array(bytes));
        await w.close();
      }
    };
    await put('piper-rt', 'rt.ok', 1);
    await put('piper', 'es_ES-davefx-medium.onnx.json', 10);
    await put('piper', 'es_ES-davefx-medium.onnx', 0);
    const cut = await n.neuralStored();
    await put('piper', 'es_ES-davefx-medium.onnx', 2_000_000);
    return { cut, whole: await n.neuralStored() };
  });
  expect(r.cut).toEqual([]);
  expect(r.whole).toEqual(['es_ES-davefx-medium']);
});
