// PRIVACY.md → site/privacy.html, published at https://frogity-site.vercel.app/privacy (the Play Console privacy-policy URL).
// The old GitHub Pages copy (docs/privacy.html) only forwards there.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { marked } from 'marked';

/** a page that only sends you on to the Frogity site (the old GitHub Pages address is no longer used) */
export const forward = (to) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frogity</title><link rel="canonical" href="${to}"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${to}"><script>location.replace(${JSON.stringify(to)})</script></head><body><p>Frogity has moved to <a href="${to}">${to}</a>.</p></body></html>\n`;

const md = readFileSync(new URL('../PRIVACY.md', import.meta.url), 'utf8');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Frogity: Privacy Policy</title>
<style>
body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px 18px 64px;color:#111;background:#fafaf9}
h1{font-size:28px}h2{margin-top:32px;font-size:20px}table{border-collapse:collapse;width:100%;font-size:14px}
td,th{border:1px solid #ddd;padding:8px;text-align:left;vertical-align:top}th{background:#f0efed}
@media(prefers-color-scheme:dark){body{background:#0d0d0d;color:#eee}td,th{border-color:#333}th{background:#1a1a1a}a{color:#8fb0ff}}
</style></head><body>
<p><a href="/">← Frogity</a></p>
${marked.parse(md)}
</body></html>`;
writeFileSync(new URL('../site/privacy.html', import.meta.url), html);
mkdirSync(new URL('../docs/', import.meta.url), { recursive: true });
writeFileSync(new URL('../docs/privacy.html', import.meta.url), forward('https://frogity-site.vercel.app/privacy'));
console.log('wrote site/privacy.html (and the forward in docs/privacy.html)');
