// The app on a real Android. Prints one line per check and fails if any does.
const { _android } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const PKG = 'app.frogity.reader';
const sh = (c) => execSync(c, { encoding: 'utf8', maxBuffer: 1e8 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = 'android-check';
fs.mkdirSync(OUT, { recursive: true });
let bad = 0;
const say = (ok, what, more = '') => (ok || bad++, console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more ? '  ·  ' + more : ''}`));

const shot = (n) => sh(`adb exec-out screencap -p > ${OUT}/${n}.png`);
setTimeout(() => {
  console.log('STOPPED: 14 minutes');
  shot('stopped');
  console.log(sh('adb logcat -d -t 400').slice(-20000));
  process.exit(1);
}, 14 * 60000).unref();

(async () => {
  const apk = 'android/app/build/outputs/apk/debug/' + fs.readdirSync('android/app/build/outputs/apk/debug').find((f) => f.endsWith('.apk'));
  console.log('…  install');
  sh(`adb install -r -g "${apk}"`);
  sh('adb shell settings put system font_scale 1.3');
  sh('adb shell settings put global hide_error_dialogs 1'); // (the emulator’s own launcher freezes now and then, and its message would take the keys)
  console.log('…  devices');
  const [device] = await _android.devices();
  const open = async () => {
    sh(`adb shell am start -n ${PKG}/.MainActivity`);
    console.log('…  web view');
    let wv;
    for (let i = 0; !wv && i < 60; i++) {
      await sleep(1000);
      const pid = Number(sh(`adb shell pidof ${PKG} || true`).trim().split(' ')[0]);
      wv = device.webViews().find((w) => w.pkg() === PKG && w.pid() === pid);
    }
    if (!wv) throw new Error('no web view');
    console.log('…  page');
    const page = await wv.page();
    page.setDefaultTimeout(30000);
    await page.waitForFunction(() => !!window.__app, null, { timeout: 60000 });
    console.log('…  ready');
    return page;
  };
  // (what is on the screen, in the log itself)
  const look = async (p) => {
    console.log('focus: ' + sh('adb shell dumpsys window').split('\n').filter((l) => /mCurrentFocus/.test(l)).join(' ').trim());
    const t = await Promise.race([p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 600)).catch(String), sleep(5000)]);
    console.log('page: ' + t);
  };
  const step = async (name, f) => {
    console.log(`…  ${name}  ${new Date().toISOString().slice(14, 19)}`);
    try {
      await Promise.race([f(), sleep(180000).then(() => Promise.reject(new Error('took more than 180 s')))]);
    } catch (e) {
      say(false, name, String(e).slice(0, 500).replace(/\n/g, ' '));
      shot('fail-' + name.replace(/\W+/g, '-'));
      await look(page);
    }
  };
  const early = setTimeout(() => {
    console.log('STOPPED: the app could not be reached in 3 minutes');
    shot('stopped');
    console.log(sh('adb logcat -d -t 500').slice(-25000));
    process.exit(1);
  }, 180000);
  let page = await open();
  clearTimeout(early);
  const logs = [];
  const listenLogs = (p) => p.on('console', (m) => /warn|error/.test(m.type()) && logs.push(m.text().slice(0, 300)));
  listenLogs(page);
  await page.evaluate(async () => {
    const { store, db } = window.__app;
    await db.put('kv', 'tour', 'done');
    await db.put('kv', 'seen:version', '8.0.21');
    await db.put('kv', 'saves:intro', true);
    await db.put('kv', 'tip:liquid', 1);
    await store.updateSettings({ onboarded: true, name: 'Ana', lang: 'es', readLangs: ['es', 'en'], dlDicts: false, dlVoices: false, defaultPdfMode: 'page', voiceByLang: { es: 'neural:es_ES-davefx-medium', en: 'neural:en_US-ryan-medium' } });
  });

  const voice = async (id, text) => {
    const r = await page.evaluate(
      async ([id, text]) => {
        const { neural, voice } = window.__app;
        const p = await voice.nativeVoice();
        const info = p && (await p.info());
        const t0 = performance.now();
        let last = 0;
        await neural.neuralDownload(id, (f) => (last = f));
        const got = performance.now() - t0;
        const stored = await neural.neuralStored();
        return { native: !!p, threads: info?.threads, got, last, stored };
      },
      [id, text],
    );
    say(r.native && r.stored.includes(id), `voice ${id} on the phone’s engine`, `threads ${r.threads} · downloaded in ${(r.got / 1000).toFixed(1)} s`);
  };
  await step('voice es', () => voice('es_ES-davefx-medium'));
  await step('voice en', () => voice('en_US-ryan-medium'));

  const TEXT = {
    es: 'El viejo pescador caminaba por la playa cuando el sol se escondía detrás de las montañas. Los niños del pueblo corrían hacia él para escuchar sus historias sobre el mar.\n\nAquella tarde el viento soplaba con fuerza y las barcas se movían en el puerto. Nadie quería salir a pescar, pero él miraba el horizonte con calma.',
    en: 'The old fisherman walked along the beach while the sun was hiding behind the mountains. The children of the village ran towards him to hear his stories about the sea.\n\nThat evening the wind was blowing hard and the boats were moving in the harbour. Nobody wanted to go out fishing, but he was looking at the horizon calmly.',
  };
  const listen = (lang) => async () => {
    const id = await page.evaluate(async ([lang, t]) => {
      const { lib } = window.__app;
      return (await lib.importText(`# ${lang}\n\n` + Array.from({ length: 12 }, (_, i) => t.replace(/pescador|fisherman/, (m) => `${m} ${i + 1}`)).join('\n\n'), `Libro ${lang}`)).id;
    }, [lang, TEXT[lang]]);
    await page.reload();
    await page.waitForFunction(() => !!window.__app);
    // who speaks: every buffer that is played, and every word given to the phone's own voice
    await page.evaluate(() => {
      window.__log = [];
      const st = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        if (this.buffer && this.buffer.duration > 0.3) window.__log.push(['natural', performance.now(), this.buffer.duration]);
        return st.apply(this, a);
      };
      const cap = window.Capacitor;
      const np = cap.nativePromise;
      cap.nativePromise = function (pl, m, o) {
        if (pl === 'TextToSpeech' && m === 'speak') window.__log.push(['PHONE', performance.now(), String(o.text).slice(0, 40)]);
        return np.apply(this, arguments);
      };
    });
    await page.locator('.shelf-row', { hasText: `Libro ${lang}` }).first().evaluate((e) => e.click());
    await page.locator('.flow p').first().waitFor();
    await sleep(1500);
    const seg = page.locator('.r-dock .seg button', { hasText: /Listen|Escuchar/ });
    if (!(await seg.isVisible().catch(() => false)) || !(await seg.evaluate((e) => e.getBoundingClientRect().bottom < innerHeight))) await page.locator('.flow p').nth(1).tap();
    await sleep(500);
    await seg.evaluate((e) => e.click());
    const big = page.locator('.listen-ctrl .big');
    await big.waitFor();
    const t0 = await page.evaluate(() => performance.now());
    if (!/Pau/.test(await big.getAttribute('aria-label'))) await big.evaluate((e) => e.click());
    // (the first time of all, on an emulator that is still settling, can take a while: how long is in the line below)
    for (let i = 0; i < 50 && !(await page.evaluate(() => window.__log.length)); i++) await sleep(1000);
    await sleep(15000);
    const log = await page.evaluate(() => window.__log);
    const nat = log.filter((x) => x[0] === 'natural');
    const ph = log.filter((x) => x[0] === 'PHONE');
    const status = (await page.locator('.listen-top').innerText()).replace(/\n/g, ' ');
    say(nat.length > 1 && !ph.length, `listening in ${lang}: the natural voice, never the phone’s`, `first after ${nat[0] ? ((nat[0][1] - t0) / 1000).toFixed(1) : '-'} s · ${nat.length} natural · ${ph.length} phone · speed ${await page.evaluate(() => localStorage.getItem('voice:rtf'))} · ${status}`);
    shot('listen-' + lang);
    // with the screen off it goes on
    await page.evaluate(() => (window.__log.length = 0));
    sh('adb shell input keyevent 26');
    await sleep(20000);
    const off = await page.evaluate(() => window.__log.map((x) => x[0]));
    sh('adb shell input keyevent 224');
    sh('adb shell wm dismiss-keyguard');
    say(off.length > 0 && !off.includes('PHONE'), `listening in ${lang} with the screen off`, off.join(' '));
    await sleep(1500);
    await big.evaluate((e) => e.click());
    return id;
  };
  await step('listen es', listen('es'));
  await step('listen en', listen('en'));

  await step('opened again: goes on at once', async () => {
    sh(`adb shell am force-stop ${PKG}`);
    page = await open();
    listenLogs(page);
    const r = await page.evaluate(async () => {
      const { neural } = window.__app;
      const t = performance.now();
      await neural.sharedEngine.init('es_ES-davefx-medium');
      return performance.now() - t;
    });
    say(r < 15000, 'the voice loads after the app was closed', `${(r / 1000).toFixed(1)} s`);
  });

  await step('words on a PDF page', async () => {
    const pdf = fs.readFileSync(path.join('public/samples/roodman-fertility.pdf')).toString('base64');
    await page.evaluate(async (b) => {
      const { lib } = window.__app;
      const u = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
      await lib.importFile(new Blob([u], { type: 'application/pdf' }), 'prueba.pdf');
    }, pdf);
    await page.reload();
    await page.waitForFunction(() => !!window.__app);
    await page.locator('.shelf-row').first().waitFor();
    await page.locator('.shelf-row').first().evaluate((e) => e.click());
    await page.locator('.textLayer span').first().waitFor();
    await sleep(6000);
    const r = await page.evaluate(() => {
      const tl = [...document.querySelectorAll('.textLayer')].sort((a, b) => b.textContent.length - a.textContent.length)[0];
      const cv = tl.parentElement.querySelector('canvas');
      const cr = cv.getBoundingClientRect();
      const k = cv.width / cr.width;
      const cx = cv.getContext('2d');
      let bad = 0;
      let n = 0;
      const miss = [];
      const w = document.createTreeWalker(tl, 4);
      while (w.nextNode())
        for (const m of w.currentNode.data.matchAll(/[\p{L}]{4,}/gu)) {
          const g = document.createRange();
          g.setStart(w.currentNode, m.index);
          g.setEnd(w.currentNode, m.index + m[0].length);
          const b = g.getBoundingClientRect();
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
          if (!some(b.left - per * 0.15, b.left + per * 0.6) || !some(b.right - per * 0.7, b.right + per * 0.15)) (bad++, miss.push(m[0]));
        }
      return { n, bad, miss: miss.slice(0, 8), scale: localStorage.getItem('ui:font-scale'), w: innerWidth };
    });
    say(r.n > 60 && r.bad <= r.n * 0.02, 'words marked where they are printed, with letters at 130% on the phone', JSON.stringify(r));
    shot('pdf');
  });

  await step('dictionary online', async () => {
    const r = await page.evaluate(async () => {
      const { lookup } = window.__app;
      const out = {};
      for (const [w, l] of [['hacía', 'es'], ['tired', 'en'], ['vinieron', 'es'], ['étaient', 'fr']]) {
        const d = await lookup.define(w, l).catch((e) => ({ err: e.message }));
        out[w] = d?.meanings?.slice(0, 2).map((m) => `${m.base ?? ''}|${m.form ?? ''}|${m.defs[0]?.d.slice(0, 50)}`) ?? d;
      }
      return out;
    });
    say(/hacer/.test(JSON.stringify(r['hacía'])) && /venir/.test(JSON.stringify(r.vinieron)), 'a form leads to its base word, online', JSON.stringify(r));
  });

  await step('voices of the phone', async () => {
    const r = await page.evaluate(async () => {
      const { tts, chooser } = window.__app;
      const all = await tts.listVoices();
      return { all: all.length, first: all.slice(0, 3), en: chooser.phoneVoices(all, 'en').map((v) => v.title), es: chooser.phoneVoices(all, 'es').map((v) => v.title) };
    });
    say(new Set(r.en).size === r.en.length && new Set(r.es).size === r.es.length, 'each phone voice has its own name', JSON.stringify(r).slice(0, 700));
  });

  await step('rating card', async () => {
    const r = await page.evaluate(() => Promise.race([window.__app.native.askReview(), new Promise((r) => setTimeout(() => r('no answer'), 15000))]));
    say(typeof r === 'boolean' || r === 'no answer', 'asking for a rating does no harm', String(r));
  });

  await step('back button', async () => {
    await page.reload();
    await page.waitForFunction(() => !!window.__app);
    await page.locator('.dock').waitFor();
    await sleep(2500);
    for (let i = 0; i < 4 && !(await page.locator('.exit-ask').isVisible().catch(() => false)); i++) {
      sh('adb shell input keyevent 4');
      await sleep(1500);
      await look(page);
    }
    say(await page.locator('.exit-ask').isVisible(), 'back on the main screen asks before leaving');
    shot('exit');
    await page.locator('.exit-ask .pill.ghost').evaluate((e) => e.click());
    await sleep(1500);
    say(!sh('adb shell dumpsys activity activities').split('\n').some((l) => /ResumedActivity/.test(l) && l.includes(PKG)), 'and then leaves');
    page = await open();
    shot('library');
  });

  const crash = sh('adb logcat -d -b crash').trim();
  say(!crash.includes(PKG), 'no crash', crash.slice(0, 1500));
  console.log('--- warnings\n' + [...new Set(logs)].slice(0, 25).join('\n'));
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.log('STOPPED', e);
  try {
    shot('stopped');
  } catch {}
  console.log(sh('adb logcat -d -t 200 *:E').slice(-6000));
  process.exit(1);
});
