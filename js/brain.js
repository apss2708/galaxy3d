/* ==========================================================================
   brain.js — the interactive brain cloud on the WebGL point engine.
   Anatomy layout = spine figure (brain mass + cord + nerve branches, in
   figure units converted per-aspect). Clusters layout = tight per-folder
   balls. A slider (or toggle) morphs every point between them on the GPU.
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
const lerp = (a, b, t) => a + (b - a) * t;
const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const easeLocal = (t, delay) => {
  const l = clamp((t - delay) / 0.55, 0, 1);
  return l * l * (3 - 2 * l);
};

/* Catmull-Rom sample over control points [[u,v],...], t in 0..1 */
function cordPoint(ctrl, t) {
  const n = ctrl.length - 1;
  const ft = clamp(t, 0, 0.9999) * n;
  const i = Math.floor(ft);
  const u = ft - i;
  const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[Math.min(n, i + 1)], p3 = ctrl[Math.min(n, i + 2)];
  const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])];
}

const quadBez = (a, c, b, s) => {
  const m = 1 - s;
  return [m * m * a[0] + 2 * m * s * c[0] + s * s * b[0], m * m * a[1] + 2 * m * s * c[1] + s * s * b[1]];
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

    this.ambient = [];        // {nx,ny,cnx,cny,growth,delay,hue,sat,lig,size,alpha}
    this.points = [];         // memories: {memory, au,av, cx,cy, growth, delay, group}
    this.memoryLinks = [];
    this.groupByTopic = new Map();
    this.topicCentresCluster = [];
    this.topicAnchorsF = new Map(); // topicId -> [u,v] anatomy anchor (figure units)
    this.figurePool = null;

    this.layoutMix = 0;       // 0 anatomy … 1 clusters
    this.layout = 'anatomy';
    this._ambLayout = 'anatomy';
    this._animFallback = null;
    this.topicFilter = null;
    this.periodNorm = { min: 0, max: 1 };
    this.spanMs = null;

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

  /* ── figure space <-> canvas-normalised ───────────────────── */
  toNormF(u, v) {
    const A = this.h ? this.w / this.h : 1.6;
    const S = clamp(A / 1.6, 0.45, 1.05);
    return {
      x: 0.585 + (u - 0.936) * S / A,
      y: 0.45 + (v - 0.45) * S,
    };
  }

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
    const a = this.toNormF(p.au, p.av);
    const e = easeLocal(this.layoutMix, p.delay);
    return { x: a.x + (p.cx - a.x) * e, y: a.y + (p.cy - a.y) * e };
  }

  pointWorld(p) {
    const d = this.displayNorm(p);
    return { x: d.x * this.w, y: d.y * this.h };
  }

  /* ── spine figure pool (figure units, aspect-independent) ─── */
  buildFigurePool() {
    const F = CONFIG.figure;
    const pool = [];
    const total = F.poolSize;
    const nBrain = Math.round(total * F.weights.brain);
    const nCord = Math.round(total * F.weights.cord);
    const nBranch = total - nBrain - nCord;

    // brain mass: centre-biased disc with organic wobbled rim, rim-faded
    for (let i = 0; i < nBrain; i++) {
      const th = Math.random() * Math.PI * 2;
      const r0 = Math.pow(Math.random(), 1.35);
      const wob = 1 + 0.09 * Math.sin(3 * th + 1.7) + 0.06 * Math.sin(7 * th + 0.4) + 0.04 * Math.sin(13 * th + 2.9);
      const r = r0 * wob;
      pool.push({
        u: F.brainC[0] + Math.cos(th) * F.brainR[0] * r,
        v: F.brainC[1] + Math.sin(th) * F.brainR[1] * r,
        region: 'brain',
        alphaMul: 1 - r0 * 0.45,
      });
    }

    // cord: Catmull-Rom with tapering jitter
    for (let i = 0; i < nCord; i++) {
      const t = Math.random();
      const [u, v] = cordPoint(F.cord, t);
      const sig = 0.006 * (1.1 - t) + 0.002;
      pool.push({ u: u + randn() * sig, v: v + randn() * sig, region: 'cord', alphaMul: 0.9 });
    }

    // branches: quadratic beziers fanning down-out from the cord
    const branches = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < F.branchOrigins; i++) {
        const t = 0.10 + (i / Math.max(F.branchOrigins - 1, 1)) * 0.82;
        const origin = cordPoint(F.cord, t);
        const ang = side * lerp(0.30, 0.92, t) + randn() * 0.07;
        const len = lerp(0.20, 0.52, t) * (0.85 + Math.random() * 0.3);
        const dir = [Math.sin(ang), Math.cos(ang)];
        const ctrl = [origin[0] + dir[0] * len * 0.45 + side * 0.015, origin[1] + dir[1] * len * 0.45];
        const end = [origin[0] + dir[0] * len + side * 0.02, origin[1] + dir[1] * len + 0.02];
        branches.push({ origin, ctrl, end });
      }
    }
    for (let i = 0; i < nBranch; i++) {
      const b = branches[Math.floor(Math.random() * branches.length)];
      const s = Math.pow(Math.random(), 1.35); // denser near the cord
      const [u, v] = quadBez(b.origin, b.ctrl, b.end, s);
      const sig = 0.010 * (1 - s) + 0.003;
      pool.push({
        u: u + randn() * sig,
        v: v + randn() * sig,
        region: 'branch',
        alphaMul: 1 - s * 0.5,
      });
    }

    this.figurePool = pool;
    this.figureStats = {
      brain: pool.filter((p) => p.region === 'brain').length,
      cord: pool.filter((p) => p.region === 'cord').length,
      branch: pool.filter((p) => p.region === 'branch').length,
    };
    return pool;
  }

  pool() {
    return this.figurePool || this.buildFigurePool();
  }

  /* ── data ─────────────────────────────────────────────────── */
  setData(memories) {
    const ellipses = this.ellipsesForAspect();
    const aspect = this.h / Math.max(this.w, 1) || 1.6;
    const spine = CONFIG.spine;
    const F = CONFIG.figure;
    const pool = this.pool();

    this.groupByTopic = new Map();
    for (const m of memories) {
      if (!this.groupByTopic.has(m.topicId)) this.groupByTopic.set(m.topicId, this.groupByTopic.size);
    }
    const groupCount = Math.max(this.groupByTopic.size, 1);

    // cluster centres: small grid (ring breaks with 1-2 topics)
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

    // anatomy anchors on the figure, one per topic (brain sectors / cord+branch)
    this.topicAnchorsF = new Map();
    const anchorFor = (topicId, idx) => {
      if (this.topicAnchorsF.has(topicId)) return this.topicAnchorsF.get(topicId);
      let a;
      if (idx % 3 !== 2) {
        const ang = idx * 2.399963; // golden-angle sectors of the brain mass
        a = [
          F.brainC[0] + Math.cos(ang) * F.brainR[0] * 0.55,
          F.brainC[1] + Math.sin(ang) * F.brainR[1] * 0.55,
        ];
      } else {
        const t = ((idx * 37) % 10) / 10 * 0.8 + 0.08;
        const c = cordPoint(F.cord, t);
        const side = idx % 2 ? 1 : -1;
        const ang = side * lerp(0.3, 0.9, t);
        a = [c[0] + Math.sin(ang) * 0.17, c[1] + Math.cos(ang) * 0.17];
      }
      this.topicAnchorsF.set(topicId, a);
      return a;
    };

    const nearestPool = (au, av) => {
      let best = pool[0], bestD = Infinity;
      for (const p of pool) {
        const d = (p.u - au) ** 2 + (p.v - av) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      return best;
    };

    // record time span (for period filtering + normalised entry dates)
    const times = memories.map((m) => Date.parse(m.created_at)).filter((t) => !isNaN(t));
    let spanMin = times.length ? Math.min(...times) : Date.now() - 86400000;
    let spanMax = times.length ? Math.max(...times) : Date.now();
    if (spanMax - spanMin < 3600000) { spanMin -= 43200000; spanMax += 43200000; }
    this.spanMs = { min: spanMin, max: spanMax };
    const timeNormOf = (m) => {
      const t = Date.parse(m.created_at);
      return isNaN(t) ? 0.5 : clamp((t - spanMin) / (spanMax - spanMin), 0, 1);
    };

    const rawPts = memories.map((m) => {
      const grp = this.groupByTopic.get(m.topicId);
      const anchor = anchorFor(m.topicId, grp);
      const snap = nearestPool(anchor[0], anchor[1]);
      const au = snap.u + randn() * 0.004;
      const av = snap.v + randn() * 0.004;
      const cc = this.topicCentresCluster[grp] || { x: 0.58, y: 0.5 };
      const cx = clamp(cc.x + randn() * CONFIG.clusterBallSpread * 1.5, 0.03, 0.97);
      const cy = clamp(cc.y + randn() * CONFIG.clusterBallSpread, 0.04, 0.96);
      const an = this.toNormF(au, av);
      const d = Math.hypot(an.x - spine.x, (an.y - spine.y) * aspect);
      return { memory: m, au, av, cx, cy, d, group: grp, timeNorm: timeNormOf(m) };
    });

    const maxD = Math.max(...rawPts.map((p) => p.d), 1e-6);
    this.points = rawPts.map((p) => ({
      ...p,
      growth: p.d / maxD,
      delay: (p.d / maxD) * 0.4,
    }));

    // same-topic nearest + nearest overall links (by anatomy distance)
    const pairs = new Set();
    const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    this.points.forEach((p, i) => {
      let bestSame = -1, bestSameD = Infinity, bestAny = -1, bestAnyD = Infinity;
      this.points.forEach((q, j) => {
        if (i === j) return;
        const d = (p.au - q.au) ** 2 + (p.av - q.av) ** 2;
        if (d < bestAnyD) { bestAnyD = d; bestAny = j; }
        if (q.memory.topicId === p.memory.topicId && d < bestSameD) { bestSameD = d; bestSame = j; }
      });
      if (bestSame >= 0) pairs.add(key(i, bestSame));
      if (bestAny >= 0) pairs.add(key(i, bestAny));
    });
    this.memoryLinks = [...pairs].map((s) => s.split(':').map(Number));

    this.recomputeAmbientClusters();
    this.refreshPointBuffers();
    this.buildAmbientLinkBuffer();
  }

  /* topic label anchors in world px (blended anatomy<->clusters) */
  topicAnchors() {
    const out = [];
    const counts = new Map();
    for (const p of this.points) counts.set(p.memory.topicId, (counts.get(p.memory.topicId) || 0) + 1);
    for (const [topicId, grp] of this.groupByTopic) {
      const sample = this.points.find((p) => p.memory.topicId === topicId);
      if (!sample) continue;
      const aF = this.topicAnchorsF.get(topicId) || CONFIG.figure.brainC;
      const an = this.toNormF(aF[0], aF[1]);
      const cc = this.topicCentresCluster[grp] || { x: 0.585, y: 0.5 };
      const e = easeLocal(this.layoutMix, 0.2);
      const nx = an.x + (cc.x - an.x) * e;
      const ny = an.y + (cc.y - an.y) * e;
      out.push({
        topicId,
        name: sample.memory.topic.name,
        hue: sample.memory.topic.hue,
        count: counts.get(topicId) || 0,
        wx: nx * this.w,
        wy: ny * this.h,
      });
    }
    return out;
  }

  recomputeAmbientClusters() {
    const centres = this.topicCentresCluster;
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

  /* unified point list for the renderer ('anatomy' | 'clusters') */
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
        birth: p.growth, delay: p.delay, group: -1, time: p.growth,
      });
    }
    for (const p of this.points) {
      let nx, ny;
      if (layout === 'clusters') { nx = p.cx; ny = p.cy; }
      else { const an = this.toNormF(p.au, p.av); nx = an.x; ny = an.y; }
      const hue = p.memory.topic.hue;
      list.push({
        x: nx * w, y: ny * h,
        hue, sat: CONFIG.memorySat, lig: CONFIG.memoryLig,
        size: CONFIG.memorySize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group, time: p.timeNorm,
      });
      list.push({
        x: nx * w, y: ny * h,
        r: 1, g: 1, b: 1,
        size: CONFIG.memoryCoreSize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group, time: p.timeNorm,
      });
    }
    return list;
  }

  refreshPointBuffers() {
    if (!this.w || !this.h) return;
    if (this.glOK) {
      this.renderer.setMorphLists(this.buildPoints('anatomy'), this.buildPoints('clusters'));
      this.renderer.setMorphManual(this.layoutMix);
    }
  }

  /* slider scrub: 0 = anatomy, 1 = clusters */
  setLayoutMix(v) {
    this.layoutMix = clamp(v, 0, 1);
    this._animFallback = null;
    if (this.glOK) this.renderer.setMorphManual(this.layoutMix);
  }

  toggleLayout() {
    const target = this.layoutMix > 0.5 ? 0 : 1;
    if (this.glOK) {
      this.renderer.animateMorphTo(target, CONFIG.morphDurationMs);
    } else {
      this._animFallback = { from: this.layoutMix, to: target, start: performance.now(), dur: CONFIG.morphDurationMs };
    }
    return target === 1 ? 'clusters' : 'anatomy';
  }

  setTopicFilter(topicId) {
    this.topicFilter = topicId;
    if (this.glOK) {
      this.renderer.setHighlight(topicId == null ? -1 : (this.groupByTopic.get(topicId) ?? -1));
      this.renderer.setDimAlpha(CONFIG.dimAlpha);
    }
  }

  /* ── period (time window) ─────────────────────────────────── */
  span() {
    return this.spanMs || { min: Date.now() - 86400000, max: Date.now() };
  }

  setPeriod(min, max) {
    this.periodNorm = { min: clamp(Math.min(min, max), 0, 1), max: clamp(Math.max(min, max), 0, 1) };
    if (this.glOK) this.renderer.setWindow(this.periodNorm.min, this.periodNorm.max);
  }

  isInPeriod(p) {
    const { min, max } = this.periodNorm;
    return p.timeNorm >= min - 0.02 && p.timeNorm <= max + 0.02;
  }

  /* ── ambient sampling: 90% spine figure, 10% silhouette halo ── */
  sampleAmbient() {
    const pool = this.pool();
    const ellipses = this.ellipsesForAspect();
    const hc = CONFIG.figureCenterNorm;
    const spine = CONFIG.spine;
    const haloShare = CONFIG.figure.haloFraction;
    const haloCount = Math.round(this.ambientCount * haloShare);
    const figCount = this.ambientCount - haloCount;
    const raw = [];

    for (let i = 0; i < figCount; i++) {
      const src = pool[Math.floor(Math.random() * pool.length)];
      const u = src.u + randn() * 0.0022;
      const v = src.v + randn() * 0.0022;
      const n = this.toNormF(u, v);
      raw.push({ nx: n.x, ny: n.y, alphaMul: src.alphaMul });
    }

    let tries = 0;
    while (raw.length < this.ambientCount && tries < haloCount * 40) {
      tries++;
      const x = Math.random();
      const y = Math.random();
      const r = insideRadius(x, y, ellipses);
      if (r >= 1) continue;
      if (Math.random() > Math.max(0.22, 1 - CONFIG.rimFalloff * r * r)) continue;
      raw.push({ nx: x, ny: y, alphaMul: 0.35 });
    }

    let maxD = 0;
    for (const p of raw) {
      p.d = Math.hypot(p.nx - spine.x, p.ny - spine.y);
      if (p.d > maxD) maxD = p.d;
    }

    this.ambient = raw.map((p, i) => {
      const angle = Math.atan2(-(p.ny - hc.y), p.nx - hc.x) * 180 / Math.PI;
      let hue = hueAt(angle) + (Math.random() * 2 - 1) * CONFIG.hueJitter;
      if (Math.random() < CONFIG.outlierChance) hue = Math.random() * 360;
      hue = ((hue % 360) + 360) % 360;
      const growth = maxD ? p.d / maxD : 0;
      return {
        nx: p.nx, ny: p.ny, cnx: p.nx, cny: p.ny,
        growth,
        delay: growth * 0.4 + ((i * 2654435761) % 1000) / 1000 * 0.05,
        hue,
        sat: CONFIG.ambientSat[0] + Math.random() * (CONFIG.ambientSat[1] - CONFIG.ambientSat[0]),
        lig: CONFIG.ambientLig[0] + Math.random() * (CONFIG.ambientLig[1] - CONFIG.ambientLig[0]),
        size: CONFIG.sizeMin + Math.random() * (CONFIG.sizeMax - CONFIG.sizeMin),
        alpha: (CONFIG.ambientAlpha[0] + Math.random() * (CONFIG.ambientAlpha[1] - CONFIG.ambientAlpha[0])) * (p.alphaMul ?? 1),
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
    this.refreshPointBuffers();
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
    // fallback morph animation (no WebGL)
    if (!this.glOK && this._animFallback) {
      const a = this._animFallback;
      const t = clamp((now - a.start) / a.dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      this.layoutMix = a.from + (a.to - a.from) * e;
      if (t >= 1) this._animFallback = null;
    }
    if (this.glOK) this.layoutMix = this.renderer.morphT;

    const side = this.layoutMix >= 0.5 ? 'clusters' : 'anatomy';
    if (side !== this._ambLayout) {
      this._ambLayout = side;
      this.layout = side;
      this.buildAmbientLinkBuffer();
    } else {
      this.layout = side;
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
      const rad = (11 + Math.sin(now * 0.006) * 2.2) / Math.max(this.cam.s, 0.001);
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

  /* Canvas2D fallback (no WebGL): CPU layout blend, anatomy ambient. */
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
      const e = easeLocal(this.layoutMix, p.delay);
      const nx = p.nx + (p.cnx - p.nx) * e;
      const ny = p.ny + (p.cny - p.ny) * e;
      const inWin = p.growth >= this.periodNorm.min - 0.02 && p.growth <= this.periodNorm.max + 0.02;
      ctx.globalAlpha = p.alpha * (inWin ? 1 : 0.28);
      ctx.fillStyle = `hsl(${p.hue.toFixed(0)} ${p.sat.toFixed(0)}% ${p.lig.toFixed(0)}%)`;
      ctx.fillRect(nx * w - p.size / 2, ny * h - p.size / 2, p.size, p.size);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    for (const [i, j] of this.memoryLinks) {
      const a = this.points[i], b = this.points[j];
      if (!a || !b) continue;
      const pa = this.pointWorld(a), pb = this.pointWorld(b);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();

    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      const wp = this.pointWorld(p);
      const hue = p.memory.topic.hue;
      const dimmed = this.topicFilter && p.memory.topicId !== this.topicFilter;
      ctx.globalAlpha = !this.isInPeriod(p) ? 0.06 : dimmed ? 0.14 : 1;
      ctx.fillStyle = `hsl(${hue} ${CONFIG.memorySat}% ${CONFIG.memoryLig}%)`;
      ctx.fillRect(wp.x - CONFIG.memorySize / 2, wp.y - CONFIG.memorySize / 2, CONFIG.memorySize, CONFIG.memorySize);
      ctx.fillStyle = '#fff';
      ctx.fillRect(wp.x - CONFIG.memoryCoreSize / 2, wp.y - CONFIG.memoryCoreSize / 2, CONFIG.memoryCoreSize, CONFIG.memoryCoreSize);
      if (this.hovered === p || this.selected === p) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2 / this.cam.s;
        ctx.beginPath();
        ctx.arc(wp.x, wp.y, (11 + Math.sin(now * 0.006) * 2.2) / this.cam.s, 0, Math.PI * 2);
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
      if (!this.isInPeriod(p)) continue;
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
