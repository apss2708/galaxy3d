/* ==========================================================================
   brain.js — the interactive brain cloud, now on the WebGL point engine.
   Ambient specks fill the silhouette; memory points are topic-coloured
   squares. Layouts (anatomy / clusters) morph on the GPU; camera,
   picking, hover and selection stay CPU-side and layout-aware.
   ========================================================================== */

import { CONFIG } from './config.js';
import { PointsRenderer } from './renderer.js';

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
const easeLocal = (t, delay) => {
  const l = clamp((t - delay) / 0.55, 0, 1);
  return l * l * (3 - 2 * l);
};

export class BrainCloud {
  constructor(canvas, { instant = false, ambientCount = CONFIG.ambientDesktop } = {}) {
    this.canvas = canvas;
    this.ctx2d = null;
    this.instant = instant;
    this.ambientCount = ambientCount;
    this.renderer = new PointsRenderer(canvas);
    this.glOK = this.renderer.ok;
    if (!this.glOK) this.ctx2d = canvas.getContext('2d');

    this.w = 0;
    this.h = 0;
    this.dpr = 1;

    this.ambient = [];        // {nx,ny,cnx,cny,growth,hue,sat,lig,size,alpha,delay}
    this.points = [];         // memories: {memory, ax,ay, cx,cy, growth, delay, group}
    this.memoryLinks = [];
    this.groupByTopic = new Map();
    this.topicCentresCluster = [];
    this.layout = 'anatomy';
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

  /* ── geometry ─────────────────────────────────────────────── */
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

  /* displayed (possibly mid-morph) normalised position of a memory point */
  displayNorm(p) {
    if (!this.renderer.morphing) {
      return this.layout === 'clusters' ? { x: p.cx, y: p.cy } : { x: p.ax, y: p.ay };
    }
    const e = easeLocal(this.renderer.morphT, p.delay);
    const from = this.layout === 'clusters' ? { x: p.ax, y: p.ay } : { x: p.cx, y: p.cy };
    const to = this.layout === 'clusters' ? { x: p.cx, y: p.cy } : { x: p.ax, y: p.ay };
    return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
  }

  pointWorld(p) {
    const d = this.displayNorm(p);
    return { x: d.x * this.w, y: d.y * this.h };
  }

  /* ── data ─────────────────────────────────────────────────── */
  setData(memories) {
    const ellipses = this.ellipsesForAspect();
    const aspect = this.h / Math.max(this.w, 1);
    const spine = CONFIG.spine;

    // group ids per topic, encounter order
    this.groupByTopic = new Map();
    for (const m of memories) {
      if (!this.groupByTopic.has(m.topicId)) this.groupByTopic.set(m.topicId, this.groupByTopic.size);
    }
    const groupCount = Math.max(this.groupByTopic.size, 1);

    // anatomy centres: random points inside the silhouette
    const anatCentre = new Map();
    const centreFor = (topicId) => {
      if (anatCentre.has(topicId)) return anatCentre.get(topicId);
      let c = { x: 0.58, y: 0.5 };
      for (let i = 0; i < 200; i++) {
        const x = 0.25 + Math.random() * 0.65;
        const y = 0.15 + Math.random() * 0.7;
        if (insideRadius(x, y, ellipses) < 0.72) { c = { x, y }; break; }
      }
      anatCentre.set(topicId, c);
      return c;
    };

    // cluster centres: small grid (ring looks broken with 1–2 topics)
    const ring = CONFIG.clusterRing;
    this.topicCentresCluster = [];
    {
      const cols = Math.ceil(Math.sqrt(groupCount));
      const rows = Math.ceil(groupCount / cols);
      const spanX = ring.radius * 1.7;
      const spanY = ring.radius * 1.15;
      for (let i = 0; i < groupCount; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        this.topicCentresCluster.push({
          x: clamp(cols === 1 ? ring.cx : ring.cx - spanX / 2 + (col / (cols - 1)) * spanX, 0.1, 0.9),
          y: clamp(rows === 1 ? ring.cy : ring.cy - spanY / 2 + (row / (rows - 1)) * spanY, 0.12, 0.88),
        });
      }
    }

    const rawPts = memories.map((m) => {
      const ac = centreFor(m.topicId);
      let ax = ac.x, ay = ac.y;
      for (let i = 0; i < 24; i++) {
        const tx = ac.x + randn() * CONFIG.clusterSpread * 1.6;
        const ty = ac.y + randn() * CONFIG.clusterSpread;
        if (insideRadius(tx, ty, ellipses) < 0.97) { ax = tx; ay = ty; break; }
        ax = ac.x + (tx - ac.x) * 0.3;
        ay = ac.y + (ty - ac.y) * 0.3;
      }
      const grp = this.groupByTopic.get(m.topicId);
      const cc = this.topicCentresCluster[grp] || { x: 0.58, y: 0.5 };
      const cx = clamp(cc.x + randn() * CONFIG.clusterBallSpread * 1.5, 0.03, 0.97);
      const cy = clamp(cc.y + randn() * CONFIG.clusterBallSpread, 0.04, 0.96);
      const d = Math.hypot(ax - spine.x, (ay - spine.y) * aspect);
      return { memory: m, ax, ay, cx, cy, d, group: grp };
    });

    const maxD = Math.max(...rawPts.map((p) => p.d), 1e-6);
    this.points = rawPts.map((p) => ({
      ...p,
      growth: p.d / maxD,
      delay: (p.d / maxD) * 0.4,
    }));

    // same-topic nearest + nearest overall links
    const pairs = new Set();
    const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    this.points.forEach((p, i) => {
      let bestSame = -1, bestSameD = Infinity, bestAny = -1, bestAnyD = Infinity;
      this.points.forEach((q, j) => {
        if (i === j) return;
        const d = (p.ax - q.ax) ** 2 + (p.ay - q.ay) ** 2;
        if (d < bestAnyD) { bestAnyD = d; bestAny = j; }
        if (q.memory.topicId === p.memory.topicId && d < bestSameD) { bestSameD = d; bestSame = j; }
      });
      if (bestSame >= 0) pairs.add(key(i, bestSame));
      if (bestAny >= 0) pairs.add(key(i, bestAny));
    });
    this.memoryLinks = [...pairs].map((s) => s.split(':').map(Number));

    // ambient cluster positions depend on topic centres
    this.recomputeAmbientClusters();
    this.refreshPointBuffers(true);
    this.buildAmbientLinkBuffer();
  }

  recomputeAmbientClusters() {
    const centres = this.topicCentresCluster;
    // fewer groups -> gentler pull, so the field doesn't tear into bands
    const basePull = CONFIG.ambientClusterPull * (centres.length <= 2 ? 0.65 : 1);
    for (const p of this.ambient) {
      if (!centres.length) { p.cnx = p.nx; p.cny = p.ny; continue; }
      let best = null, bestD = Infinity;
      for (const c of centres) {
        const d = (p.nx - c.x) ** 2 + (p.ny - c.y) ** 2;
        if (d < bestD) { bestD = d; best = c; }
      }
      const pull = Math.min(0.85, basePull * (0.55 + Math.random() * 0.8));
      p.cnx = p.nx + (best.x - p.nx) * pull;
      p.cny = p.ny + (best.y - p.ny) * pull;
    }
  }

  /* unified point list for the renderer, one entry per speck + memory (+cores) */
  buildPoints(layout) {
    const { w, h } = this;
    const list = [];
    for (const p of this.ambient) {
      const nx = layout === 'clusters' ? p.cnx : p.nx;
      const ny = layout === 'clusters' ? p.cny : p.ny;
      list.push({
        x: nx * w, y: ny * h,
        hue: p.hue, sat: p.sat, lig: p.lig,
        size: p.size, alpha: p.alpha,
        birth: p.growth, delay: p.delay, group: -1,
      });
    }
    for (const p of this.points) {
      const nx = layout === 'clusters' ? p.cx : p.ax;
      const ny = layout === 'clusters' ? p.cy : p.ay;
      const hue = p.memory.topic.hue;
      list.push({
        x: nx * w, y: ny * h,
        hue, sat: CONFIG.memorySat, lig: CONFIG.memoryLig,
        size: CONFIG.memorySize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group,
      });
      // white core
      list.push({
        x: nx * w, y: ny * h,
        r: 1, g: 1, b: 1,
        size: CONFIG.memoryCoreSize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group,
      });
    }
    return list;
  }

  refreshPointBuffers(snap = false) {
    if (!this.w || !this.h) return;
    const list = this.buildPoints(this.layout);
    if (this.glOK) {
      this.renderer.setPoints(list);
      void snap;
    } else {
      this.points2d = list;
    }
  }

  toggleLayout() {
    this.layout = this.layout === 'anatomy' ? 'clusters' : 'anatomy';
    const list = this.buildPoints(this.layout);
    if (this.glOK) this.renderer.morphTo(list, CONFIG.morphDurationMs);
    this.buildAmbientLinkBuffer();
    return this.layout;
  }

  setTopicFilter(topicId) {
    this.topicFilter = topicId;
    if (this.glOK) {
      this.renderer.setHighlight(topicId == null ? -1 : (this.groupByTopic.get(topicId) ?? -1));
      this.renderer.setDimAlpha(CONFIG.dimAlpha);
    }
  }

  /* ── ambient sampling ─────────────────────────────────────── */
  sampleAmbient() {
    const ellipses = this.ellipsesForAspect();
    const hc = CONFIG.hueCenter;
    const spine = CONFIG.spine;
    const raw = [];
    let maxD = 0;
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

    this.ambient = raw.map((p, i) => {
      const angle = Math.atan2(-(p.y - hc.y), p.x - hc.x) * 180 / Math.PI;
      let hue = hueAt(angle) + (Math.random() * 2 - 1) * CONFIG.hueJitter;
      if (Math.random() < CONFIG.outlierChance) hue = Math.random() * 360;
      hue = ((hue % 360) + 360) % 360;
      const growth = maxD ? p.d / maxD : 0;
      return {
        nx: p.x, ny: p.y, cnx: p.x, cny: p.y,
        growth,
        delay: growth * 0.4 + ((i * 2654435761) % 1000) / 1000 * 0.05,
        hue,
        sat: CONFIG.ambientSat[0] + Math.random() * (CONFIG.ambientSat[1] - CONFIG.ambientSat[0]),
        lig: CONFIG.ambientLig[0] + Math.random() * (CONFIG.ambientLig[1] - CONFIG.ambientLig[0]),
        size: CONFIG.sizeMin + Math.random() * (CONFIG.sizeMax - CONFIG.sizeMin),
        alpha: CONFIG.ambientAlpha[0] + Math.random() * (CONFIG.ambientAlpha[1] - CONFIG.ambientAlpha[0]),
      };
    });
    this.recomputeAmbientClusters();
  }

  buildAmbientLinkBuffer() {
    const { w, h } = this;
    if (!w || !h || !this.ambient.length) return;
    const layout = this.layout;
    const posOf = (p) => layout === 'clusters'
      ? { x: p.cnx * w, y: p.cny * h }
      : { x: p.nx * w, y: p.ny * h };

    const maxD = CONFIG.linkDistance * Math.max(Math.min(w, h) / 780, 0.55);
    const cell = maxD;
    const grid = new Map();
    const key = (cx, cy) => cx + ':' + cy;
    this.ambient.forEach((p, i) => {
      const { x, y } = posOf(p);
      const k = key(Math.floor(x / cell), Math.floor(y / cell));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });

    const coords = [];
    this.ambient.forEach((p, i) => {
      const a = posOf(p);
      const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const bucket = grid.get(key(gx, gy));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const b = posOf(this.ambient[j]);
            const dx = a.x - b.x, dy = a.y - b.y;
            if (dx * dx + dy * dy <= maxD * maxD && Math.random() < CONFIG.linkChance) {
              coords.push(a.x, a.y, b.x, b.y);
            }
          }
        }
      }
    });
    this.ambientLinkCoords = new Float32Array(coords);
    if (this.glOK) {
      this.renderer.setLines('amb', this.ambientLinkCoords, [0.75, 0.79, 0.88], CONFIG.linkAlpha);
    }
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
    if (this.glOK) this.renderer.resize(w, h, dpr);
    else { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    this.sampleAmbient();
    this.recomputeAmbientClusters();
    this.refreshPointBuffers(true);
    this.buildAmbientLinkBuffer();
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
    if (this.progress < 1) {
      const t = clamp((now - this.growthT0) / CONFIG.growthDurationMs, 0, 1);
      this.progress = 1 - Math.pow(1 - t, 3);
    }
    const k = CONFIG.damping;
    this.cam.x += (this.camTarget.x - this.cam.x) * k;
    this.cam.y += (this.camTarget.y - this.cam.y) * k;
    this.cam.s += (this.camTarget.s - this.cam.s) * k;
    this.render(now);
  }

  render(now) {
    if (!this.w || !this.h) return;
    if (this.glOK) this.renderGL(now);
    else this.render2D(now);
  }

  renderGL(now) {
    const r = this.renderer;
    r.setView(this.cam.x, this.cam.y, this.cam.s);
    r.setReveal(this.progress);
    r.twinkle = CONFIG.twinkle;

    // memory links + selection ring, updated per frame (small counts)
    const coords = [];
    for (const [i, j] of this.memoryLinks) {
      const a = this.points[i], b = this.points[j];
      if (!a || !b) continue;
      if (a.growth > this.progress || b.growth > this.progress) continue;
      if (this.topicFilter && a.memory.topicId !== this.topicFilter && b.memory.topicId !== this.topicFilter) continue;
      const pa = this.pointWorld(a), pb = this.pointWorld(b);
      coords.push(pa.x, pa.y, pb.x, pb.y);
    }
    const hot = this.hovered || this.selected;
    if (hot) {
      const c = this.pointWorld(hot);
      const pulse = 11 + Math.sin(now * 0.006) * 2.2;
      const rad = pulse / Math.max(this.cam.s, 0.001);
      const seg = 20;
      for (let i = 0; i < seg; i++) {
        const a1 = (i / seg) * Math.PI * 2;
        const a2 = ((i + 1) / seg) * Math.PI * 2;
        coords.push(c.x + Math.cos(a1) * rad, c.y + Math.sin(a1) * rad, c.x + Math.cos(a2) * rad, c.y + Math.sin(a2) * rad);
      }
    }
    r.setLines('mem', new Float32Array(coords), [1, 1, 1], 0.55);
    r.render(now);
  }

  /* Canvas2D fallback (no WebGL): anatomy layout only, static morphs. */
  render2D(now) {
    const ctx = this.ctx2d;
    const { w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 + this.cam.x, h / 2 + this.cam.y);
    ctx.scale(this.cam.s, this.cam.s);
    ctx.translate(-w / 2, -h / 2);

    ctx.strokeStyle = `rgba(190,198,220,${CONFIG.linkAlpha})`;
    ctx.lineWidth = 1 / this.cam.s;
    if (this.ambientLinkCoords) {
      const c = this.ambientLinkCoords;
      ctx.beginPath();
      for (let i = 0; i < c.length; i += 4) {
        ctx.moveTo(c[i], c[i + 1]);
        ctx.lineTo(c[i + 2], c[i + 3]);
      }
      ctx.stroke();
    }

    for (const p of this.ambient) {
      if (p.growth > this.progress) continue;
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = `hsl(${p.hue.toFixed(0)} ${p.sat.toFixed(0)}% ${p.lig.toFixed(0)}%)`;
      ctx.fillRect(p.nx * w - p.size / 2, p.ny * h - p.size / 2, p.size, p.size);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    for (const [i, j] of this.memoryLinks) {
      const a = this.points[i], b = this.points[j];
      if (!a || !b) continue;
      ctx.moveTo(a.ax * w, a.ay * h);
      ctx.lineTo(b.ax * w, b.ay * h);
    }
    ctx.stroke();

    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      const x = p.ax * w, y = p.ay * h;
      const hue = p.memory.topic.hue;
      const dimmed = this.topicFilter && p.memory.topicId !== this.topicFilter;
      ctx.globalAlpha = dimmed ? 0.14 : 1;
      ctx.fillStyle = `hsl(${hue} ${CONFIG.memorySat}% ${CONFIG.memoryLig}%)`;
      ctx.fillRect(x - CONFIG.memorySize / 2, y - CONFIG.memorySize / 2, CONFIG.memorySize, CONFIG.memorySize);
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - CONFIG.memoryCoreSize / 2, y - CONFIG.memoryCoreSize / 2, CONFIG.memoryCoreSize, CONFIG.memoryCoreSize);
      if (this.hovered === p || this.selected === p) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2 / this.cam.s;
        ctx.beginPath();
        ctx.arc(x, y, (11 + Math.sin(now * 0.006) * 2.2) / this.cam.s, 0, Math.PI * 2);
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
    let best = null;
    let bestD = Infinity;
    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      const wp = this.pointWorld(p);
      const sp = this.worldToScreen(wp.x, wp.y);
      const d = Math.hypot(sp.x - sx, sp.y - sy);
      if (d < bestD) { bestD = d; best = p; }
    }
    return bestD <= 18 ? best : null;
  }

  projectPoint(point) {
    const wp = this.pointWorld(point);
    return this.worldToScreen(wp.x, wp.y);
  }

  select(point) {
    this.selected = point;
  }

  focusMemory(id) {
    const p = this.points.find((pt) => pt.memory.id === id);
    if (!p) return false;
    this.selected = p;
    const wp = this.pointWorld(p);
    const s = Math.max(this.camTarget.s, 1.5);
    this.camTarget.s = s;
    this.camTarget.x = -(wp.x - this.w / 2) * s;
    this.camTarget.y = -(wp.y - this.h / 2) * s;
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
