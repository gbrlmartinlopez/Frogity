import { tr } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { pickWord, rng, slingLevel, wordLevel } from '../lib/games';
import { ANSWERS, GUESSES } from '../data/words';
import { froggyFace, type Mood } from '../lib/froggy';
import { tap } from '../lib/native';

const dayNo = () => Math.floor(Date.now() / 864e5);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = { out: (k: number) => 1 - Math.pow(1 - k, 3), expo: (k: number) => (k >= 1 ? 1 : 1 - Math.pow(2, -9 * k)), inq: (k: number) => k * k, io: (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2) };

// ------------------------------------------------------------------------------------------------ drawing, in the app's own ink-on-paper style
interface Ink {
  ink: string;
  ink2: string;
  muted: string;
  paper: string;
  line: string;
}
function inkOf(el: HTMLElement): Ink {
  const cs = getComputedStyle(el);
  const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return { ink: v('--ink', '#111'), ink2: v('--ink-2', '#3b3b3b'), muted: v('--muted', '#8b8a87'), paper: v('--surface', '#fff'), line: v('--line-2', 'rgba(17,17,17,.14)') };
}
const MONO = '600 15px "JetBrains Mono", ui-monospace, monospace';
function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, font = MONO, align: CanvasTextAlign = 'center') {
  c.font = font;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
}
// a muted palette that sits on both the light and the dark paper
const CO = { gold: '#d9a21b', coral: '#e2664a', blue: '#5f9bd0', violet: '#9a73d6', green: '#6aa56a', petal: '#e8907a' };
const mono = (px: number, w = 700) => `${w} ${px}px "JetBrains Mono", ui-monospace, monospace`;

type Pose = 'sit' | 'air' | 'swing' | 'none';
const FEET: Record<Exclude<Pose, 'none'>, string> = { sit: '_/|_ _|\\_', air: ' /_/ \\_\\ ', swing: ' //   \\\\ ' };
/** Froggy, as in the rest of the app: the ASCII face (three lines) and a line of legs, centred on x, with its feet at y */
function frog(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, mood: Mood, mouth?: string, squash = 1, pose: Pose = 'sit', rot = 0) {
  const lines = froggyFace(mood, { mouth }).split('\n');
  c.save();
  c.translate(x, y - 6);
  if (rot) c.rotate(rot);
  c.scale(1 / squash, squash);
  lines.forEach((l, i) => text(c, l, 0, -38 + i * 15, k.ink, mono(16)));
  if (pose !== 'none') text(c, FEET[pose], 0, 7, k.ink2, mono(16));
  c.restore();
}
/** a lily pad: a flat ellipse with a notch and veins, a ripple either side */
function pad(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, w: number, alpha = 1, label?: string, grow = 1, labelCol?: string) {
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.scale(grow, grow);
  c.beginPath();
  c.ellipse(0, 8, w / 2, 8, 0, 0, Math.PI * 2);
  c.fillStyle = k.paper;
  c.fill();
  c.fillStyle = CO.green;
  c.globalAlpha = alpha * 0.16;
  c.fill();
  c.globalAlpha = alpha;
  c.strokeStyle = k.ink;
  c.lineWidth = 1.6;
  c.stroke();
  // the notch every lily pad has
  c.beginPath();
  c.moveTo(w * 0.1, 8);
  c.lineTo(w / 2 - 2, 5);
  c.lineWidth = 1.3;
  c.stroke();
  // veins
  c.lineWidth = 1;
  c.globalAlpha = alpha * 0.16;
  for (const a of [-0.9, -0.3, 0.45]) {
    c.beginPath();
    c.moveTo(0, 8);
    c.lineTo(Math.cos(a + Math.PI) * (w / 2 - 8), 8 + Math.sin(a + Math.PI) * 5);
    c.stroke();
  }
  c.beginPath();
  c.ellipse(0, 11, w / 2 - 12, 3.5, 0, 0.2, Math.PI - 0.2);
  c.stroke();
  c.globalAlpha = alpha * 0.5;
  text(c, '~', -w / 2 - 9, 14, k.muted, mono(12, 500));
  text(c, '~', w / 2 + 9, 14, k.muted, mono(12, 500));
  c.globalAlpha = alpha;
  if (label) text(c, label, 0, 30, labelCol ?? k.ink2, mono(11, 700));
  c.restore();
}
/** a few specks that drift past at half the speed of the world, so climbing feels like climbing */
function dust(c: CanvasRenderingContext2D, k: Ink, W: number, H: number, cam: number) {
  c.save();
  c.fillStyle = k.muted;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '500 12px "JetBrains Mono", ui-monospace, monospace';
  const par = 0.55;
  const j0 = Math.floor((cam * par) / 70) - 1;
  for (let j = j0; j < j0 + H / 70 + 3; j++) {
    const h1 = Math.abs(Math.sin(j * 12.9898) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(j * 78.233 + 1) * 24634.6345) % 1;
    const y = H - (j * 70 + h2 * 50 - cam * par);
    c.globalAlpha = 0.28 + h2 * 0.3;
    c.fillText(h1 > 0.82 ? '+' : h1 > 0.7 ? '°' : '.', 26 + h1 * (W - 52), y);
  }
  c.restore();
}
function water(c: CanvasRenderingContext2D, k: Ink, W: number, y: number, H: number, t: number) {
  if (y > H + 20) return;
  c.save();
  c.strokeStyle = k.ink;
  c.lineWidth = 1.4;
  for (let row = 0; row < 3; row++) {
    c.globalAlpha = 1 - row * 0.3;
    c.beginPath();
    for (let x = 0; x <= W; x += 6) {
      const yy = y + row * 11 + Math.sin(x / 17 + t * (2 + row * 0.5) + row) * 2.6;
      x === 0 ? c.moveTo(x, yy) : c.lineTo(x, yy);
    }
    c.stroke();
  }
  c.globalAlpha = 0.1;
  c.fillStyle = CO.blue;
  c.fillRect(0, y + 8, W, H);
  // a few ASCII glints on the surface and fish shapes under it
  c.globalAlpha = 0.5;
  for (let i = 0; i < 6; i++) text(c, i % 3 ? '~' : '≈', ((i * 83 + t * 14 * (i % 2 ? 1 : -1)) % (W + 40) + W + 40) % (W + 40) - 20, y + 16 + (i % 3) * 11, k.muted, mono(11, 500));
  text(c, '><>', ((t * 22) % (W + 80)) - 40, y + 42, k.muted, mono(11, 500));
  c.restore();
}
/** reeds and a cattail or two at the banks, standing on the water line */
function reeds(c: CanvasRenderingContext2D, k: Ink, W: number, y: number, H: number, t: number) {
  if (y > H + 70 || y < -10) return;
  const stalk = (x: number, h: number, tail: boolean, ph: number) => {
    for (let i = 0; i < h; i++) {
      const sway = Math.sin(t * 1.3 + ph + i * 0.35) * (i * 0.5);
      text(c, i === h - 1 ? (tail ? '8' : 'Y') : '|', x + sway, y - 4 - i * 12, tail && i === h - 1 ? CO.gold : k.ink2, mono(14, 600));
    }
  };
  c.save();
  c.globalAlpha = 0.8;
  stalk(14, 5, true, 0);
  stalk(27, 3, false, 1.1);
  stalk(W - 15, 6, true, 2);
  stalk(W - 29, 3, false, 3);
  c.restore();
}
/** height marks down the left edge, like a ruler: every 10 m a tick, every 50 m a number */
function ruler(c: CanvasRenderingContext2D, k: Ink, H: number, cam: number, ppm: number, until: number) {
  c.save();
  c.strokeStyle = k.muted;
  c.lineWidth = 1;
  const first = Math.max(0, Math.floor(cam / ppm / 10) * 10);
  for (let m = first; m <= until && (m * ppm - cam) < H + 20; m += 10) {
    const y = H - (m * ppm - cam);
    if (y < -10) continue;
    const big = m % 50 === 0;
    c.globalAlpha = big ? 0.9 : 0.5;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(big ? 14 : 8, y);
    c.stroke();
    if (big) text(c, `${m} m`, 18, y, k.muted, '500 10px "JetBrains Mono", ui-monospace, monospace', 'left');
  }
  c.restore();
}
/** the blossom at the top: a closed bud, which opens (ASCII petals, then a shower of confetti) once Froggy gets there */
function blossom(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, open = 0, t = 0) {
  pad(c, k, x, y, 150, 1);
  const o = clamp(open, 0, 1);
  const sway = Math.sin(t * 2) * 1.2;
  if (o < 0.05) {
    text(c, '\\ | /', x, y - 30, k.ink, mono(15));
    text(c, '-(*)-', x, y - 15, k.ink, mono(15));
    return;
  }
  const spread = 10 + 34 * ease.out(o);
  c.globalAlpha = 1;
  text(c, '\\', x - spread, y - 34, CO.petal, mono(17));
  text(c, '/', x + spread, y - 34, CO.petal, mono(17));
  text(c, '\\', x - spread * 0.5, y - 46, CO.petal, mono(17));
  text(c, '/', x + spread * 0.5, y - 46, CO.petal, mono(17));
  text(c, '|', x + sway, y - 46, CO.petal, mono(17));
  text(c, '--(', x - spread - 8, y - 17, k.ink, mono(15));
  text(c, ')--', x + spread + 8, y - 17, k.ink, mono(15));
  text(c, '*', x, y - 17, CO.gold, mono(20));
  c.globalAlpha = 0.9 * o;
  text(c, '.  *  .', x, y - 62 - 6 * o, CO.gold, mono(13));
  c.globalAlpha = 1;
}
/** a shower of confetti glyphs: a fixed set that bursts upward from (x, y) and falls back */
function confetti(c: CanvasRenderingContext2D, x: number, y: number, e: number, spread = 1) {
  const cols = [CO.gold, CO.coral, CO.blue, CO.green, CO.violet, CO.petal];
  const glyphs = ['*', '+', '.', '~', 'o', '°'];
  for (let i = 0; i < 34; i++) {
    const a = -Math.PI / 2 + ((i * 2.399) % 2.4) - 1.2;
    const sp = (210 + ((i * 53) % 160)) * spread;
    const px = x + Math.cos(a) * sp * e * 0.8 + Math.sin(i * 7 + e * 5) * 6;
    const py = y + Math.sin(a) * sp * e + 360 * e * e * 0.8;
    c.globalAlpha = clamp(1.6 - e * 0.65, 0, 1);
    text(c, glyphs[i % glyphs.length], px, py, cols[i % cols.length], mono(14 + (i % 3) * 3));
  }
  c.globalAlpha = 1;
}
/** bubbles rising from where Froggy went under */
function bubbles(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, e: number) {
  for (let i = 0; i < 9; i++) {
    const d = e - i * 0.12;
    if (d < 0) continue;
    c.globalAlpha = clamp(1 - d * 0.7, 0, 0.9);
    text(c, i % 3 === 0 ? 'O' : i % 3 === 1 ? 'o' : '.', x + Math.sin(i * 2.1 + d * 5) * 14 + (i - 4) * 3, y - d * 62, i % 2 ? k.muted : CO.blue, mono(12 + (i % 3) * 2, 600));
  }
  c.globalAlpha = 1;
}
/** rings that spread over the water where something fell in */
function ripples(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, e: number) {
  c.save();
  c.strokeStyle = k.ink;
  c.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    c.globalAlpha = Math.max(0, 1 - e * 0.8 - i * 0.12);
    c.beginPath();
    c.ellipse(x, y, 20 + e * 70 + i * 16, 5 + e * 9 + i * 2, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}
/** flies: wings and body each in their own colour; a bee is amber and striped; a golden fly glows */
function fly(c: CanvasRenderingContext2D, k: Ink, x: number, y: number, ph: number, bee: boolean, a = 1, gold = false) {
  const up = Math.sin(ph) > 0;
  c.globalAlpha = a;
  const f = mono(15);
  if (bee) {
    text(c, up ? '=' : '-', x - 11, y, CO.gold, f);
    text(c, 'B', x, y, CO.coral, f);
    text(c, up ? '=' : '-', x + 11, y, CO.gold, f);
  } else if (gold) {
    text(c, up ? '\\' : '/', x - 10, y, CO.gold, f);
    text(c, '*', x, y, CO.gold, mono(19));
    text(c, up ? '/' : '\\', x + 10, y, CO.gold, f);
    c.globalAlpha = a * (0.5 + 0.4 * Math.sin(ph * 0.8));
    text(c, '.  .', x, y - 14, CO.gold, mono(11));
  } else {
    text(c, up ? '\\' : '/', x - 10, y, CO.blue, f);
    text(c, 'x', x, y, k.ink, f);
    text(c, up ? '/' : '\\', x + 10, y, CO.blue, f);
  }
  c.globalAlpha = 1;
}
function tongueLine(c: CanvasRenderingContext2D, k: Ink, x0: number, y0: number, x1: number, y1: number, tip = true, w = 7, bend = 0, sag = 0) {
  // a curve, not a ruler line: `bend` pushes the middle sideways (a wobble on the tongue, or a rope that sags)
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy) || 1;
  const cx = (x0 + x1) / 2 - (dy / d) * bend;
  const cy = (y0 + y1) / 2 + (dx / d) * bend + sag;
  c.save();
  c.lineCap = 'round';
  c.strokeStyle = CO.coral;
  c.lineWidth = w;
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(cx, cy, x1, y1);
  c.stroke();
  c.strokeStyle = k.paper;
  c.globalAlpha = 0.45;
  c.lineWidth = w - 4;
  c.stroke();
  c.restore();
  if (tip) text(c, '@', x1, y1, CO.coral, mono(18));
}

/** a canvas that fills its box, is sharp on any screen, and calls `frame` every animation frame */
function useStage(frame: (c: CanvasRenderingContext2D, W: number, H: number, dt: number, k: Ink) => void, ptr?: { down: (x: number, y: number) => void; move: (x: number, y: number) => void; up: (x: number, y: number) => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const f = useRef(frame);
  f.current = frame;
  const p = useRef(ptr);
  p.current = ptr;
  useEffect(() => {
    const el = cv.current!;
    const c = el.getContext('2d')!;
    let W = 0;
    let H = 0;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const d = Math.min(2.5, window.devicePixelRatio || 1);
      W = r.width;
      H = r.height;
      el.width = Math.round(W * d);
      el.height = Math.round(H * d);
      c.setTransform(d, 0, 0, d, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    let k = inkOf(el);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const th = () => (k = inkOf(el));
    mq.addEventListener('change', th);
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (document.hidden || el.closest('[data-paused="true"]')) { raf = requestAnimationFrame(loop); return; }
      c.clearRect(0, 0, W, H);
      f.current(c, W, H, dt, k);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const pos = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const dn = (e: PointerEvent) => {
      if (el.closest('[data-paused="true"]')) return;
      el.setPointerCapture(e.pointerId);
      p.current?.down(...pos(e));
    };
    const mv = (e: PointerEvent) => p.current?.move(...pos(e));
    const up = (e: PointerEvent) => p.current?.up(...pos(e));
    el.addEventListener('pointerdown', dn);
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mq.removeEventListener('change', th);
      el.removeEventListener('pointerdown', dn);
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, []);
  return cv;
}

// ------------------------------------------------------------------------------------------------ variant one: the sling
interface Fly {
  x0: number;
  y0: number;
  x: number;
  y: number;
  ph: number;
  sp: number;
  amp: number;
  bee: boolean;
  gold: boolean;
  twig?: boolean; // a branch: it does not move, does not wriggle, and holds longer
  dragon?: boolean; // a dragonfly: quick and wide, a big swing
  gone: number; // seconds since it flew off (0 = still there)
}
export function Sling({ level, onEnd, practice = false }: { practice?: boolean; level: number; onEnd: (win: boolean, text: string) => void }) {
  const cfg = useRef(practice ? { ...slingLevel(1), goal: 1400, hold: 8, bees: 0, drift: 12 } : slingLevel(level)).current;
  const [hud, setHud] = useState({ m: 0, goal: Math.round(cfg.goal / 10), hint: true, saves: 1 });
  const S = useRef(null as null | ReturnType<typeof initSling>);
  if (!S.current) S.current = initSling(cfg, level);
  const s = S.current;
  const done = useRef(false);
  const hudT = useRef(0);
  const cv = useStage(
    (c, W, H, dt, k) => {
      s.W = W;
      s.H = H;
      stepSling(s, cfg, dt, W);
      if (!s.started) s.frog.x = W / 2;
      drawSling(c, k, s, cfg, W, H);
      hudT.current += dt;
      if (hudT.current > 0.1) {
        hudT.current = 0;
        setHud((h) => {
          const m = Math.max(0, Math.round(s.frog.y / 10));
          return m === h.m && h.hint === !s.started && h.saves === s.saves ? h : { ...h, m, hint: !s.started, saves: s.saves };
        });
      }
      if (!done.current && s.mode === 'won' && s.t - s.endAt > 2.6) {
        done.current = true;
        onEnd(true, `Froggy swung up to the blossom, ${s.catches} fly${s.catches === 1 ? '' : 's'} caught on the way${s.saved ? ` and saved ${s.saved} time${s.saved === 1 ? '' : 's'} from a fall` : ''}.`);
      }
      if (!done.current && s.mode === 'dead' && s.t - s.endAt > 1.9) {
        done.current = true;
        onEnd(false, `It fell from ${Math.max(0, Math.round(s.best / 10))} m of ${Math.round(cfg.goal / 10)} m into the water.`);
      }
    },
    {
      down: (x, y) => {
        if (s.mode === 'won' || s.mode === 'dead') return;
        s.aim = { sx: x, sy: y, cx: x, cy: y };
        s.started = true;
      },
      move: (x, y) => {
        if (s.aim) (s.aim.cx = x), (s.aim.cy = y);
      },
      up: () => {
        const a = s.aim;
        s.aim = null;
        if (!a) return;
        const vx = a.sx - a.cx;
        const vy = a.sy - a.cy;
        const d = Math.hypot(vx, vy);
        const power = clamp(d / 120, 0, 1);
        if (power < 0.14) {
          // a quick tap while falling is a grab: the tongue goes for the nearest thing to hold
          if (s.mode === 'free' && s.started && !s.tongue) {
            const f = s.frog;
            let near: Fly | null = null;
            let nd = 380;
            for (const fl of s.flies) {
              if (fl.gone || fl.bee || fl === s.anchor || fl.y < f.y - 30) continue;
              const d2 = Math.hypot(fl.x - f.x, fl.y - f.y - 8);
              if (d2 < nd) (nd = d2), (near = fl);
            }
            if (near) {
              const d2 = Math.hypot(near.x - f.x, near.y - f.y - 8);
              s.tongue = { dx: (near.x - f.x) / d2, dy: (near.y - f.y - 8) / d2, len: 0, max: d2 + 60, out: true };
              tap('medium');
            }
          }
          return;
        }
        const max = 170 + 330 * power + (s.mode === 'free' ? 50 : 0);
        const dir = assist(s, vx / d, -vy / d, max);
        s.tongue = { dx: dir.dx, dy: dir.dy, len: 0, max, out: true };
        s.recoil = s.t;
        burst(s, s.frog.x, s.frog.y + 4, 5, '.:°', ['#9a9a95'], 90, { g: 120, life: 0.5, size: 12 });
        tap('medium');
      },
    },
  );
  return (
    <div className="stagebox">
      <div className="game-hud mono">
        <span>
          {hud.m}{tr(" m of ")}{hud.goal}{tr(" m")}</span>
        <span>
          {s.mode === 'rope' ? 'swinging' : s.mode === 'rest' ? 'on the pad' : s.mode === 'free' ? 'falling · shoot a fly!' : ''}
        </span>
        <span title={tr("a lily rises under Froggy once if it is about to hit the water")}>
          <b style={{ color: hud.saves ? CO.green : undefined }}>{'●'.repeat(Math.max(0, hud.saves))}{'○'.repeat(Math.max(0, 1 - hud.saves))}</b>{tr(" save")}</span>
      </div>
      <div className="stage">
        <canvas ref={cv} tabIndex={0} aria-label={tr("Sling. Arrow keys aim left, right or up. Space grabs the nearest safe fly.")} onKeyDown={e => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', ' '].includes(e.key) || e.currentTarget.closest('[data-paused="true"]') || done.current) return;
          e.preventDefault(); s.started = true;
          const target = s.flies.filter(f => !f.gone && !f.bee && f !== s.anchor && f.y > s.frog.y).sort((a, b) => Math.hypot(a.x-s.frog.x,a.y-s.frog.y)-Math.hypot(b.x-s.frog.x,b.y-s.frog.y))[0];
          let dx = e.key === 'ArrowLeft' ? -.6 : e.key === 'ArrowRight' ? .6 : 0, dy = .8;
          if (e.key === ' ' && target) { const dist = Math.hypot(target.x-s.frog.x, target.y-s.frog.y); dx = (target.x-s.frog.x)/dist; dy = (target.y-s.frog.y)/dist; }
          const len = Math.hypot(dx,dy); s.tongue = { dx: dx/len, dy: dy/len, len: 0, max: 500, out: true };
        }} />
        {hud.hint && <p className="stage-hint mono">{tr("pull back anywhere with your thumb, aim at a fly, let go")}{'\n'}{tr("falling? just tap: the tongue grabs the nearest thing")}</p>}
      </div>
    </div>
  );
}

export function initSling(cfg: ReturnType<typeof slingLevel>, level: number) {
  const r = rng(level * 911 + dayNo());
  const flies: Fly[] = [];
  const leaves: { x0: number; y: number; ph: number; used: number }[] = [];
  let y = 190;
  while (y < cfg.goal + 240) {
    const n = r() < 0.34 + cfg.bees ? 2 : 1; // bees only ever come as the second fly of a pair: there is always a safe one to catch
    for (let i = 0; i < n; i++) {
      const bee = i > 0 && r() < 0.8;
      const gold = !bee && i === 0 && r() < 0.06;
      flies.push({ x0: 0.12 + r() * 0.76, y0: y + i * 40, x: 0, y: y + i * 40, ph: r() * 6, sp: 0.6 + r() * 0.9, amp: cfg.drift * (0.6 + r() * 0.8), bee, gold, gone: 0 });
    }
    // other things to grab or land on: a twig that holds, a dragonfly that sweeps across, a leaf that bounces a fall
    if (r() < 0.2) {
      const ty = y + cfg.gap * (0.35 + r() * 0.3);
      flies.push({ x0: 0.1 + r() * 0.8, y0: ty, x: 0, y: ty, ph: 0, sp: 0, amp: 0, bee: false, gold: false, twig: true, gone: 0 });
    }
    if (r() < 0.16) {
      const dy = y + cfg.gap * (0.2 + r() * 0.6);
      flies.push({ x0: 0.5, y0: dy, x: 0, y: dy, ph: r() * 6, sp: 0.55 + r() * 0.5, amp: 150 + r() * 40, bee: false, gold: false, dragon: true, gone: 0 });
    }
    if (r() < 0.07) leaves.push({ x0: 0.15 + r() * 0.7, y: y + cfg.gap * (0.5 + r() * 0.3) - 60, ph: r() * 6, used: 0 });
    y += cfg.gap * (0.8 + r() * 0.5);
  }
  return {
    W: 360,
    H: 520,
    t: 0,
    started: false,
    mode: 'rest' as 'rest' | 'free' | 'rope' | 'won' | 'dead',
    frog: { x: 180, y: 31, vx: 0, vy: 0 },
    anchor: null as Fly | null,
    L: 0,
    Lt: 0,
    grab: 0,
    flies,
    leaves,
    tongue: null as null | { dx: number; dy: number; len: number; max: number; out: boolean },
    aim: null as null | { sx: number; sy: number; cx: number; cy: number },
    cam: -110,
    best: 0,
    mood: 'neutral' as Mood,
    moodT: 0,
    endAt: 0,
    catches: 0,
    shock: 0,
    saves: 1,
    saved: 0,
    fx: [] as FX[],
    lastHelp: 0,
    shake: 0,
    trail: [] as { x: number; y: number }[],
    recoil: -9,
    twang: -9,
    land: -9,
    wasMode: 'rest' as string,
    leaf: null as null | { x: number; t0: number },
    pops: [] as { x: number; y: number; t0: number; s: string; col: string }[],
  };
}
type SlingState = ReturnType<typeof initSling>;

/** the tongue leans toward the fly you were aiming at, if one is close to the line (a gentle help, most of all in a fall) */
function assist(s: SlingState, dx: number, dy: number, max: number) {
  const f = s.frog;
  const ox = f.x;
  const oy = f.y + 8;
  let best: Fly | null = null;
  let bestA = s.mode === 'free' ? 0.5 : 0.17; // radians
  for (const fl of s.flies) {
    if (fl.gone || fl.bee || fl === s.anchor) continue;
    const vx = fl.x - ox;
    const vy = fl.y - oy;
    const d = Math.hypot(vx, vy);
    if (d > max + 40 || d < 20) continue;
    const ang = Math.acos(clamp((vx * dx + vy * dy) / d, -1, 1));
    if (ang < bestA) (bestA = ang), (best = fl);
  }
  if (!best) return { dx, dy, fly: null as Fly | null };
  const vx = best.x - ox;
  const vy = best.y - oy;
  const d = Math.hypot(vx, vy);
  return { dx: vx / d, dy: vy / d, fly: best as Fly | null };
}
export const aimTarget = (s: SlingState, dx: number, dy: number, max: number) => assist(s, dx, dy, max).fly;

/** specks that fly off when something happens: a puff, a splash, sparks (world coordinates, y up) */
interface FX {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t0: number;
  life: number;
  g: number;
  ch: string;
  col: string;
  size: number;
}
function burst(s: { t: number; fx: FX[] }, x: number, y: number, n: number, glyphs: string, cols: string[], speed: number, o: { up?: number; g?: number; life?: number; size?: number; spread?: number } = {}) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.65);
    s.fx.push({
      x,
      y,
      vx: Math.cos(a) * v * (o.spread ?? 1),
      vy: Math.sin(a) * v + (o.up ?? 0),
      t0: s.t,
      life: (o.life ?? 0.8) * (0.7 + Math.random() * 0.6),
      g: o.g ?? 500,
      ch: glyphs[Math.floor(Math.random() * glyphs.length)],
      col: cols[Math.floor(Math.random() * cols.length)],
      size: o.size ?? 13,
    });
  }
  if (s.fx.length > 260) s.fx.splice(0, s.fx.length - 260);
}
const G = 1750;
/** wind: every so often a band of sky (about 190 px high) has a steady wind, one way or the other; 0 outside it */
export const gust = (s: { t: number }, y: number) => {
  if (y < 1300) return 0;
  const band = Math.floor((y - 1300) / 900);
  const inBand = (y - 1300) % 900 < 190;
  if (!inBand || band % 2) return 0;
  const dir = Math.sin(band * 9.7) > 0 ? 1 : -1;
  return dir * (0.75 + 0.25 * Math.sin(s.t * 1.7 + band));
};
/** what the tongue lets go of: a fly wriggles off, a twig just stays where it is */
const release = (a: Fly) => {
  if (!a.twig) a.gone = 0.01;
};
export function stepSling(s: SlingState, cfg: ReturnType<typeof slingLevel>, dtRaw: number, W: number) {
  // the world slows to a crawl while a shot is being aimed, so there is time to aim in mid-air
  const slow = s.aim && (s.mode === 'free' || s.mode === 'rope') ? 0.2 : 1;
  const dt = dtRaw * slow;
  s.t += dtRaw;
  const f = s.frog;
  // flies drift (and follow the width of the screen)
  for (const fl of s.flies) {
    if (fl.gone > 0) {
      fl.gone += dtRaw;
      fl.y += 380 * dtRaw;
      // a fly that has been eaten (or got away) is replaced by another one nearby a moment later: the sky never empties
      if (fl.gone > 5) {
        fl.gone = 0;
        fl.y0 = Math.max(120, fl.y0 + (Math.random() - 0.5) * 140);
        fl.x0 = 0.12 + Math.random() * 0.76;
        fl.ph = Math.random() * 6;
      }
      continue;
    }
    if (fl.twig) {
      fl.x = fl.x0 * W;
      fl.y = fl.y0;
      continue;
    }
    fl.ph += dt * (fl.dragon ? 9 : 5);
    if (fl.dragon) {
      fl.x = W / 2 + Math.sin(s.t * fl.sp + fl.ph * 0.2) * Math.min(fl.amp, W * 0.4);
      fl.y = fl.y0 + Math.sin(s.t * fl.sp * 1.7 + fl.ph * 0.2) * 22;
      continue;
    }
    fl.x = fl.x0 * W + Math.sin(s.t * fl.sp + fl.ph) * fl.amp;
    fl.y = fl.y0 + Math.cos(s.t * fl.sp * 0.8 + fl.ph) * fl.amp * 0.45;
  }
  for (const lf of s.leaves) lf.ph += dt;
  for (const p of s.fx) {
    p.vy -= p.g * dtRaw;
    p.x += p.vx * dtRaw;
    p.y += p.vy * dtRaw;
  }
  s.fx = s.fx.filter((p) => s.t - p.t0 < p.life);
  s.shake *= Math.pow(0.002, dtRaw);
  // falling with nothing to catch within reach? a fly shows up (so a fall can always be recovered from)
  if (s.mode === 'free' && s.started && f.vy < -250 && s.t - s.lastHelp > 2.2) {
    const near = s.flies.some((fl) => fl.gone === 0 && !fl.bee && Math.hypot(fl.x - f.x, fl.y - (f.y + 8)) < 300 && fl.y > f.y - 90);
    if (!near) {
      s.lastHelp = s.t;
      const spare = s.flies.find((fl) => fl.gone > 0 && !fl.twig) ?? s.flies.find((fl) => !fl.twig && !fl.dragon && !fl.bee && Math.abs(fl.y - f.y) > 600);
      if (spare) {
        const side = f.x < W / 2 ? 1 : -1;
        spare.gone = 0;
        spare.bee = false;
        spare.gold = false;
        spare.x0 = clamp((f.x + side * (60 + Math.random() * 80)) / W, 0.1, 0.9);
        spare.y0 = f.y + 90 + Math.random() * 110;
        spare.ph = Math.random() * 6;
        spare.amp = 14;
        spare.x = spare.x0 * W;
        spare.y = spare.y0;
        burst(s, spare.x, spare.y, 5, '.+', [CO.blue], 120, { g: 0, life: 0.5 });
      }
    }
  }
  if (s.moodT && s.t > s.moodT) (s.mood = 'neutral'), (s.moodT = 0);
  const face = (m: Mood, secs = 0.8) => ((s.mood = m), (s.moodT = secs ? s.t + secs : 0));
  if (s.mode === 'won') return;
  if (s.mode === 'dead') {
    f.y = Math.max(-40, f.y - 55 * dtRaw);
    return;
  }
  // the tongue
  const o = { x: f.x, y: f.y + 8 };
  const tg = s.tongue;
  if (tg) {
    if (tg.out) {
      tg.len += 2600 * dtRaw;
      const tx = o.x + tg.dx * tg.len;
      const ty = o.y + tg.dy * tg.len;
      // while Froggy is falling, the tongue is much easier to land
      const r = s.mode === 'free' ? 1.6 : 1;
      // the fly Froggy already hangs from is never in the way of the next shot
      const hit = s.flies.find((fl) => fl.gone === 0 && fl !== s.anchor && Math.hypot(fl.x - tx, fl.y - ty) < (fl.bee ? 20 : (fl.twig ? 30 : 32) * r));
      if (hit) {
        s.tongue = null;
        if (hit.bee) {
          // a bee: a sting, and the grip is gone
          face('surprised', 1);
          s.shock = s.t;
          if (s.anchor) release(s.anchor);
          s.anchor = null;
          s.mode = 'free';
          f.vy = Math.min(f.vy, -120);
          f.vx *= 0.3;
          hit.gone = 0.01;
          s.pops.push({ x: hit.x, y: hit.y, t0: s.t, s: 'bzz!', col: CO.coral });
          s.shake = 14;
          burst(s, hit.x, hit.y, 14, '*+!', [CO.coral, CO.gold], 320, { life: 0.7 });
        } else {
          if (s.anchor && s.anchor !== hit) release(s.anchor); // the old fly wriggles off
          const wasFalling = s.mode === 'free' && f.vy < -300;
          s.anchor = hit;
          s.grab = 0;
          s.catches++;
          const d = Math.hypot(hit.x - f.x, hit.y - f.y);
          s.L = Math.max(60, d);
          s.Lt = Math.max(56, d * 0.38);
          s.mode = 'rope';
          if (d < 90) f.vy += 300; // a short grab still throws it up
          if (hit.dragon) {
            f.vy += 360;
            f.vx += (hit.x < f.x ? -1 : 1) * 160;
            s.pops.push({ x: hit.x, y: hit.y + 16, t0: s.t, s: 'whoosh', col: CO.violet });
          }
          if (hit.gold) {
            // a golden fly: a big kick upward, and a lily in reserve
            f.vy += 520;
            s.saves = Math.min(2, s.saves + 1);
            s.pops.push({ x: hit.x, y: hit.y + 16, t0: s.t, s: '+1 save', col: CO.gold });
          } else if (wasFalling) {
            s.saved++;
            s.pops.push({ x: hit.x, y: hit.y + 16, t0: s.t, s: 'saved!', col: CO.green });
          }
          s.twang = s.t;
          burst(s, hit.x, hit.y, hit.gold ? 18 : 9, hit.gold ? '*+.' : '.+°', hit.gold ? [CO.gold] : [CO.blue, '#9a9a95'], hit.gold ? 340 : 220, { g: 300, life: 0.6 });
          face(wasFalling || hit.gold ? 'smug' : 'happy', 1);
        }
        return;
      }
      if (tg.len >= tg.max) tg.out = false;
    } else {
      tg.len -= 3400 * dtRaw;
      if (tg.len <= 0) s.tongue = null;
    }
  }
  if (s.mode === 'rest') {
    f.vx = f.vy = 0;
    return;
  }
  // physics
  f.vy -= G * dt;
  if (s.mode === 'rope' && s.anchor) {
    const a = s.anchor;
    s.grab += dt;
    if (s.grab > cfg.hold * (a.twig ? 1.8 : 1)) {
      // the fly wriggles free
      release(a);
      s.anchor = null;
      s.mode = 'free';
      face('worried', 1);
    } else {
      s.L += (s.Lt - s.L) * Math.min(1, 6 * dt);
      const dx = f.x - a.x;
      const dy = f.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > s.L * 1.25) {
        // the line pulls hard while it is being reeled in
        f.vx -= (dx / d) * 2600 * dt;
        f.vy -= (dy / d) * 2600 * dt;
      }
      f.vx *= 1 - 0.3 * dt;
      f.vy *= 1 - 0.3 * dt;
    }
  }
  // gusts: bands of wind that push Froggy sideways while it is in the air
  const g = gust(s, f.y);
  if (g) f.vx += g * 300 * dt;
  if (s.mode === 'free') {
    f.vx *= 1 - 0.12 * dt; // a little air
    f.vy = Math.max(f.vy, -1500);
  }
  const py = f.y;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  // a leaf in the air: land on it from above and it throws Froggy back up (once)
  if (s.mode === 'free' && f.vy < 0) {
    for (const lf of s.leaves) {
      const lx = lf.x0 * W + Math.sin(lf.ph) * 20;
      if (lf.used < 1 && py >= lf.y + 6 && f.y <= lf.y + 6 && Math.abs(f.x - lx) < 52) {
        lf.used = s.t;
        f.y = lf.y + 8;
        f.vy = 1050;
        f.vx *= 0.5;
        face('happy', 0.9);
        s.saved++;
        s.pops.push({ x: lx, y: lf.y + 20, t0: s.t, s: 'boing!', col: CO.green });
        tap('light');
        burst(s, lx, lf.y + 6, 10, '^o.', [CO.green], 260, { life: 0.7, up: 160 });
        break;
      }
    }
  }
  if (s.mode === 'rope' && s.anchor) {
    const a = s.anchor;
    const dx = f.x - a.x;
    const dy = f.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > s.L) {
      const nx = dx / d;
      const ny = dy / d;
      f.x = a.x + nx * s.L;
      f.y = a.y + ny * s.L;
      const vn = f.vx * nx + f.vy * ny;
      if (vn > 0) {
        // the line turns the fall into a swing: the speed is kept (a little is lost), only its direction bends around the fly
        const sp = Math.hypot(f.vx, f.vy);
        const tx = -ny;
        const ty = nx;
        const vt = f.vx * tx + f.vy * ty;
        const dir = vt >= 0 ? 1 : -1;
        const keep = Math.min(sp * 0.9, Math.abs(vt) * 1.08 + 10);
        f.vx = tx * dir * keep;
        f.vy = ty * dir * keep;
      }
    }
  }
  if (Math.hypot(f.vx, f.vy) > 380) {
    s.trail.push({ x: f.x, y: f.y });
    if (s.trail.length > 14) s.trail.shift();
  } else if (s.trail.length) s.trail.shift();
  f.x = clamp(f.x, 16, W - 16);
  if (f.x === 16 || f.x === W - 16) f.vx *= -0.3;
  s.best = Math.max(s.best, f.y);
  // the last chance: a lily pad rises under Froggy and flings it back up, once (twice with a golden fly)
  if (s.saves > 0 && f.y < 52 && f.vy < 0 && s.mode !== 'rope' && s.started && s.best > 120) {
    s.saves--;
    s.saved++;
    s.leaf = { x: f.x, t0: s.t };
    f.y = 52;
    f.vy = 1180;
    f.vx *= 0.4;
    face('surprised', 1);
    s.pops.push({ x: f.x, y: 70, t0: s.t, s: 'a lily saves it!', col: CO.green });
    burst(s, f.x, 40, 14, 'o.~', [CO.blue, CO.green], 300, { life: 0.8, up: 200 });
    s.shake = 6;
    tap('medium');
  }
  if (f.y >= cfg.goal - 14) {
    s.mode = 'won';
    s.endAt = s.t;
    face('bigSmile', 0);
    s.anchor = null;
    s.tongue = null;
    f.y = cfg.goal + 8;
    f.vx = f.vy = 0;
    f.x = W / 2;
  } else if (f.y < 14) {
    s.mode = 'dead';
    s.endAt = s.t;
    s.anchor = null;
    face('dizzy', 0);
    burst(s, f.x, 4, 26, 'o.O°', [CO.blue, '#9a9a95'], 380, { life: 1.0, up: 380, g: 900, spread: 0.7 });
    s.shake = 8;
  }
  // the camera follows, and never leaves the water or the blossom
  const target = clamp(f.y - s.H * 0.42 + clamp(f.vy * 0.1, -90, 110), -110, cfg.goal - s.H * 0.55);
  s.cam += (target - s.cam) * Math.min(1, dtRaw * 5);
}

/** the whole picture: clouds behind, a trail behind Froggy, specks in front, a shake when something hits, a slow-motion tint while aiming in the air */
function drawSling(c: CanvasRenderingContext2D, k: Ink, s: SlingState, cfg: ReturnType<typeof slingLevel>, W: number, H: number) {
  const Y = (y: number) => H - (y - s.cam);
  c.save();
  if (s.shake > 0.4) c.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);
  // clouds drifting slowly, far behind
  c.globalAlpha = 0.5;
  for (let j = Math.floor((s.cam * 0.25) / 380) - 1; j < Math.floor((s.cam * 0.25 + H) / 380) + 2; j++) {
    const h1 = Math.abs(Math.sin(j * 31.7) * 9301.3) % 1;
    const h2 = Math.abs(Math.sin(j * 17.3 + 4) * 4781.9) % 1;
    const x = ((h1 * (W + 120) + s.t * (6 + h2 * 8)) % (W + 120)) - 60;
    text(c, h2 > 0.5 ? '.-~~-.' : '(~~~~)', x, H - (j * 380 + h2 * 140 - s.cam * 0.25), k.muted, mono(13, 500));
  }
  c.globalAlpha = 1;
  // where Froggy has just been
  s.trail.forEach((t, i) => {
    c.globalAlpha = (i / s.trail.length) * 0.5;
    text(c, i % 3 ? '.' : 'o', t.x, Y(t.y), CO.blue, mono(12 + (i / s.trail.length) * 6));
  });
  c.globalAlpha = 1;
  drawSlingScene(c, k, s, cfg, W, H);
  for (const p of s.fx) {
    const a = 1 - (s.t - p.t0) / p.life;
    c.globalAlpha = clamp(a * 1.4, 0, 1);
    text(c, p.ch, p.x, Y(p.y), p.col, mono(p.size, 700));
  }
  c.globalAlpha = 1;
  // slow motion while aiming in the air: the edges darken a little and the world is said to be slow
  if (s.aim && (s.mode === 'free' || s.mode === 'rope')) {
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(60,70,100,0.16)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalAlpha = 0.6;
    text(c, 's l o w', W / 2, 30, k.muted, mono(11, 600));
    c.globalAlpha = 1;
  }
  c.restore();
}
function drawSlingScene(c: CanvasRenderingContext2D, k: Ink, s: SlingState, cfg: ReturnType<typeof slingLevel>, W: number, H: number) {
  const Y = (y: number) => H - (y - s.cam);
  dust(c, k, W, H, s.cam);
  ruler(c, k, H, s.cam, 10, Math.ceil((s.cam + H) / 10) + 10);
  water(c, k, W, Y(0), H, s.t);
  reeds(c, k, W, Y(0), H, s.t);
  pad(c, k, W / 2, Y(18), 120);
  const won = s.mode === 'won' ? s.t - s.endAt : -1;
  blossom(c, k, W / 2, Y(cfg.goal), won < 0 ? 0 : won / 0.7, s.t);
  // the lily that rises to catch a fall
  if (s.leaf) {
    const e = s.t - s.leaf.t0;
    if (e < 1.3) {
      c.globalAlpha = clamp(1.3 - e, 0, 1);
      pad(c, k, s.leaf.x, Y(40 - e * 10), 84, 1, undefined, 0.7 + 0.3 * ease.out(Math.min(1, e * 4)));
      c.globalAlpha = 1;
    }
  }
  // wind bands
  for (let by = Math.max(0, Math.floor((s.cam - 1300) / 900)); 1300 + by * 900 < s.cam + H + 200; by++) {
    if (by % 2) continue;
    const y0 = 1300 + by * 900;
    const dir = Math.sin(by * 9.7) > 0 ? 1 : -1;
    for (let k2 = 0; k2 < 5; k2++) {
      const yy = Y(y0 + 25 + k2 * 36);
      if (yy < -20 || yy > H + 20) continue;
      const x = ((((s.t * 90 * dir + k2 * 83) % (W + 80)) + W + 80) % (W + 80)) - 40;
      c.globalAlpha = 0.42;
      text(c, dir > 0 ? '~~~>' : '<~~~', x, yy, CO.blue, mono(13, 500));
    }
    c.globalAlpha = 0.55;
    text(c, dir > 0 ? 'wind →' : '← wind', W - 40, Y(y0 + 190) + 10, k.muted, mono(10, 500));
    c.globalAlpha = 1;
  }
  // leaves floating in the air: a safety net
  for (const lf of s.leaves) {
    const y = Y(lf.y);
    if (y < -30 || y > H + 30) continue;
    const used = lf.used > 0 ? s.t - lf.used : -1;
    if (used > 1.2) continue;
    const lx = lf.x0 * W + Math.sin(lf.ph) * 20;
    const sq = used >= 0 && used < 0.25 ? 0.7 : 1;
    c.globalAlpha = used > 0.3 ? clamp(1.2 - used, 0, 1) : 1;
    pad(c, k, lx, y - 8, 78, 1, undefined, sq);
    text(c, used >= 0 && used < 0.5 ? '^ ^ ^' : '^  ^', lx, y - 16 - (used >= 0 ? used * 30 : 0), CO.green, mono(12, 600));
    c.globalAlpha = 1;
  }
  // where the next shot would land: flies within reach glow while aiming
  let target: Fly | null = null;
  if (s.aim) {
    const a = s.aim;
    const vx = a.sx - a.cx;
    const vy = a.sy - a.cy;
    const d = Math.hypot(vx, vy);
    if (d > 6) target = aimTarget(s, vx / d, -vy / d, 170 + 330 * clamp(d / 120, 0, 1));
  }
  // the flies
  for (const fl of s.flies) {
    const y = Y(fl.y);
    if (y < -30 || y > H + 30 || fl.gone > 1.2) continue;
    if (fl.twig) {
      text(c, '-{Y}-', fl.x, y, CO.green, mono(15));
      text(c, '\\|/', fl.x, y + 12, k.ink2, mono(11, 600));
    } else if (fl.dragon) {
      const up = Math.sin(fl.ph) > 0;
      text(c, up ? '=\\' : '=/', fl.x - 22, y, CO.violet, mono(15));
      text(c, '<@>', fl.x, y, CO.violet, mono(15));
      text(c, up ? '/=' : '\\=', fl.x + 22, y, CO.violet, mono(15));
      text(c, '~~~', fl.x + 44 * (Math.cos(s.t * 3) > 0 ? 1 : -1), y + 2, k.muted, mono(10, 500));
    } else fly(c, k, fl.x, y, fl.ph, fl.bee, fl.gone ? 1 - fl.gone : 1, fl.gold);
    if (fl === target) {
      c.save();
      c.strokeStyle = fl.gold ? CO.gold : CO.blue;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(fl.x, y, 24 + Math.sin(s.t * 12) * 2, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }
  const f = s.frog;
  const fx = f.x;
  const fy = Y(f.y);
  // the line to the fly that holds it (with the little ring that shows how long it will hold)
  if (s.anchor && s.mode === 'rope') {
    const a = s.anchor;
    const rd = Math.hypot(a.x - fx, Y(a.y) - fy);
    const tw = s.t - s.twang;
    const wob = tw < 0.9 ? Math.sin(tw * 34) * 16 * Math.exp(-tw * 5) : 0; // the line twangs when it sticks
    tongueLine(c, k, fx, fy - 6, a.x, Y(a.y), false, 5, wob, clamp((s.L - rd) * 0.45, 0, 36));
    const left = 1 - clamp(s.grab / (cfg.hold * (a.twig ? 1.8 : 1)), 0, 1);
    c.save();
    c.strokeStyle = left < 0.35 ? CO.coral : k.ink;
    c.lineWidth = 2.4;
    c.beginPath();
    c.arc(a.x, Y(a.y), 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
    c.stroke();
    c.restore();
  }
  if (s.tongue) {
    const tg = s.tongue;
    const wob = Math.sin(tg.len * 0.05 - s.t * 48) * 9 * (tg.out ? 1 - tg.len / tg.max : 1);
    tongueLine(c, k, fx, fy - 4, fx + tg.dx * tg.len, fy - 4 - tg.dy * tg.len, true, 7, wob);
  }
  // Froggy
  if (s.mode === 'dead') {
    const e = s.t - s.endAt;
    c.globalAlpha = clamp(1 - e * 0.55, 0, 1);
    frog(c, k, fx, fy + 4, 'dizzy', undefined, 1, 'air');
    c.globalAlpha = 1;
    if (e < 1.4) {
      // the water closes over it: a tint above, rings and bubbles
      c.fillStyle = CO.blue;
      c.globalAlpha = 0.2;
      c.fillRect(0, Y(0) + 8, W, H);
      c.globalAlpha = 1;
    }
    ripples(c, k, fx, Y(2), e);
    bubbles(c, k, fx, Y(-4), e);
  } else if (s.mode === 'won') {
    const e = s.t - s.endAt;
    const hop = Math.abs(Math.sin(e * 7)) * 16 * Math.max(0, 1 - e / 1.6);
    frog(c, k, fx, fy + 4 - hop, e < 1.4 ? 'bigSmile' : 'smug', undefined, 1, hop > 3 ? 'air' : 'sit');
    confetti(c, fx, fy - 30, Math.max(0, e - 0.15) * 0.75);
    if (e > 0.6) {
      c.globalAlpha = clamp((e - 0.6) * 2, 0, 1);
      text(c, 'the top!', W / 2, fy - 118 - Math.min(10, e * 6), k.ink, mono(20));
      c.globalAlpha = 1;
    }
  } else {
    const speed = Math.hypot(f.vx, f.vy);
    const air = s.mode === 'free' || (s.mode === 'rope' && speed > 160);
    const face: Mood = s.mood === 'neutral' && s.mode === 'free' && f.vy < -250 ? 'worried' : s.mood === 'neutral' && speed > 700 ? 'surprised' : s.mood;
    // squash and stretch: crouched as the tongue fires, long when it is moving fast, leaning into the swing
    const re = s.t - s.recoil;
    let sq = 1 + Math.min(0.2, speed / 4800);
    if (re >= 0 && re < 0.22) sq *= 1 - 0.2 * Math.sin((re / 0.22) * Math.PI);
    const lean = s.mode === 'rest' ? 0 : clamp(f.vx / 1500, -0.42, 0.42);
    frog(c, k, fx, fy + 4, face, s.tongue ? 'O' : undefined, sq, s.mode === 'rest' ? 'sit' : s.mode === 'rope' ? 'swing' : air ? 'air' : 'sit', lean);
    // a falling Froggy near the water gets a warning above the surface
    if (s.mode === 'free' && f.y < 220 && f.vy < -200 && s.started) {
      c.globalAlpha = 0.5 + 0.5 * Math.sin(s.t * 14);
      text(c, '! ! !', fx, fy - 54, CO.coral, mono(14));
      c.globalAlpha = 1;
    }
  }
  for (const p of s.pops) {
    const e = s.t - p.t0;
    if (e > 1.4) continue;
    c.globalAlpha = clamp(1.4 - e, 0, 1);
    text(c, p.s, p.x, Y(p.y) - e * 34, p.col, mono(16));
    c.globalAlpha = 1;
  }
  s.pops = s.pops.filter((p) => s.t - p.t0 < 1.4);
  // aiming: the band back to the thumb, and where the tongue would reach
  if (s.aim) {
    const a = s.aim;
    const vx = a.sx - a.cx;
    const vy = a.sy - a.cy;
    const d = Math.hypot(vx, vy);
    if (d > 6) {
      const power = clamp(d / 120, 0, 1);
      const reach = 170 + 330 * power;
      const ux = vx / d;
      const uy = vy / d;
      c.save();
      c.strokeStyle = target ? CO.blue : k.muted;
      c.lineWidth = 1.4;
      c.setLineDash([3, 6]);
      c.beginPath();
      c.moveTo(fx, fy - 4);
      c.lineTo(fx + ux * reach, fy - 4 + uy * reach);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.arc(fx + ux * reach, fy - 4 + uy * reach, 5, 0, Math.PI * 2);
      c.stroke();
      c.strokeStyle = k.muted;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.arc(a.sx, a.sy, 16, 0, Math.PI * 2);
      c.moveTo(a.sx, a.sy);
      c.lineTo(a.cx, a.cy);
      c.stroke();
      c.beginPath();
      c.arc(a.cx, a.cy, 9, 0, Math.PI * 2);
      c.fillStyle = CO.coral;
      c.globalAlpha = 0.15 + 0.4 * power;
      c.fill();
      c.restore();
    }
  }
}

// ------------------------------------------------------------------------------------------------ variant two: the word climb
// A five-letter word. Each letter you place in the right spot is one hop up to the next lily; the whole word is the leap to
// the blossom. Six guesses; running out drops Froggy in the water. A new word every time, none repeating within a year.
type Mark = 'hit' | 'near' | 'miss';
const ROWS_KEYS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const STEP = 62; // world px between lilies
const TOP = STEP * 5 + 70; // the blossom

/** the usual five-letter scoring, with repeated letters counted once each */
export function scoreGuess(guess: string, word: string): Mark[] {
  const res: Mark[] = Array(word.length).fill('miss');
  const left: Record<string, number> = {};
  for (let i = 0; i < word.length; i++) {
    if (guess[i] === word[i]) res[i] = 'hit';
    else left[word[i]] = (left[word[i]] ?? 0) + 1;
  }
  for (let i = 0; i < word.length; i++) {
    if (res[i] === 'hit') continue;
    if (left[guess[i]] > 0) {
      res[i] = 'near';
      left[guess[i]]--;
    }
  }
  return res;
}

export function Word({ level, onEnd, practice = false }: { practice?: boolean; level: number; onEnd: (win: boolean, text: string) => void }) {
  const cfg = useRef(wordLevel(level, practice)).current;
  const word = useRef('');
  if (!word.current) word.current = pickWord(ANSWERS);
  const [rows, setRows] = useState<{ g: string; m: Mark[] }[]>([]);
  const [cur, setCur] = useState('');
  const [shown, setShown] = useState(0); // rows whose colours are revealed (the last row flips in tile by tile)
  const [note, setNote] = useState('');
  const [shake, setShake] = useState(false);
  const [locked, setLocked] = useState<boolean[]>([false, false, false, false, false]);
  const lockedRef = useRef<boolean[]>([false, false, false, false, false]);
  const busy = useRef(false);
  const done = useRef(false);
  const alive = useRef(true);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => alive.current && fn(), ms);
    timers.current.push(id);
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
    };
  }, []);
  const S = useRef({
    t: 0,
    frogY: 0,
    frogX: 0,
    cam: -40,
    lilies: [{ y: 0, born: -9 }] as { y: number; born: number }[],
    mood: 'neutral' as Mood,
    queue: [] as number[],
    anim: null as null | { kind: 'hop' | 'leap' | 'sink'; t0: number; from: number; to: number },
    pops: [] as { x: number; y: number; t0: number; s: string }[],
    sparks: [] as { x: number; y: number; vx: number; vy: number; t0: number; c: string }[],
    winAt: -1,
    lose: false,
    onQueueEnd: null as null | (() => void),
  }).current;

  const flash = (text: string) => {
    setNote(text);
    setShake(true);
    later(() => setShake(false), 420);
    later(() => setNote((n) => (n === text ? '' : n)), 1900);
  };
  const keyState: Record<string, Mark> = {};
  rows.slice(0, shown).forEach((r) =>
    r.g.split('').forEach((ch, i) => {
      const m = r.m[i];
      const o = keyState[ch];
      if (!o || (o === 'miss' && m !== 'miss') || (o === 'near' && m === 'hit')) keyState[ch] = m;
    }),
  );

  const press = (ch: string) => {
    if (busy.current || done.current) return;
    setNote('');
    setCur((c) => (c.length < 5 ? c + ch : c));
  };
  const back = () => {
    if (busy.current || done.current) return;
    setCur((c) => c.slice(0, -1));
  };
  const enter = () => {
    if (busy.current || done.current) return;
    if (cur.length < 5) return flash('Not enough letters');
    if (!ANSWERS.includes(cur) && !GUESSES.has(cur)) return flash('Not in the word list');
    busy.current = true;
    const marks = scoreGuess(cur, word.current);
    const g = cur;
    const next = [...rows, { g, m: marks }];
    setRows(next);
    setCur('');
    tap('light');
    // the tiles flip one by one (about 1.3 s), then Froggy hops once for each letter newly in its place
    later(() => setShown(next.length), 60);
    later(() => {
      const had = lockedRef.current;
      const hopTo: number[] = [];
      const now = [...had];
      let count = had.filter(Boolean).length;
      marks.forEach((m, i) => {
        if (m === 'hit' && !had[i]) {
          now[i] = true;
          count++;
          hopTo.push(count >= 5 ? TOP : count * STEP);
        }
      });
      lockedRef.current = now;
      setLocked(now);
      const solved = g === word.current;
      const finish = () => {
        if (solved) {
          if (!done.current) {
            done.current = true;
            later(() => onEnd(true, `Froggy reached the blossom: the word was ${word.current.toUpperCase()}.`), 2300);
          }
        } else if (next.length >= cfg.guesses) {
          S.queue = [];
          S.lose = true;
          S.mood = 'surprised';
          S.anim = { kind: 'sink', t0: S.t, from: S.frogY, to: -60 };
          done.current = true;
          later(() => onEnd(false, `The word was ${word.current.toUpperCase()}. Froggy slipped with nothing to land on, and the water is cold.`), 1900);
        } else {
          S.mood = hopTo.length ? 'happy' : 'worried';
          busy.current = false;
        }
      };
      if (hopTo.length) {
        S.queue = hopTo;
        S.onQueueEnd = finish;
      } else {
        if (!solved) S.mood = 'worried';
        finish();
      }
    }, 1400);
  };
  const enterRef = useRef(enter);
  enterRef.current = enter;
  const pressRef = useRef(press);
  pressRef.current = press;
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    // a hardware keyboard (web, tablets) works too
    const kd = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.game[data-paused="true"]')) return;
      if (e.key === 'Enter') enterRef.current();
      else if (e.key === 'Backspace') backRef.current();
      else if (/^[a-zA-Z]$/.test(e.key)) pressRef.current(e.key.toLowerCase());
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);

  const cv = useStage((c, W, H, dt, k) => {
    S.t += dt;
    S.frogX = W / 2;
    // start the next hop in the queue
    if (!S.anim && S.queue.length) {
      const to = S.queue.shift()!;
      S.anim = { kind: to >= TOP ? 'leap' : 'hop', t0: S.t, from: S.frogY, to };
      S.mood = 'bigSmile';
      tap('medium');
    }
    const A = S.anim;
    let tipY: number | null = null;
    let frogDrawY = S.frogY;
    let squash = 1;
    let mouth: string | undefined;
    let air = false;
    if (A) {
      const e = S.t - A.t0;
      if (A.kind === 'hop') {
        const D = 0.62;
        const kk = clamp(e / D, 0, 1);
        frogDrawY = A.from + (A.to - A.from) * ease.out(kk) + Math.sin(kk * Math.PI) * 26;
        if (e < 0.3) {
          tipY = A.from + 26 + (A.to - A.from + 16) * ease.expo(e / 0.3);
          mouth = 'O';
        }
        air = kk < 1;
        if (e >= D) {
          S.frogY = A.to;
          S.lilies.push({ y: A.to, born: S.t });
          S.pops.push({ x: S.frogX, y: A.to + 56, t0: S.t, s: '+1' });
          S.anim = null;
          S.mood = 'happy';
          squash = 1.16;
          if (!S.queue.length) {
            const f = S.onQueueEnd;
            S.onQueueEnd = null;
            f?.();
          }
        }
      } else if (A.kind === 'leap') {
        // the whole word: the tongue shoots far above the blossom and Froggy follows it
        const T1 = 0.8;
        const T2 = 0.75;
        const apex = A.to + 140;
        if (e < T1) {
          tipY = A.from + 40 + (apex - A.from - 40) * ease.expo(e / T1);
          mouth = 'O';
          if (Math.random() < 0.9) S.sparks.push({ x: W / 2 + (Math.random() - 0.5) * 16, y: tipY, vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 60, t0: S.t, c: Math.random() < 0.5 ? '*' : '.' });
        } else if (e < T1 + T2) {
          const k2 = ease.inq((e - T1) / T2);
          frogDrawY = A.from + (A.to - A.from) * k2;
          tipY = apex - (apex - A.to) * k2 * 0.9;
          mouth = 'O';
          air = true;
        } else {
          frogDrawY = A.to;
          S.frogY = A.to;
          S.anim = null;
          S.mood = 'bigSmile';
          S.winAt = S.t;
          squash = 1.18;
          S.queue = [];
          const f = S.onQueueEnd;
          S.onQueueEnd = null;
          f?.();
        }
      } else if (A.kind === 'sink') {
        if (e < 0.45) {
          tipY = A.from + 30 + 90 * ease.out(e / 0.45);
          mouth = '~';
        } else {
          frogDrawY = A.from + (A.to - A.from) * ease.inq(Math.min(1, (e - 0.45) / 0.55));
        }
        air = true;
      }
    }
    const want = (tipY !== null && A?.kind === 'leap' ? Math.max(frogDrawY, tipY - H * 0.15) : frogDrawY) - H * 0.34;
    S.cam += (want - S.cam) * Math.min(1, dt * (A?.kind === 'leap' ? 7 : 4));
    const Y = (y: number) => H - (y - S.cam);
    dust(c, k, W, H, S.cam);
    water(c, k, W, Y(-4), H, S.t);
    reeds(c, k, W, Y(-4), H, S.t);
    blossom(c, k, W / 2, Y(TOP), S.winAt < 0 ? 0 : (S.t - S.winAt) / 0.7, S.t);
    // the lilies Froggy has hopped to: the newest bright, the ones below fading; a lily is not drawn until Froggy lands on it
    S.lilies.forEach((l, i) => {
      const age = Math.min(1, (S.t - l.born) / 0.5);
      const px = W / 2 + Math.sin(S.t * 0.5 + i * 1.7) * (i === 0 ? 0 : 7);
      const last = i === S.lilies.length - 1;
      if (i === 0) pad(c, k, px, Y(l.y), 104, 1);
      else pad(c, k, px, Y(l.y), 92, last ? 1 : 0.55, undefined, 0.4 + 0.6 * ease.out(age) + (age < 1 ? Math.sin(age * 3) * 0.1 : 0));
    });
    // the next lily, a faint hint of where the next right letter goes
    if (S.winAt < 0 && !S.lose) {
      const nxt = (S.lilies.length) * STEP;
      if (nxt < TOP - 20 && !(A && A.kind === 'hop' && A.to >= nxt)) {
        c.globalAlpha = 0.25;
        pad(c, k, W / 2, Y(nxt), 70);
        c.globalAlpha = 1;
      }
    }
    if (tipY !== null) tongueLine(c, k, S.frogX, Y(frogDrawY) - 8, S.frogX + Math.sin(S.t * 30) * (A?.kind === 'sink' ? 8 : 1), Y(tipY), true, 7);
    S.sparks = S.sparks.filter((p) => S.t - p.t0 < 0.9);
    for (const p of S.sparks) {
      const a = 1 - (S.t - p.t0) / 0.9;
      c.globalAlpha = a;
      text(c, p.c, p.x + p.vx * (S.t - p.t0), Y(p.y) - p.vy * (S.t - p.t0), CO.gold, mono(14));
      c.globalAlpha = 1;
    }
    S.pops = S.pops.filter((p) => S.t - p.t0 < 1.2);
    for (const p of S.pops) {
      const e = S.t - p.t0;
      c.globalAlpha = clamp(1.2 - e, 0, 1);
      text(c, p.s, p.x + 54, Y(p.y) - e * 30, CO.green, mono(20));
      c.globalAlpha = 1;
    }
    const under = A?.kind === 'sink' ? clamp(-frogDrawY / 55, 0, 1) : 0;
    c.globalAlpha = 1 - under * 0.9;
    frog(c, k, S.frogX, Y(frogDrawY) + 2, A?.kind === 'sink' && under > 0 ? 'dizzy' : S.mood, mouth, squash, air ? 'air' : 'sit');
    c.globalAlpha = 1;
    if (A?.kind === 'sink' && frogDrawY < 4) {
      const e = S.t - A.t0 - 0.9;
      c.fillStyle = CO.blue;
      c.globalAlpha = 0.18;
      c.fillRect(0, Y(-4) + 8, W, H);
      c.globalAlpha = 1;
      if (e > 0) {
        ripples(c, k, S.frogX, Y(-2), e);
        bubbles(c, k, S.frogX, Y(-6), e);
      }
    }
    if (S.winAt >= 0) {
      const e = S.t - S.winAt;
      confetti(c, S.frogX, Y(TOP) - 40, Math.max(0, e - 0.1) * 0.75);
      if (e > 0.6) {
        c.globalAlpha = clamp((e - 0.6) * 2, 0, 1);
        text(c, 'the top!', W / 2, Y(TOP) - 100, k.ink, mono(20));
        c.globalAlpha = 1;
      }
    }
  });

  const nLocked = locked.filter(Boolean).length;
  const over = rows.length >= cfg.guesses || rows[rows.length - 1]?.g === word.current;
  const board = Array.from({ length: cfg.guesses }, (_, r) => {
    const row = rows[r];
    const typing = r === rows.length && !over;
    const letters = row ? row.g : typing ? cur : '';
    return (
      <div key={r} className={`wd-row${typing && shake ? ' shake' : ''}`} role="row">
        {Array.from({ length: 5 }, (_, i) => {
          const flipped = !!row && r < shown;
          const m = flipped ? row.m[i] : undefined;
          return (
            <i
              key={i}
              role="cell"
              className={`wd-t${m ? ' ' + m : ''}${letters[i] ? ' on' : ''}${row && !flipped ? ' pend' : ''}${row && r === rows.length - 1 && flipped ? ' flip' : ''}`}
              style={{ animationDelay: `${i * 0.2}s` }}
              aria-label={letters[i] ? `${letters[i]}${m === 'hit' ? ', right place' : m === 'near' ? ', wrong place' : m === 'miss' ? ', not in the word' : ''}` : 'empty'}
            >
              {letters[i] ?? ''}
            </i>
          );
        })}
      </div>
    );
  });

  return (
    <div className="stagebox wordbox" style={{ ['--rows' as string]: cfg.guesses }}>
      <div className="game-hud mono">
        <span>
          {nLocked}
          {tr(" of 5 letters placed")}
        </span>
        <span>
          {tr("guess ")}
          {Math.min(rows.length + (over ? 0 : 1), cfg.guesses)}
          {tr(" of ")}
          {cfg.guesses}
        </span>
      </div>
      <div className="stage wd-stage">
        <canvas ref={cv} aria-label={tr("Froggy hopping up lily pads toward a blossom")} />
      </div>
      <div className="wd-board" role="grid" aria-label={tr("Your guesses")}>
        {board}
      </div>
      <p className="wd-note mono" role="status" aria-live="polite">
        {note ? tr(note) : cur.length === 0 && rows.length === 0 ? tr("Guess the word · each letter in its place is a hop") : ''}
      </p>
      <div className="wd-keys" role="group" aria-label={tr("Keyboard")}>
        {ROWS_KEYS.map((r, ri) => (
          <div key={r} className="wd-krow">
            {ri === 2 && (
              <button type="button" className="wd-k wide" onClick={enter} aria-label={tr("Enter")}>
                {tr("enter")}
              </button>
            )}
            {r.split('').map((ch) => (
              <button type="button" key={ch} className={`wd-k${keyState[ch] ? ' ' + keyState[ch] : ''}`} onClick={() => press(ch)} aria-label={ch}>
                {ch}
              </button>
            ))}
            {ri === 2 && (
              <button type="button" className="wd-k wide" onClick={back} aria-label={tr("Delete")}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21 5H8l-5 7 5 7h13zM12 9.5l5 5M17 9.5l-5 5" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ the start: Froggy on the first lily, looking up at the two ways
export function Pick({ onPick, levels, inline = false }: { onPick: (v: 'sling' | 'deep') => void; levels: { sling: number; deep: number }; inline?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cards = useRef<Record<string, HTMLButtonElement | null>>({});
  const S = useRef({ t: 0, shot: null as null | { v: 'sling' | 'deep'; x: number; y: number; t0: number } }).current;
  const go = (v: 'sling' | 'deep') => {
    if (S.shot) return;
    const b = box.current!.getBoundingClientRect();
    const r = cards.current[v]!.getBoundingClientRect();
    S.shot = { v, x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height - 6, t0: S.t };
    tap('medium');
    setTimeout(() => onPick(v), 650);
  };
  const cv = useStage((c, W, H, dt, k) => {
    S.t += dt;
    const Y = (y: number) => H - (y + (inline ? 60 : 110)); // the same picture as the start of the sling game
    dust(c, k, W, H, inline ? -60 : -110);
    water(c, k, W, Y(0), H, S.t);
    reeds(c, k, W, Y(0), H, S.t);
    pad(c, k, W / 2, Y(18), 120);
    const fx = W / 2;
    const fy = Y(31) + 4;
    const sh = S.shot;
    const e = sh ? S.t - sh.t0 : 0;
    // the little chevrons that say "look up"
    if (!sh) {
      for (let i = 0; i < 3; i++) {
        c.globalAlpha = 0.25 + 0.55 * Math.max(0, Math.sin(S.t * 3 - i * 0.9));
        text(c, '^', fx, fy - 70 - i * 20, CO.blue, mono(15));
      }
      c.globalAlpha = 1;
    }
    if (sh) {
      const k1 = ease.out(clamp(e / 0.28, 0, 1));
      const k2 = e > 0.3 ? ease.io(clamp((e - 0.3) / 0.3, 0, 1)) : 0;
      const len = k1 * (1 - k2);
      tongueLine(c, k, fx, fy - 6, fx + (sh.x - fx) * len, fy - 6 + (sh.y - (fy - 6)) * len);
    }
    const blink = Math.sin(S.t * 1.7) > 0.985;
    frog(c, k, fx, fy, sh ? (e > 0.28 ? 'bigSmile' : 'surprised') : blink ? 'wink' : 'neutral', sh && e < 0.3 ? 'O' : undefined, 1, 'sit');
  });
  const ways: { id: 'sling' | 'deep'; title: string; sub: string; art: string }[] = [
    { id: 'sling', title: 'Sling', sub: 'pull back, aim, swing from fly to fly', art: '\\x/    /x\\\n  (@)--\\x/' },
    { id: 'deep', title: 'Word climb', sub: 'find the word, each right letter is a hop', art: '[F][R][O]\n [G]  [?]' },
  ];
  return (
    <div className={inline ? 'stagebox inline' : 'stagebox'}>
      {!inline && (
        <div className="game-hud mono">
          <span>{tr("Froggy has to get up")}</span>
          <span />
          <span>{tr("pick a way")}</span>
        </div>
      )}
      <div className="stage" ref={box}>
        <canvas ref={cv} aria-label={tr("Froggy on a lily pad, looking up at two cards")} />
        <div className="pickcards">
          {ways.map((w) => (
            <button key={w.id} ref={(el) => void (cards.current[w.id] = el)} className="pickcard" onClick={() => go(w.id)}>
              <pre className="mono" aria-hidden>
                {w.art}
              </pre>
              <b>{w.title}</b>
              <small>{w.sub}</small>
              <span className="mono">{tr("level ")}{levels[w.id]}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
