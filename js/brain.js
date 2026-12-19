/* ==========================================================================
   brain.js — the point cloud itself.
   Points sampled inside a union of rotated ellipses (the brain silhouette),
   coloured by polar angle around the centre, revealed outward from the
   spine point, then held perfectly still — like the reference hero.
   ========================================================================== */

import { CONFIG } from './config.js';

const ROT = (e, x, y) => {
  const c = Math.cos(-e.rot), s = Math.sin(-e.rot);
  const dx = x - e.cx, dy = y - e.cy;
  return [dx * c - dy * s, dx * s + dy * c];
};

function insideEllipses(x, y, ellipses) {
  // returns normalised elliptical radius (<1 inside) for the closest ellipse
  let best = Infinity;
  for (const e of ellipses) {
    const [rx, ry] = ROT(e, x, y);
    const r = Math.hypot(rx / e.rx, ry / e.ry);
    if (r < best) best = r;
  }
  return best;
}

function hueAt(angleDeg) {
  const stops = CONFIG.hueStops;
  let a = ((angleDeg % 360) + 360) % 360;
  for (let i = 0; i < stops.length - 1; i++) {
    const [a0, h0] = stops[i];
    const [a1, h1] = stops[i + 1];
    if (a >= a0 && a <= a1) {
      const t = (a - a0) / Math.max(a1 - a0, 1e-6);
      return h0 + (h1 - h0) * t;
    }
  }
  return stops[stops.length - 1][1];
}

export class BrainCloud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.points = [];
    this.links = [];
    this.progress = 1;
    this.raf = null;
  }

  resize(instant) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.w = w;
    this.h = h;
    this.dpr = dpr;

    this.samplePoints(instant);
    cancelAnimationFrame(this.raf);

    if (instant) {
      this.progress = 1;
      this.render(1);
    } else {
      this.animateGrowth();
    }
  }

  samplePoints(instant) {
    const { w, h } = this;
    const count = this.pointCount;
    const pts = [];
    const hc = CONFIG.hueCenter;
    const spineX = CONFIG.spine.x * w;
    const spineY = CONFIG.spine.y * h;

    // portrait screens: widen + flatten the silhouette so it stays brain-like
    const aspect = h / Math.max(w, 1);
    const widen = Math.min(Math.pow(Math.max(1, aspect), 0.75), 1.9);
    const flatten = Math.min(Math.pow(Math.max(1, aspect), 0.35), 1.45);
    const ellipses = CONFIG.ellipses.map((e) => ({
      ...e,
      rx: Math.min(e.rx * widen, 0.92),
      ry: e.ry / flatten,
    }));

    let maxDist = 0;
    const raw = [];

    let tries = 0;
    while (raw.length < count && tries < count * 40) {
      tries++;
      const x = Math.random();
      const y = Math.random();
      const r = insideEllipses(x, y, ellipses);
      if (r >= 1) continue;
      // denser core, sparser rim
      const accept = Math.max(0.22, 1 - CONFIG.rimFalloff * r * r);
      if (Math.random() > accept) continue;

      const px = x * w;
      const py = y * h;
      const d = Math.hypot(px - spineX, py - spineY);
      if (d > maxDist) maxDist = d;
      raw.push({ x: px, y: py, d });
    }

    for (const p of raw) {
      const angle = Math.atan2(
        -(p.y - hc.y * h),
        p.x - hc.x * w
      ) * 180 / Math.PI;

      let hue = hueAt(angle) + (Math.random() * 2 - 1) * CONFIG.hueJitter;
      if (Math.random() < CONFIG.outlierChance) hue = Math.random() * 360;
      hue = ((hue % 360) + 360) % 360;

      const sat = CONFIG.saturation[0] + Math.random() * (CONFIG.saturation[1] - CONFIG.saturation[0]);
      const lig = CONFIG.lightness[0] + Math.random() * (CONFIG.lightness[1] - CONFIG.lightness[0]);
      const size = CONFIG.sizeMin + Math.random() * (CONFIG.sizeMax - CONFIG.sizeMin);

      pts.push({
        x: p.x,
        y: p.y,
        growth: maxDist ? p.d / maxDist : 0,
        color: `hsl(${hue.toFixed(0)} ${sat.toFixed(0)}% ${lig.toFixed(0)}%)`,
        size,
        alpha: 0.45 + Math.random() * 0.55,
        hue,
      });
    }

    this.points = pts;
    this.buildLinks(Math.min(w, h) / 780); // links thin out on small screens
    void instant;
  }

  buildLinks(scale) {
    const pts = this.points;
    const maxD = CONFIG.linkDistance * Math.max(scale, 0.55);
    const cell = maxD;
    const grid = new Map();
    const key = (cx, cy) => cx + ':' + cy;

    pts.forEach((p, i) => {
      const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });

    const links = [];
    pts.forEach((p, i) => {
      const cx = Math.floor(p.x / cell);
      const cy = Math.floor(p.y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const bucket = grid.get(key(gx, gy));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const q = pts[j];
            const dx = p.x - q.x;
            const dy = p.y - q.y;
            if (dx * dx + dy * dy <= maxD * maxD && Math.random() < CONFIG.linkChance) {
              links.push([i, j]);
            }
          }
        }
      }
    });
    this.links = links;
  }

  render(progress) {
    const { ctx, w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    // faint neighbour links (only where both ends have grown in)
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(190,198,220,${CONFIG.linkAlpha * progress})`;
    ctx.beginPath();
    for (const [i, j] of this.links) {
      const a = this.points[i], b = this.points[j];
      if (a.growth <= progress && b.growth <= progress) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();

    // square specks — points fade in over the last slice of their growth window
    for (const p of this.points) {
      if (p.growth > progress) continue;
      const fade = Math.min(1, Math.max(0, (progress - p.growth) * 9));
      ctx.globalAlpha = p.alpha * fade;
      ctx.fillStyle = p.color;
      const s = p.size;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  animateGrowth() {
    const t0 = performance.now();
    const dur = CONFIG.growthDurationMs;
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);

    const frame = (now) => {
      const t = Math.max(0, Math.min((now - t0) / dur, 1));
      this.progress = easeOut(t);
      this.render(this.progress);
      if (t < 1) {
        this.raf = requestAnimationFrame(frame);
      } else {
        this.progress = 1;
        this.render(1);
        this.raf = null;
      }
    };
    this.raf = requestAnimationFrame(frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }
}
