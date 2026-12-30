import './lib/older';
import { Suspense } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import './styles/fonts.css';
import './styles/reader.css';
import './styles/ui.css';
import './styles/overlays.css';
import './styles/interesting.css';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { startI18n } from './lib/i18n';
import { phoneFontScale } from './lib/native';

/** Lay the interface out ~8% smaller than the device width (everything scales together). */
const BASE_SCALE = 0.92;
const FONT_KEY = 'ui:font-scale';
/** …and larger again for someone who has set larger letters on the phone: the whole interface together, so nothing falls out of place. */
const uiScale = () => {
  let f = 1;
  try {
    f = Number(localStorage.getItem(FONT_KEY)) || 1;
  } catch {
    /* private mode */
  }
  return BASE_SCALE * Math.max(0.94, Math.min(1.25, f));
};
function fitViewport() {
  const sw = screen.width || window.innerWidth;
  const w = sw < 700 ? Math.round(sw / uiScale()) : 0;
  const meta = document.querySelector('meta[name="viewport"]');
  meta?.setAttribute('content', w ? `width=${w}, viewport-fit=cover, user-scalable=no, interactive-widget=resizes-content` : 'width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no, interactive-widget=resizes-content');
}
fitViewport();
if (Capacitor.isNativePlatform())
  void phoneFontScale().then((f) => {
    if (String(f) === localStorage.getItem(FONT_KEY)) return;
    localStorage.setItem(FONT_KEY, String(f));
    fitViewport();
  });
let rt = 0;
window.addEventListener('orientationchange', () => setTimeout(fitViewport, 250));
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = window.setTimeout(() => {
    const m = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
    const want = Math.round((screen.width || window.innerWidth) / uiScale());
    if (!m.includes(`width=${want}`) && (screen.width || 0) < 700) fitViewport();
  }, 300);
});

// the focus ring only for people moving around with the keyboard (see :focus-visible in base.css)
addEventListener('keydown', (e: KeyboardEvent) => e.key === 'Tab' && (document.documentElement.dataset.keys = '1'), true);
addEventListener('pointerdown', () => delete document.documentElement.dataset.keys, true);

if (import.meta.env.VITE_ANDROID_CHECK) void import('./lib/testHooks').then(async (m) => ((window as unknown as { __app: unknown }).__app = await m.hooks()));

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Suspense fallback={<p role="status">Opening Frogity…</p>}><App /></Suspense>
  </ErrorBoundary>,
);
startI18n();

if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').then(reg => { const offer = () => { if (reg.waiting) void import('./ui/kit').then(m => m.toast('Update ready · tap to restart', undefined, () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); reg.waiting?.postMessage('activate'); })); }; offer(); reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', () => { if (reg.installing?.state === 'installed' && navigator.serviceWorker.controller) offer(); })); }).catch(e => console.warn('Offline setup failed', e)); });
}
