// @ts-nocheck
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

const openLibrary = async (page: import('@playwright/test').Page) => {
  await page.goto('/');
  await skipIntro(page);
  await expect(
    page.getByText('Welcome to Frogity', { exact: true }).first(),
  ).toBeVisible();
  // the home-screen tour (and the pause before it, when taps do nothing) is not what these tests are about
  await page.evaluate(async () => (await import('/src/lib/db.ts')).put('kv', 'tour', 'done'));
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
};
test('unsafe document links are inert', async ({ page }) => {
  await page.goto('/');
  expect(
    await page.evaluate(async () => {
      const m = await import('/src/lib/sanitize.ts');
      return m.sanitizeHtml(
        '<a href="jav&#x09;ascript:alert(1)">bad</a><img src=x onerror=alert(1)>',
      );
    }),
  ).not.toMatch(/javascript|jav\t|onerror/i);
});
test('concurrent document patches preserve both fields', async ({ page }) => {
  await openLibrary(page);
  expect(
    await page.evaluate(async () => {
      const s = await import('/src/lib/store.ts');
      const id = s.getState().docs[0].id;
      await Promise.all([
        s.patchDoc(id, { name: 'Concurrent title' }),
        s.patchDoc(id, { progress: 0.42 }),
      ]);
      const db = await import('/src/lib/db.ts');
      const d = await db.get('docs', id);
      return { name: d.name, progress: d.progress };
    }),
  ).toEqual({ name: 'Concurrent title', progress: 0.42 });
});
test('settings persist without debounce loss', async ({ page }) => {
  await openLibrary(page);
  await page.evaluate(async () => {
    const s = await import('/src/lib/store.ts');
    await s.updateSettings({ dailyGoal: 37 });
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  expect(
    await page.evaluate(
      async () =>
        (await import('/src/lib/store.ts')).getState().settings.dailyGoal,
    ),
  ).toBe(37);
});
test('storage denial shows recovery and retry', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Storage unavailable', 'SecurityError');
    };
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(
    'Couldn’t open your library',
  );
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});
test('note Back saves the latest edit', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: /New note/ }).click();
  await page.locator('[contenteditable]').fill('A draft that survives Back');
  await page.keyboard.press('Escape');
  expect(
    await page.evaluate(async () => {
      const s = await import('/src/lib/store.ts'),
        l = await import('/src/lib/library.ts');
      const d = s.getState().docs.find((d) => d.kind === 'fr');
      return await (await l.getFile(d.id)).text();
    }),
  ).toContain('A draft that survives Back');
});
test('delete cleans private conversation and undo restores', async ({
  page,
}) => {
  await openLibrary(page);
  expect(
    await page.evaluate(async () => {
      const s = await import('/src/lib/store.ts'),
        db = await import('/src/lib/db.ts');
      const id = s.getState().docs[0].id;
      await db.put('kv', 'froggy:' + id, { msgs: ['private'] });
      await s.removeDoc(id);
      const gone = await db.get('kv', 'froggy:' + id);
      await s.undoRemoval();
      return {
        gone: gone === undefined,
        restored: !!(await db.get('docs', id)),
      };
    }),
  ).toEqual({ gone: true, restored: true });
});
test('encrypted backup round trip and wrong password', async ({ page }) => {
  await openLibrary(page);
  expect(
    await page.evaluate(async () => {
      const b = await import('/src/lib/backup.ts');
      const zip = await b.exportBackup('review-password');
      let rejected = false;
      try {
        await b.readBackup(zip, 'wrong');
      } catch {
        rejected = true;
      }
      const backup = await b.readBackup(zip, 'review-password');
      await backup.restore();
      return { count: backup.count, rejected };
    }),
  ).toEqual({ count: 1, rejected: true });
});
test('streak handles consecutive frozen days', async ({ page }) => {
  await page.goto('/');
  expect(
    await page.evaluate(async () => {
      const s = await import('/src/lib/store.ts');
      const k = [0, 1, 2, 3].map((n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return s.dayKey(d);
      });
      const r = s.streakInfo({ [k[0]]: 60000, [k[3]]: 60000 }, [k[1], k[2]]);
      return { current: r.current, longest: r.longest };
    }),
  ).toEqual({ current: 2, longest: 2 });
});
test('Add traps focus and returns it', async ({ page }) => {
  await openLibrary(page);
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await add.click();
  await expect
    .poll(() =>
      page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')),
    )
    .toBe(true);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]'),
      ),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
});
test('French deletion messages do not break React', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openLibrary(page);
  await page.evaluate(async () => {
    (await import('/src/lib/i18n.ts')).setPref('fr');
    const s = await import('/src/lib/store.ts');
    await s.removeDoc(s.getState().docs[0].id);
    (await import('/src/ui/kit.tsx')).toast('Deleted');
  });
  await expect(page.getByRole('status')).toBeVisible();
  await page.waitForTimeout(2600);
  expect(errors).toEqual([]);
});
test('Sling practice supports keyboard and pause', async ({ page }) => {
  await page.goto('/tests/games.html');
  await page.getByText('Sling', { exact: true }).first().click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Let’s climb' }).click();
  const canvas = page.locator('canvas').last();
  await canvas.focus();
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Game paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume climb' }).click();
  await expect(page.getByRole('dialog', { name: 'Game paused' })).toHaveCount(
    0,
  );
});
test('game difficulty stays bounded and physics stays finite', async ({
  page,
}) => {
  await page.goto('/tests/games.html');
  expect(
    await page.evaluate(async () => {
      const { slingLevel, rng } = await import('/src/lib/games.ts');
      const { initSling, stepSling } = await import('/src/screens/Climb.tsx');
      const cfg = slingLevel(1000),
        s = initSling(cfg, 1000);
      for (let i = 0; i < 1500; i++) stepSling(s, cfg, 1 / 60, 390);
      const a = rng(42),
        b = rng(42);
      return {
        finite: Number.isFinite(s.frog.x) && Number.isFinite(s.frog.y),
        bounded: cfg.goal <= 8500,
        seeded: a() === b(),
      };
    }),
  ).toEqual({ finite: true, bounded: true, seeded: true });
});
test('Word climb: type a word, pause and resume keep the board', async ({ page }) => {
  await page.goto('/tests/games.html');
  await page.getByText('Word climb', { exact: true }).first().click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Let’s climb' }).click();
  for (const ch of 'crane') await page.getByRole('button', { name: ch, exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Resume climb' }).click();
  await expect(page.locator('.wd-row').first().locator('.wd-t.on')).toHaveCount(5);
});
test('spreadsheet worker parses CSV and rejects oversized input', async ({
  page,
}) => {
  await page.goto('/');
  expect(
    await page.evaluate(async () => {
      const { readSheets } = await import('/src/lib/formats/flow.ts');
      const rows = await readSheets(
        new TextEncoder().encode('name,value\nalpha,12').buffer,
        'test.csv',
      );
      let limited = false;
      try {
        await readSheets(new ArrayBuffer(25000001), 'large.csv');
      } catch {
        limited = true;
      }
      return { rows: rows[0].rows, limited };
    }),
  ).toEqual({
    rows: [
      ['name', 'value'],
      ['alpha', '12'],
    ],
    limited: true,
  });
});
test('transaction abort rolls back all records', async ({ page }) => {
  await page.goto('/');
  expect(
    await page.evaluate(async () => {
      const db = await import('/src/lib/db.ts');
      let failed = false;
      try {
        await db.batch(['kv'], (tx) => {
          tx.objectStore('kv').put('must not persist', 'review:abort');
          throw new Error('abort');
        });
      } catch {
        failed = true;
      }
      return failed && (await db.get('kv', 'review:abort')) === undefined;
    }),
  ).toBe(true);
});
test('duplicate imports reuse the existing file', async ({ page }) => {
  await openLibrary(page);
  expect(
    await page.evaluate(async () => {
      const l = await import('/src/lib/library.ts');
      const file = new Blob(['duplicate fixture'], { type: 'text/plain' });
      const a = await l.importFile(file, 'duplicate.txt'),
        b = await l.importFile(file, 'duplicate.txt');
      return a.id === b.id;
    }),
  ).toBe(true);
});
test('production web library and reader reopen offline', async ({
  page,
  context,
}) => {
  await page.goto('http://localhost:4174/');
  await skipIntro(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // (the home-screen tour would cover the shelf: this test is about working offline)
  await page.evaluate(async () => {
    const r = indexedDB.open('quire');
    await new Promise((ok) => (r.onsuccess = ok));
    const tx = r.result.transaction('kv', 'readwrite');
    tx.objectStore('kv').put('done', 'tour');
    await new Promise((ok) => (tx.oncomplete = ok));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Open Now', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Welcome to Frogity', exact: true }),
  ).toBeVisible();
});

test('Word climb scoring handles repeated letters, and words do not repeat within a year', async ({ page }) => {
  await page.goto('/tests/games.html');
  const out = await page.evaluate(async () => {
    const { scoreGuess } = await import('/src/screens/Climb.tsx');
    const { pickWord } = await import('/src/lib/games.ts');
    const { ANSWERS } = await import('/src/data/words.ts');
    localStorage.clear();
    const seen = new Map<string, number>();
    let early = 0;
    const day0 = Math.floor(Date.now() / 864e5);
    for (let d = 0; d < 500; d++) {
      for (let p = 0; p < (d % 40 === 0 ? 8 : 2); p++) {
        const w = pickWord(ANSWERS, (day0 + d) * 864e5 + 3e7);
        if (seen.has(w) && d - seen.get(w)! < 365) early++;
        seen.set(w, d);
      }
    }
    return { speed: scoreGuess('speed', 'abide').join(','), allgreen: scoreGuess('crane', 'crane').join(','), early, pool: ANSWERS.length };
  });
  expect(out.speed).toBe('miss,miss,near,miss,near');
  expect(out.allgreen).toBe('hit,hit,hit,hit,hit');
  expect(out.early).toBe(0);
  expect(out.pool).toBeGreaterThan(1000);
});

test('pulling past the end of a book finishes it and takes it off the shelf, with an Undo', async ({ page }) => {
  await page.goto('/');
  await skipIntro(page).catch(() => {});
  await page.waitForTimeout(1000);
  const text = '# End test\n\n' + Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ` + 'A sentence that goes on for a while. '.repeat(8)).join('\n\n');
  await page.locator('input[type=file]:not([capture])').first().setInputFiles({ name: 'end-test.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await page.waitForTimeout(2500);
  const reader = page.locator('.reader-scroll');
  if (!(await reader.count())) await page.getByText('End test').first().click();
  await expect(reader).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.endpull')).toHaveCount(0); // not at the end yet
  for (let i = 0; i < 8; i++) {
    await reader.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForTimeout(250);
  }
  await expect(page.locator('.endpull')).toHaveCount(0); // reaching the end shows nothing: only pulling past it does
  await page.waitForTimeout(1300);
  await reader.hover();
  await page.mouse.wheel(0, 800);
  await expect(page.locator('.finale-art')).toBeVisible(); // the ASCII celebration plays first
  await expect(page.locator('.frogity-toast')).toContainText('Undo', { timeout: 14000 });
  await expect(page.locator('.reader')).toHaveCount(0);
});

test('a long book is cut into pieces, jumps land on text, and turning pages and back leaves it whole', async ({ page }) => {
  await page.goto('/');
  await skipIntro(page).catch(() => {});
  await page.waitForTimeout(1000);
  const text = '# Long test\n\n' + Array.from({ length: 700 }, (_, i) => `Paragraph ${i}. ` + 'A sentence that goes on for a while. '.repeat(6)).join('\n\n');
  await page.locator('input[type=file]:not([capture])').first().setInputFiles({ name: 'long-test.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await page.waitForTimeout(2500);
  const reader = page.locator('.reader-scroll');
  if (!(await reader.count())) await page.getByText('Long test').first().click();
  await expect(page.locator('.flow .chunk').first()).toBeAttached({ timeout: 15000 });
  const jump = async (f: number) => {
    await reader.evaluate((el, k) => (el.scrollTop = k * (el.scrollHeight - el.clientHeight)), f);
    await page.waitForTimeout(900);
    return reader.evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      const p = [...el.querySelectorAll('.flow p')].find((x) => x.getBoundingClientRect().bottom > top + 1 && x.getBoundingClientRect().height > 0);
      return p?.textContent?.slice(0, 12) ?? '';
    });
  };
  expect(await jump(0.5)).toContain('Paragraph');
  expect(await jump(0.9)).toContain('Paragraph');
  expect(await jump(0.1)).toContain('Paragraph');
  // pages instead of scrolling: the pieces are taken away (and the page keeps working), then back again
  await page.mouse.click(206, 450);
  await page.getByRole('button', { name: /Scrolling: switch to turning pages/ }).click();
  await expect(page.locator('.flow .chunk')).toHaveCount(0, { timeout: 8000 });
  await expect(page.locator('.flow p').first()).toBeAttached();
  await page.getByRole('button', { name: /Turning pages: switch to scrolling/ }).click();
  await expect(page.locator('.flow .chunk').first()).toBeAttached({ timeout: 8000 });
});

test('a list of contents without page numbers is found once the whole book is there, and its entries are not counted as parts', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const { markContentsRuns } = await import('/src/lib/formats/liquidPdf.ts');
    const h = (html: string, page: number) => ({ t: 'h' as const, level: 2, html, page });
    const p = (html: string, page: number) => ({ t: 'p' as const, html, page });
    const blocks = [
      { t: 'page' as const, page: 1 },
      h('The Whig Interpretation of History', 1),
      h('Herbert Butterfield', 1),
      h('Preface', 1),
      h('1. Introduction', 1),
      h('2. The Underlying Assumption', 1),
      h('3. The Historical Process', 1),
      { t: 'page' as const, page: 2 },
      h('Preface', 2),
      p('The following study deals with…', 2),
      h('1. Introduction', 3),
      p('It has been said…', 3),
      h('2. THE UNDERLYING ASSUMPTION', 9),
      p('The total result…', 9),
      h('3. The Historical Process', 15),
      p('Text.', 15),
    ];
    // a paper whose title, authors and first section simply follow one another is left alone
    const paper = [h('A Study of Things', 1), h('Jane Doe and John Roe', 1), h('Abstract', 1), p('We study…', 1), h('1 Introduction', 1), p('Text', 1)];
    markContentsRuns(blocks as never);
    markContentsRuns(paper as never);
    return {
      book: blocks.map((b) => (b.t === 'page' ? '-' : `${b.t}${(b as { toc?: boolean }).toc ? '*' : ''}`)).join(' '),
      paper: paper.map((b) => `${b.t}${(b as { toc?: boolean }).toc ? '*' : ''}`).join(' '),
    };
  });
  expect(out.book).toBe('- h h p* p* p* p* - h p h p h p h p');
  expect(out.paper).toBe('h h h p h p');
});

test('a book is converted once: its Liquid view comes back with the library after the web storage is wiped', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('vault:test', '1'));
  await page.reload();
  await page.getByRole('button', { name: 'skip intro', exact: true }).waitFor();
  await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    await db.put('kv', 'settings', { name: 'reader' });
    await db.put('cache', 'book1:lq16', { blocks: [{ t: 'p', html: 'kept view', page: 1 }], scanned: [] });
    await db.put('cache', 'book1:search', 'quick to make again');
    const v = await import('/src/lib/vault.ts');
    await v.flush();
  });
  // the web storage is thrown away (as Android may do), the app starts again
  await page.evaluate(() => new Promise<void>((ok) => { const r = indexedDB.deleteDatabase('quire'); r.onsuccess = r.onerror = r.onblocked = () => ok(); }));
  await page.reload();
  await page.waitForTimeout(1500);
  const back = await page.evaluate(async () => {
    const db = await import('/src/lib/db.ts');
    return { view: await db.get('cache', 'book1:lq16'), search: await db.get('cache', 'book1:search') };
  });
  expect(back.view).toEqual({ blocks: [{ t: 'p', html: 'kept view', page: 1 }], scanned: [] });
  expect(back.search).toBeUndefined();
});

test('the welcome asks for a reading voice for each language (woman, man or the phone), and a book in a new language asks again', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the dictionaries' list, as it is online
  await page.route('**/dicts/index.json', (r) =>
    r.fulfill({ json: { packs: ['en', 'es', 'fr', 'en_es', 'es_en', 'fr_en', 'en_fr'].map((id) => ({ id, from: id.split('_')[0], words: 1000, bytes: 4e6 })) } }),
  );
  await page.goto('/');
  // skipping the intro still leads to what is kept on the phone, and then the voices
  await page.getByRole('button', { name: 'skip intro', exact: true }).click();
  await expect(page.getByText('What to keep on this phone.')).toBeVisible();
  const chip = (n: string) => page.locator('.ob-keep .lang-chips button', { hasText: n });
  if ((await chip('English').getAttribute('aria-pressed')) !== 'true') await chip('English').click();
  if ((await chip('Español').getAttribute('aria-pressed')) !== 'true') await chip('Español').click();
  await page.locator('.ob-cta').click();
  await expect(page.getByRole('heading', { name: 'A voice for books in English.' })).toBeVisible();
  await expect(page.locator('.vc-how')).toBeVisible(); // how voices work, explained
  await page.waitForTimeout(1200); // (nothing is chosen for the reader in the meantime)
  await expect(page.locator('.ob-cta')).toBeDisabled(); // a choice is needed
  await expect(page.locator('.vc-kinds button.on')).toHaveCount(0);
  await page.locator('.vc-kinds button', { hasText: 'A woman’s voice' }).click();
  expect(await page.locator('.vc-list .voice-row').count()).toBeGreaterThan(20);
  await expect(page.locator('.vc-list .vplay').first()).toBeVisible(); // each with a sample
  await page.getByRole('radio', { name: /^Jenny/ }).click();
  await expect(page.locator('.ob-cta')).toHaveText(/Next · Español/);
  await page.locator('.ob-cta').click();
  await expect(page.getByRole('heading', { name: 'A voice for books in Español.' })).toBeVisible();
  await page.locator('.vc-kinds button', { hasText: 'A man’s voice' }).click();
  await page.locator('.ob-cta').click();
  await page.getByRole('button', { name: 'Open the short guide' }).click();
  await page.waitForTimeout(800);
  expect(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings.voiceByLang)).toEqual({
    en: 'neural:en_GB-jenny_dioco-medium',
    es: 'neural:es_ES-davefx-medium',
  });
  // a book in French: its dictionary and its voice are offered, and the voice is chosen the same way
  await page.evaluate(async () => {
    await (await import('/src/lib/db.ts')).put('kv', 'tour', 'done');
    const t = Array.from({ length: 20 }, () => 'Le vieux pêcheur marchait sur la plage quand le soleil se cachait derrière les montagnes. Les enfants du village couraient vers lui pour écouter ses histoires sur la mer.').join('\n\n');
    await (await import('/src/lib/library.ts')).importText('# Le pêcheur\n\n' + t, 'Le pêcheur');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
  await page.evaluate(() => ([...document.querySelectorAll('.shelf-row')].find((r) => r.textContent?.includes('Le pêcheur')) as HTMLElement | undefined)?.click());
  const offer = page.getByRole('dialog', { name: /This book is in Français/ });
  await expect(offer).toBeVisible({ timeout: 10000 });
  await expect(offer.locator('.pill', { hasText: 'Download' })).toBeDisabled(); // which voice, first
  await offer.locator('.vc-kinds button', { hasText: 'A man’s voice' }).click();
  await expect(offer.getByRole('radio', { name: /^Tom/ })).toBeVisible();
  await offer.locator('.vc-kinds button', { hasText: 'The phone’s voice' }).click();
  await offer.locator('.pill', { hasText: 'Download' }).click();
  await page.waitForTimeout(600);
  const s = await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().settings);
  expect(s.voiceByLang.fr).toBe('phone');
  expect(s.readLangs).toContain('fr');
  expect(errors).toEqual([]);
});

test('a wide table stays a table on a phone, its name column in view; references show their numbers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  const path = await import('node:path');
  await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([path.join(process.cwd(), 'tests/fixtures/parks.html')]);
  await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.flow table.tw')).toHaveCount(1, { timeout: 15000 });
  const t = await page.evaluate(() => {
    const row = document.querySelectorAll('.flow table.tw tr')[1] as HTMLElement;
    const name = row.querySelector('.tw-name') as HTMLElement;
    return { display: getComputedStyle(row).display, name: name?.textContent, sticky: getComputedStyle(name).position, long: !!row.querySelector('.tw-long'), sideways: document.documentElement.scrollWidth - innerWidth };
  });
  expect(t).toEqual({ display: 'table-row', name: 'Acadia', sticky: 'sticky', long: true, sideways: 0 });
  const refs = await page.evaluate(() => {
    const ol = [...document.querySelectorAll('.flow ol')].pop()!;
    const li = ol.querySelector('li')!;
    return { visible: getComputedStyle(li).contentVisibility !== 'auto', italic: getComputedStyle(li.querySelector('cite')!).fontStyle, left: getComputedStyle(li).textAlign };
  });
  expect(refs).toEqual({ visible: true, italic: 'normal', left: 'left' });
});

/** a long article with pictures (some without a size), lists and tables: big enough to be cut into pieces when `big` */
const longArticle = (big: boolean) => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const words = 'the park protects a wide range of habitats from coastal forests to alpine meadows and is home to many birds'.split(' ');
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 9301 + 49297) % 233280), Math.floor((seed / 233280) * n));
  const para = (n: number) => Array.from({ length: n }, () => words[rnd(words.length)]).join(' ') + '.';
  let h = '<h1>Long article</h1>';
  for (let s = 0; s < 14; s++) {
    h += `<h2>Section ${s + 1}</h2>`;
    for (let k = 0; k < 10; k++) {
      h += `<p>${para(40 + rnd(80))}</p>`;
      if (k % 4 === 1) h += `<figure><img src="data:image/png;base64,${png}" alt=""${k % 8 === 1 ? '' : ` width="320" height="${120 + rnd(140)}"`} style="width:320px"><figcaption>${para(8)}</figcaption></figure>`;
    }
    h += '<ul>' + Array.from({ length: 6 }, () => `<li>${para(12)}</li>`).join('') + '</ul>';
  }
  h += '<ol>' + Array.from({ length: big ? 480 : 80 }, () => `<li><cite>${para(15)}</cite></li>`).join('') + '</ol>';
  return Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Long article</title></head><body>${h}</body></html>`);
};
for (const big of [false, true]) {
  test(`scrolling a long article ${big ? 'cut into pieces ' : ''}never moves the text under the reader`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 390, height: 844 });
    await openLibrary(page);
    await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([{ name: `long${big ? '-big' : ''}.html`, mimeType: 'text/html', buffer: longArticle(big) }]);
    await expect(page.locator('.reader')).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => document.querySelector('.flow')!.classList.contains('win'))).toBe(big);
    // every frame: the text in the middle of the screen must have moved exactly as far as the page was scrolled
    await page.evaluate(() => {
      const sc = document.querySelector('.reader-scroll')!;
      (window as any).__shifts = [];
      let last = sc.scrollTop;
      let el: Element | null = null;
      let elTop = 0;
      const tick = () => {
        const t = sc.scrollTop;
        if (el?.isConnected) {
          const off = el.getBoundingClientRect().top - (elTop - (t - last));
          if (Math.abs(off) > 2) (window as any).__shifts.push(Math.round(off));
        }
        last = t;
        const r = sc.getBoundingClientRect();
        el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!el?.closest('.flow')) el = null;
        elTop = el ? el.getBoundingClientRect().top : 0;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.mouse.move(195, 420);
    for (let i = 0; i < 160; i++) {
      await page.mouse.wheel(0, 140);
      await page.waitForTimeout(30);
    }
    // and back up from the very end (the place where text never drawn before comes into view from above)
    await page.evaluate(() => {
      const sc = document.querySelector('.reader-scroll')!;
      sc.scrollTop = sc.scrollHeight;
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => ((window as any).__shifts = []));
    for (let i = 0; i < 160; i++) {
      await page.mouse.wheel(0, -160);
      await page.waitForTimeout(30);
    }
    expect(await page.evaluate(() => (window as any).__shifts)).toEqual([]);
  });
}

test('the Liquid view of a PDF is never left empty: emptied, lost or left half done, it comes back by itself', async ({ page }) => {
  test.setTimeout(120_000);
  await openLibrary(page);
  await page.evaluate(async () => { const db = await import('/src/lib/db.ts'); await db.put('kv', 'lq-intro', true); await db.put('kv', 'tip:liquid', 1); });
  const pdf = new URL('./pdfs/tracemonkey.pdf', import.meta.url).pathname;
  const open = async () => {
    await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
    await page.locator('input[type=file][multiple]:not([capture])').setInputFiles([pdf]);
    await page.locator('.reader').waitFor();
    await page.getByRole('button', { name: 'Got it' }).click({ timeout: 1500 }).catch(() => {});
  };
  const text = () => page.evaluate(() => (document.querySelector('.flow')?.textContent ?? '').trim().length);
  await open();
  await page.evaluate(() => document.querySelector<HTMLElement>('.reader button[aria-label="More"]')?.click());
  await page.getByRole('button', { name: /Liquid view/ }).first().click();
  const id = await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().docs.find((d) => d.kind === 'pdf').id);
  await expect.poll(() => page.evaluate(async (id) => (await import('/src/lib/scan.ts')).liquidState(id).ready, id), { timeout: 60_000 }).toBe(true);
  await expect.poll(text, { timeout: 10_000 }).toBeGreaterThan(50_000);
  // whatever empties it under the reader, it is drawn again
  await page.evaluate(() => { document.querySelector('.flow')!.innerHTML = ''; });
  await expect.poll(text, { timeout: 10_000 }).toBeGreaterThan(50_000);
  // a conversion left half done, nothing working on it, the kept view gone: something is said at once, then it is finished
  await page.evaluate(async (id) => {
    const db = await import('/src/lib/db.ts');
    const sc = await import('/src/lib/scan.ts');
    await db.del('cache', `${id}:${sc.LQ_VERSION}`);
    await db.put('kv', `liquid:${id}`, 'pending');
  }, id);
  await page.reload();
  await open();
  await expect(async () => {
    const shown = await page.evaluate(() => !!document.querySelector('.lq-status-wrap') || (document.querySelector('.flow')?.textContent ?? '').trim().length > 0);
    expect(shown).toBe(true);
  }).toPass({ timeout: 3000 });
  await expect.poll(text, { timeout: 60_000 }).toBeGreaterThan(50_000);
});
