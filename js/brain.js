/* ==========================================================================
   brain.js — the interactive brain cloud.
   Ambient rainbow specks fill the silhouette; memory points (your actual
   entries) sit as larger topic-coloured squares clustered by folder.
   Drag to pan, scroll/pinch to zoom, click a point to open it.
   ========================================================================== */

import { CONFIG } from './config.js';

const ROT = (e, x, y) => {
  const c = Math.cos(-e.rot), s = Math.sin(-e.rot);
  const dx = x - e.cx, dy = y - e.cy;
  return [dx * c - dy * s, dx * s + dy * c];
};

function insideRadius(x, y, ellipses) {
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
    if (a >= a0 && a <= a1) return h0 + (h1 - h0) * ((a - a0) / Math.max(a1 - a0, 1e-6));
  }
  return stops[stops.length - 1][1];
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export class BrainCloud {
  constructor(canvas, { instant = false, ambientCount = CONFIG.ambientDesktop } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.instant = instant;
    this.ambientCount = ambientCount;

    this.w = 0;
    this.h = 0;
    this.dpr = 1;

    this.ambient = [];
    this.ambientLinks = [];
    this.points = [];       // memory points: { memory, nx, ny, growth }
    this.memoryLinks = [];  // [i, j] index pairs into points
    this.topicFilter = null;

    this.cam = { x: 0, y: 0, s: 1 };
    this.camTarget = { x: 0, y: 0, s: 1 };

    this.hovered = null;
    this.selected = null;
    this.progress = instant ? 1 : 0;
    this.growthT0 = null;
    this.raf = null;
    this.destroyed = false;

    this.onHover = () => {};
    this.onSelect = () => {};

    this._pointers = new Map();
    this._dragMoved = 0;
    this._lastPinch = 0;
    this._bind();
  }

  /* ── geometry helpers ─────────────────────────────────────── */
  ellipsesForAspect() {
    const aspect = this.h / Math.max(this.w, 1);
    const widen = Math.min(Math.pow(Math.max(1, aspect), 0.75), 1.9);
    const flatten = Math.min(Math.pow(Math.max(1, aspect), 0.35), 1.45);
    return CONFIG.ellipses.map((e) => ({
      ...e,
      rx: Math.min(e.rx * widen, 0.92),
      ry: e.ry / flatten,
    }));
  }

  screenToWorld(sx, sy) {
    const { w, h, cam } = this;
    return {
      x: w / 2 + (sx - w / 2 - cam.x) / cam.s,
      y: h / 2 + (sy - h / 2 - cam.y) / cam.s,
    };
  }

  worldToScreen(wx, wy) {
    const { w, h, cam } = this;
    return {
      x: w / 2 + cam.x + (wx - w / 2) * cam.s,
      y: h / 2 + cam.y + (wy - h / 2) * cam.s,
    };
  }

  /* ── data ─────────────────────────────────────────────────── */
  setData(memories) {
    const ellipses = this.ellipsesForAspect();
    const spineX = CONFIG.spine.x;
    const spineY = CONFIG.spine.y;

    // one cluster centre per topic, sampled inside the silhouette
    const centres = new Map();
    const centreFor = (topicId) => {
      if (centres.has(topicId)) return centres.get(topicId);
      let c = { x: 0.58, y: 0.5 };
      for (let i = 0; i < 200; i++) {
        const x = 0.25 + Math.random() * 0.65;
        const y = 0.15 + Math.random() * 0.7;
        if (insideRadius(x, y, ellipses) < 0.72) { c = { x, y }; break; }
      }
      centres.set(topicId, c);
      return c;
    };

    const rawPts = memories.map((m) => {
      const c = centreFor(m.topicId);
      let nx = c.x, ny = c.y;
      for (let i = 0; i < 24; i++) {
        const spread = CONFIG.clusterSpread * (1 - i / 30);
        const tx = c.x + randn() * spread * 1.6;
        const ty = c.y + randn() * spread;
        if (insideRadius(tx, ty, ellipses) < 0.97) { nx = tx; ny = ty; break; }
        nx = c.x + (tx - c.x) * 0.3;
        ny = c.y + (ty - c.y) * 0.3;
      }
      return { memory: m, nx, ny, d: Math.hypot(nx - spineX, (ny - spineY) * (this.h / Math.max(this.w, 1))) };
    });

    const maxD = Math.max(...rawPts.map((p) => p.d), 1e-6);
    this.points = rawPts.map((p) => ({ ...p, growth: p.d / maxD }));

    // links: nearest same-topic neighbour + nearest overall (deduped)
    const pairs = new Set();
    const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    this.points.forEach((p, i) => {
      let bestSame = -1, bestSameD = Infinity;
      let bestAny = -1, bestAnyD = Infinity;
      this.points.forEach((q, j) => {
        if (i === j) return;
        const d = (p.nx - q.nx) ** 2 + (p.ny - q.ny) ** 2;
        if (d < bestAnyD) { bestAnyD = d; bestAny = j; }
        if (q.memory.topicId === p.memory.topicId && d < bestSameD) { bestSameD = d; bestSame = j; }
      });
      if (bestSame >= 0) pairs.add(key(i, bestSame));
      if (bestAny >= 0) pairs.add(key(i, bestAny));
    });
    this.memoryLinks = [...pairs].map((s) => s.split(':').map(Number));
  }

  setTopicFilter(topicId) {
    this.topicFilter = topicId;
  }

  /* ── ambient sampling ─────────────────────────────────────── */
  sampleAmbient() {
    const ellipses = this.ellipsesForAspect();
    const hc = CONFIG.hueCenter;
    const spine = CONFIG.spine;
    const pts = [];
    let maxD = 0;
    const raw = [];

    let tries = 0;
    while (raw.length < this.ambientCount && tries < this.ambientCount * 40) {
      tries++;
      const x = Math.random();
      const y = Math.random();
      const r = insideRadius(x, y, ellipses);
      if (r >= 1) continue;
      if (Math.random() > Math.max(0.22, 1 - CONFIG.rimFalloff * r * r)) continue;
      const d = Math.hypot(x - spine.x, y - spine.y);
      if (d > maxD) maxD = d;
      raw.push({ x, y, d });
    }

    for (const p of raw) {
      const angle = Math.atan2(-(p.y - hc.y), p.x - hc.x) * 180 / Math.PI;
      let hue = hueAt(angle) + (Math.random() * 2 - 1) * CONFIG.hueJitter;
      if (Math.random() < CONFIG.outlierChance) hue = Math.random() * 360;
      hue = ((hue % 360) + 360) % 360;
      const sat = CONFIG.ambientSat[0] + Math.random() * (CONFIG.ambientSat[1] - CONFIG.ambientSat[0]);
      const lig = CONFIG.ambientLig[0] + Math.random() * (CONFIG.ambientLig[1] - CONFIG.ambientLig[0]);
      pts.push({
        nx: p.x,
        ny: p.y,
        growth: maxD ? p.d / maxD : 0,
        color: `hsl(${hue.toFixed(0)} ${sat.toFixed(0)}% ${lig.toFixed(0)}%)`,
        size: CONFIG.sizeMin + Math.random() * (CONFIG.sizeMax - CONFIG.sizeMin),
        alpha: CONFIG.ambientAlpha[0] + Math.random() * (CONFIG.ambientAlpha[1] - CONFIG.ambientAlpha[0]),
      });
    }
    this.ambient = pts;
    this.buildAmbientLinks();
  }

  buildAmbientLinks() {
    const { w, h } = this;
    if (!w || !h) { this.ambientLinks = []; return; }
    const maxD = CONFIG.linkDistance * Math.max(Math.min(w, h) / 780, 0.55);
    const cell = maxD;
    const grid = new Map();
    const key = (cx, cy) => cx + ':' + cy;
    this.ambient.forEach((p, i) => {
      const k = key(Math.floor((p.nx * w) / cell), Math.floor((p.ny * h) / cell));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });
    const links = [];
    this.ambient.forEach((p, i) => {
      const px = p.nx * w, py = p.ny * h;
      const cx = Math.floor(px / cell), cy = Math.floor(py / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const bucket = grid.get(key(gx, gy));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const q = this.ambient[j];
            const dx = px - q.nx * w, dy = py - q.ny * h;
            if (dx * dx + dy * dy <= maxD * maxD && Math.random() < CONFIG.linkChance) links.push([i, j]);
          }
        }
      }
    });
    this.ambientLinks = links;
  }

  /* ── lifecycle ────────────────────────────────────────────── */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.sampleAmbient();
  }

  start() {
    this.growthT0 = performance.now();
    const loop = (now) => {
      if (this.destroyed) return;
      this.tick(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  tick(now) {
    // growth
    if (this.progress < 1) {
      const t = clamp((now - this.growthT0) / CONFIG.growthDurationMs, 0, 1);
      this.progress = 1 - Math.pow(1 - t, 3);
    }
    // camera damping
    const k = CONFIG.damping;
    this.cam.x += (this.camTarget.x - this.cam.x) * k;
    this.cam.y += (this.camTarget.y - this.cam.y) * k;
    this.cam.s += (this.camTarget.s - this.cam.s) * k;
    this.render(now);
  }

  render(now) {
    const { ctx, w, h, dpr } = this;
    if (!w || !h) return;
    const progress = this.progress;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + this.cam.x, h / 2 + this.cam.y);
    ctx.scale(this.cam.s, this.cam.s);
    ctx.translate(-w / 2, -h / 2);

    // ambient links
    ctx.lineWidth = 1 / this.cam.s;
    ctx.strokeStyle = `rgba(190,198,220,${CONFIG.linkAlpha * progress})`;
    ctx.beginPath();
    for (const [i, j] of this.ambientLinks) {
      const a = this.ambient[i], b = this.ambient[j];
      if (a.growth <= progress && b.growth <= progress) {
        ctx.moveTo(a.nx * w, a.ny * h);
        ctx.lineTo(b.nx * w, b.ny * h);
      }
    }
    ctx.stroke();

    // ambient specks
    for (const p of this.ambient) {
      if (p.growth > progress) continue;
      const fade = clamp((progress - p.growth) * 9, 0, 1);
      ctx.globalAlpha = p.alpha * fade;
      ctx.fillStyle = p.color;
      const s = p.size;
      ctx.fillRect(p.nx * w - s / 2, p.ny * h - s / 2, s, s);
    }

    // memory links
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.lineWidth = 1 / this.cam.s;
    ctx.beginPath();
    for (const [i, j] of this.memoryLinks) {
      const a = this.points[i], b = this.points[j];
      if (a.growth > progress || b.growth > progress) continue;
      if (this.topicFilter && a.memory.topicId !== this.topicFilter && b.memory.topicId !== this.topicFilter) continue;
      ctx.moveTo(a.nx * w, a.ny * h);
      ctx.lineTo(b.nx * w, b.ny * h);
    }
    ctx.stroke();

    // memory points
    const pulse = 1 + Math.sin(now * 0.006) * 0.5;
    for (const p of this.points) {
      if (p.growth > progress) continue;
      const x = p.nx * w, y = p.ny * h;
      const hue = p.memory.topic.hue;
      const active = !this.topicFilter || p.memory.topicId === this.topicFilter;
      const isHot = this.hovered === p || this.selected === p;
      const fade = clamp((progress - p.growth) * 9, 0, 1);

      ctx.globalAlpha = (active ? 1 : 0.14) * fade;

      // faint topic-coloured halo so entries are findable among ambient specks
      const halo = CONFIG.memorySize * 2.3;
      ctx.fillStyle = `hsl(${hue} ${CONFIG.memorySat}% ${CONFIG.memoryLig}% / 0.16)`;
      ctx.fillRect(x - halo / 2, y - halo / 2, halo, halo);

      const size = isHot ? CONFIG.memorySize * 1.5 : CONFIG.memorySize;
      ctx.fillStyle = `hsl(${hue} ${CONFIG.memorySat}% ${CONFIG.memoryLig}%)`;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);

      // white core
      const cs = CONFIG.memoryCoreSize * (isHot ? 1.4 : 1);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - cs / 2, y - cs / 2, cs, cs);

      // selection / hover ring
      if (isHot) {
        ctx.globalAlpha = 0.85 * fade;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2 / this.cam.s;
        ctx.beginPath();
        ctx.arc(x, y, (11 + pulse * 2.2) / this.cam.s, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* ── picking / camera API ─────────────────────────────────── */
  pickAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const world = this.screenToWorld(sx, sy);
    let best = null;
    let bestD = Infinity;
    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      const sp = this.worldToScreen(p.nx * this.w, p.ny * this.h);
      const d = Math.hypot(sp.x - sx, sp.y - sy);
      if (d < bestD) { bestD = d; best = p; }
    }
    void world;
    return bestD <= 18 ? best : null;
  }

  projectPoint(point) {
    return this.worldToScreen(point.nx * this.w, point.ny * this.h);
  }

  select(point) {
    this.selected = point;
  }

  focusMemory(id) {
    const p = this.points.find((pt) => pt.memory.id === id);
    if (!p) return false;
    this.selected = p;
    const wx = p.nx * this.w;
    const wy = p.ny * this.h;
    const s = Math.max(this.camTarget.s, 1.5);
    this.camTarget.s = s;
    // centre the point: screen = c + cam + (world - c) * s == c  →  cam = -(world-c)*s
    this.camTarget.x = -(wx - this.w / 2) * s;
    this.camTarget.y = -(wy - this.h / 2) * s;
    this.clampCam();
    return true;
  }

  resetView() {
    this.camTarget = { x: 0, y: 0, s: 1 };
    this.selected = null;
  }

  clampCam() {
    const t = this.camTarget;
    t.s = clamp(t.s, CONFIG.scaleMin, CONFIG.scaleMax);
    t.x = clamp(t.x, -0.65 * this.w, 0.65 * this.w);
    t.y = clamp(t.y, -0.65 * this.h, 0.65 * this.h);
  }

  /* ── input ────────────────────────────────────────────────── */
  _bind() {
    const c = this.canvas;

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._dragMoved = 0;
      this._lastPinch = 0;
      c.classList.add('dragging');
    });

    c.addEventListener('pointermove', (e) => {
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this._pointers.has(e.pointerId)) {
        const prev = this._pointers.get(e.pointerId);
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this._pointers.size === 1) {
          this._dragMoved += Math.abs(dx) + Math.abs(dy);
          this.camTarget.x += dx;
          this.camTarget.y += dy;
          this.clampCam();
        } else if (this._pointers.size === 2) {
          const [a, b] = [...this._pointers.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (this._lastPinch > 0 && dist > 0) {
            this._dragMoved += 10;
            const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
            this.zoomAt(mid.x, mid.y, dist / this._lastPinch);
          }
          this._lastPinch = dist;
        }
        return;
      }

      // hover (mouse only effectively; harmless for touch)
      const hit = this.pickAt(e.clientX, e.clientY);
      if (hit !== this.hovered) {
        this.hovered = hit;
        c.classList.toggle('point', !!hit);
        this.onHover(hit, e.clientX, e.clientY);
      } else if (hit) {
        this.onHover(hit, e.clientX, e.clientY);
      }
    });

    const endPointer = (e) => {
      const wasDragging = this._pointers.has(e.pointerId);
      this._pointers.delete(e.pointerId);
      if (this._pointers.size === 0) c.classList.remove('dragging');
      if (wasDragging && this._pointers.size === 0 && this._dragMoved < 6) {
        const hit = this.pickAt(e.clientX, e.clientY);
        if (hit) this.selected = hit;
        this.onSelect(hit);
      }
      this._lastPinch = 0;
    };
    c.addEventListener('pointerup', endPointer);
    c.addEventListener('pointercancel', endPointer);

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0014);
      this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    }, { passive: false });
  }

  zoomAt(sx, sy, factor) {
    const world = this.screenToWorld(sx, sy);
    const oldS = this.camTarget.s;
    const newS = clamp(oldS * factor, CONFIG.scaleMin, CONFIG.scaleMax);
    if (newS === oldS) return;
    // keep the world point under the cursor fixed on screen
    this.camTarget.s = newS;
    this.camTarget.x = sx - this.w / 2 - (world.x - this.w / 2) * newS;
    this.camTarget.y = sy - this.h / 2 - (world.y - this.h / 2) * newS;
    this.clampCam();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
  }
}
