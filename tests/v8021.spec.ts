// @ts-nocheck
// What 8.0.21 mends: Froggy answers from the text without a connection, and the testers' list (goal maths, plurals, one name per
// phone voice, leaving, the privacy policy inside the app, the library's buttons, the offline news shown only to who needs it).
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-US' });

const start = async (page, extra = {}) => {
  await page.goto('/');
  await page.locator('.ob-cta').waitFor();
  await page.evaluate(async (x) => {
    const s = await import('/src/lib/store.ts');
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'saves:intro', true);
    await db.put('kv', 'tip:liquid', 1);
    await db.put('kv', 'seen:version', (await import('/src/lib/config.ts')).APP_VERSION);
    await s.updateSettings({ onboarded: true, name: 'Ana', readLangs: ['en'], dlDicts: false, dlVoices: false, voiceByLang: { es: 'phone', en: 'phone', fr: 'phone' }, ...x });
  }, extra);
  await page.reload();
  await page.locator('.home-tabs, .lib').first().waitFor();
  await page.waitForTimeout(1500);
  const wn = page.locator('.wn-foot button').last();
  if (await wn.isVisible().catch(() => false)) await wn.click();
};
const packs = async (page, ids) => {
  await page.route(/\/dicts\/.*\.(gz|json)$/, (r) => {
    const f = path.join(HERE, '../dicts', path.basename(new URL(r.request().url()).pathname));
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), headers: { 'access-control-allow-origin': '*' } }) : r.abort();
  });
  await page.evaluate(async (l) => {
    const d = await import('/src/lib/dicts.ts');
    for (const id of l) await d.installPack(id);
  }, ids);
};
const STORY = `# The Lighthouse

Marta Quiroga kept the lighthouse at Cabo Gris for thirty-one years, and in all that time the lamp had never gone dark.

Every evening she climbed the hundred and twelve steps with a can of oil, because the electric motor had failed in 1957 and nobody had come to repair it. The lighthouse stood on a promontory where two currents met, and the fishermen said that the sea there was never of one mind.

Her nephew Tomás arrived in October with a suitcase and a letter from the ministry. The letter said that the lighthouse would be automated before the spring. Marta read it twice, folded it, and used it to light the stove.

However, Tomás had seen the fishermen's boats leave before dawn, and he began to doubt the ministry. A machine could turn a lamp, but it could not notice that a boat was late. In December a storm took the harbour wall, and the lamp was the only light on forty kilometres of coast.

Marta stayed at the lamp for three nights, for example feeding it cooking oil when the paraffin ran out. On the third night Tomás counted the boats as they came in, and there were nineteen, and nineteen had left.

The ministry sent an engineer in the spring. He looked at the lamp, at the logbook, and at the nineteen names the fishermen had carved into the door. He wrote in his report that the lighthouse was obsolete, but that its removal was not recommended at present.`;

test('Froggy answers from the text: summary, questions, quiz, cards and words, with no connection and no request', async ({ page, context }) => {
  await start(page);
  await packs(page, ['en']);
  const asked = [];
  page.on('request', (r) => /pollinations|openai|groq|generativelanguage/.test(r.url()) && asked.push(r.url()));
  await context.setOffline(true);
  const a = await page.evaluate(async (text) => {
    const { ask } = await import('/src/lib/ai.ts');
    const q = (question, o = {}) => ask({ title: 'The Lighthouse', text, question, history: [], ...o });
    const out = {};
    out.sum = await q('Summarise this in a few sentences.');
    out.why = await q('Why did she climb the steps with oil?');
    out.who = await q('Who arrived in October?');
    out.none = await q('What is the price of bitcoin?');
    out.push = await q('What are the strongest objections or counter-arguments to this?');
    out.cards = await q('Make five flashcards from this');
    out.quiz = await q('Quiz me on this');
    const it = out.quiz.quiz?.items[0];
    out.right = await q(it.answer, { history: [{ role: 'user', content: 'Quiz me' }, { role: 'assistant', content: out.quiz.text, quiz: out.quiz.quiz }] });
    out.words = await q('Explain the hard or technical words', { selection: 'The lighthouse stood on a promontory and the engineer said it was obsolete.' });
    return out;
  }, STORY);
  console.log(Object.entries(a).map(([k, v]) => `## ${k}\n${v.text}`).join('\n\n'));
  for (const [k, v] of Object.entries(a)) {
    expect(v.here, k).toBe(true);
    expect(v.text.length, k).toBeGreaterThan(10);
  }
  // every quoted line is in the text, word for word
  const flat = STORY.replace(/\s+/g, ' ');
  for (const k of ['sum', 'why', 'who', 'push']) for (const s of a[k].sources) expect(flat).toContain(s);
  expect(a.why.text).toContain('electric motor had failed');
  expect(a.who.text).toContain('nephew Tomás arrived');
  expect(a.none.sources).toHaveLength(0);
  expect(a.push.text).toMatch(/However|but/);
  expect(a.right.text).toMatch(/^Right/);
  expect(a.words.text.toLowerCase()).toMatch(/promontory|obsolete/);
  expect(asked).toHaveLength(0);
});

test('Froggy in the reader: opens without asking for anything, answers offline, and the quiz goes on by tapping', async ({ page, context }) => {
  await start(page);
  await page.evaluate(async (t) => (await import('/src/lib/library.ts')).importText(t, 'The Lighthouse'), STORY);
  await page.reload();
  await page.waitForTimeout(1200);
  await page.locator('.hero-cta .pill').click();
  await page.locator('.flow').first().waitFor();
  await page.waitForTimeout(800);
  await context.setOffline(true);
  await page.getByRole('button', { name: /^(more|options|menu)/i }).last().click();
  await page.getByText('Ask Froggy').first().click();
  await page.locator('.ask-chips button').first().waitFor();
  await page.locator('.ask-input input').fill('Quiz me on this');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) {
    await expect(page.locator('.ask-msg.assistant')).toHaveCount(i + 1);
    await page.locator('.ask-chips.follow button').first().click();
  }
  await expect(page.locator('.ask-msg.assistant').last()).toContainText('of 3');
  await expect(page.locator('.ask-msg.err')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/froggy.png' });
});

test('the goal counts what was read, and one minute is one minute everywhere', async ({ page }) => {
  await start(page, { dailyGoal: 15 });
  await page.evaluate(async (t) => {
    const l = await import('/src/lib/library.ts');
    await l.importText(t, 'The Lighthouse');
    const s = await import('/src/lib/store.ts');
    await s.addReading(80_000);
    await s.addReading(20_000, undefined, true);
  }, STORY);
  await expect(page.locator('.streak-strip')).toContainText('1 min read · 14 to go');
  await page.locator('.streak-strip .t').click();
  await expect(page.locator('.bubble-line')).toContainText('1/15');
  await page.locator('.streak-sheet, [role=dialog]').getByRole('button', { name: 'more', exact: true }).click();
  const tiles = page.locator('.tile');
  await expect(tiles.filter({ hasText: /^\s*read/i }).first()).toContainText('1 min today');
  await expect(tiles.filter({ hasText: /listened/i }).first()).toContainText('under a minute today');
  await expect(page.getByText('none today')).toHaveCount(0);
  // the reminder asks for what is left
  const body = await page.evaluate(async () => (await import('/src/lib/reminderWords.ts')).reminderBody({ lang: 'en', name: '', streak: 0, left: 6, goal: 15, total: 3, hour: 20, day: 0, tomorrow: false }));
  expect(body).toContain('6 minutes');
});

test('settings: one version, "1 document", the privacy policy inside the app, rating and feedback', async ({ page }) => {
  await start(page);
  await page.evaluate(async (t) => {
    const s = await import('/src/lib/store.ts');
    for (const d of [...s.getState().docs]) await s.removeDoc(d.id);
    await (await import('/src/lib/library.ts')).importText(t, 'One');
  }, STORY);
  await page.locator('.dock button').last().click();
  const st = page.locator('.settings');
  await st.waitFor();
  await expect(st).toContainText(/1 document ·/);
  await expect(st).toContainText('8.0.21');
  await expect(st).not.toContainText('8o');
  await expect(st.getByText('Rate this app')).toHaveCount(1);
  await st.getByText('Privacy policy').click();
  const pp = page.locator('.privacy');
  await expect(pp).toContainText('Your library stays on your phone');
  await expect(pp).toContainText('aeroxlabs@gmail.com');
  await expect(pp.locator('table')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/privacy.png' });
  await page.keyboard.press('Escape');
  await st.getByText('Send feedback or report a problem').click();
  await expect(page.locator('.rate-stars')).toBeVisible();
});

test('leaving asks once, and can be told not to', async ({ page }) => {
  await start(page);
  const back = () => page.evaluate(() => window.dispatchEvent(new Event('frogity:exit')));
  await back();
  const sheet = page.locator('.exit-ask');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Stay' }).click();
  await expect(sheet).toHaveCount(0);
  await back();
  await sheet.locator('.toggle').click();
  await sheet.getByRole('button', { name: 'Leave' }).click();
  await expect.poll(() => page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.askExit)).toBe(false);
  await page.waitForTimeout(500);
  await back();
  await page.waitForTimeout(400);
  await expect(sheet).toHaveCount(0);
});

test('each voice of the phone is listed once, with its own name', async ({ page }) => {
  await start(page);
  const v = await page.evaluate(async () => {
    const { phoneVoices } = await import('/src/ui/VoiceChooser.tsx');
    // what Android really gives: every voice of a country under the same name
    const ids = ['en-US-language', 'en-us-x-iol-local', 'en-us-x-iol-network', 'en-us-x-tpf-local', 'en-us-x-sfg-network', 'en-gb-x-rjs-local', 'en-gb-x-rjs-network', 'en-GB-language', 'es-es-x-eea-local'];
    const all = ids.map((id, i) => ({ id, name: /gb/i.test(id) ? 'English United Kingdom' : /es-/.test(id) ? 'Spanish Spain' : 'English United States', lang: /gb/i.test(id) ? 'en-GB' : /es-/.test(id) ? 'es-ES' : 'en-US', index: i, score: 10, natural: false }));
    return { en: phoneVoices(all, 'en').map((x) => [x.title, x.id, x.index]), web: phoneVoices([{ id: 'a', name: 'Google US English', lang: 'en-US', score: 1 }, { id: 'b', name: 'Microsoft Aria', lang: 'en-US', score: 2 }], 'en').map((x) => x.title) };
  });
  const names = v.en.map((x) => x[0]);
  expect(new Set(names).size).toBe(names.length);
  expect(v.en.map((x) => x[1]).sort()).toEqual(['en-gb-x-rjs-local', 'en-us-x-iol-local', 'en-us-x-sfg-network', 'en-us-x-tpf-local']);
  expect(v.en.find((x) => x[1] === 'en-gb-x-rjs-local')[2]).toBe(5);
  expect(names).toContain('United States · voice 1');
  expect(v.web).toEqual(['Aria', 'US English']);
});

test('the library’s buttons cover nothing that can be read', async ({ page }) => {
  await start(page);
  await page.evaluate(async (t) => {
    const l = await import('/src/lib/library.ts');
    for (const n of ['One', 'Two', 'Three']) await l.importText(t, n);
  }, STORY);
  await page.waitForTimeout(600);
  // what lies behind the buttons is the plain page, all along the row
  const clear = await page.evaluate(() => {
    const d = document.querySelector('.dock');
    const s = getComputedStyle(d, '::before');
    return { w: parseFloat(s.width), bg: s.backgroundImage };
  });
  expect(clear.w).toBeGreaterThanOrEqual(390);
  expect(clear.bg).toContain('gradient');
  await page.screenshot({ path: 'test-results/dock.png' });
});

test('the offline news stays out of the way of someone who is always online', async ({ page, context }) => {
  const now = Date.now();
  const feed = { v: 2, date: '2026-12-30', generated: new Date(now).toISOString(), sources: { b: { name: 'Open News', region: 'UK', domain: 'news.test', kind: 'public', lean: 0, about: '' } }, news: [{ id: 's1', title: 'Story', summary: 'A summary long enough to be read by someone.', image: '', time: now, topic: 'world', sources: [{ id: 'b', title: 'x', url: 'https://news.test/1' }] }], local: {}, reads: [] };
  await context.route(/daily\.json/, (r) => r.fulfill({ json: feed, headers: { 'access-control-allow-origin': '*' } }));
  await start(page);
  await page.getByRole('tab', { name: /interesting/ }).click();
  await page.locator('.int-hello').waitFor();
  await page.waitForTimeout(800);
  await expect(page.locator('.int-off')).toHaveCount(0);
  await expect(page.locator('.int-off-end')).toHaveCount(1);
  // the connection goes: now it is offered, and it can be sent away for a while
  await context.setOffline(true);
  await expect(page.locator('.int-off')).toBeVisible();
  await context.setOffline(false);
  await page.locator('.int-off-x').click();
  await expect(page.locator('.int-off')).toHaveCount(0);
});

test('no em dashes in the interface', async ({ page }) => {
  await start(page);
  const bad = await page.evaluate(async () => {
    const out = [];
    for (const [m, k] of [['/src/lib/i18n-new.ts', 'NEW'], ['/src/lib/i18n-more.ts', 'MORE'], ['/src/lib/i18n-extra.ts', 'EXTRA'], ['/src/lib/i18n-es.ts', 'ES'], ['/src/lib/i18n-fr.ts', 'FR']]) for (const row of (await import(m))[k]) for (const s of row) if (s.includes('—')) out.push(s);
    return out;
  });
  expect(bad).toEqual([]);
});

test('the voice engine is reached through a plugin that, like Capacitor’s, answers to any name at all', async ({ page }) => {
  await page.addInitScript(() => {
    const names = ['es_ES-davefx-medium.onnx', 'es_ES-davefx-medium.onnx.json', 'piper_phonemize.wasm', 'piper_phonemize.data'];
    const own = {
      info: async () => ({ available: true, why: '', threads: 4, dir: '/x', files: names.map((name) => ({ name, size: 5_000_000 })) }),
      addListener: async () => ({ remove() {} }),
    };
    // (`then` included: never settled, as in a plugin on the phone)
    window.__voicePlugin = new Proxy(own, { get: (t, k) => t[k] ?? (() => new Promise(() => {})) });
  });
  await start(page);
  const stored = await page.evaluate(async () => {
    const n = await import('/src/lib/neural.ts');
    return Promise.race([n.neuralStored(), new Promise((r) => setTimeout(() => r('no answer'), 5000))]);
  });
  expect(stored).toContain('es_ES-davefx-medium');
});

test('PDFs open on an older phone, whose browser lacks what the PDF engine expects', async ({ page }) => {
  await page.addInitScript(() => {
    delete Promise.withResolvers;
    delete AbortSignal.any;
    // the same inside the worker
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(u, o) {
        const src = `delete Promise.withResolvers; delete AbortSignal.any; await import(${JSON.stringify(new URL(String(u), location.href).href)});`;
        super(/pdf\.worker/.test(String(u)) ? URL.createObjectURL(new Blob([src], { type: 'text/javascript' })) : u, o);
      }
    };
  });
  await start(page);
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(HERE, 'pdfs/justified-es.pdf')]);
  await expect(page.locator('.textLayer span').first()).toBeVisible({ timeout: 20000 });
});
