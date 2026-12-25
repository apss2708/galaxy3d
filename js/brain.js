/* ==========================================================================
   brain.js — the interactive brain cloud on the WebGL point engine.
   Modes: mindsight (Anatomy <-> Clusters slider) and table forms
   (grid/stream/chord/polar/nodes/lines). Every mode is a position
   function per point; transitions morph on the GPU between snapshots.
   ========================================================================== */

import { CONFIG } from './config.js';
import { PointsRenderer } from './renderer.js';

export const FORM_MODES = ['grid', 'stream', 'chord', 'polar', 'nodes', 'lines'];
export const FORM_LABELS = { grid: 'Grid', stream: 'Stream', chord: 'Chord', polar: 'Polar', nodes: 'Nodes', lines: 'Lines' };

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

function hash3(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  const a = (h >>> 0) / 4294967295;
  const b = ((h >>> 8) % 10000) / 10000;
  const c = ((h >>> 16) % 10000) / 10000;
  return [a, b, c];
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const easeLocal = (t, delay) => {
  const l = clamp((t - delay) / 0.55, 0, 1);
  return l * l * (3 - 2 * l);
};
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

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

    this.ambient = [];
    this.points = [];
    this.memoryLinks = [];
    this.groupByTopic = new Map();
    this.topicCentresCluster = [];
    this.topicAnchorsF = new Map();
    this.figurePool = null;
    this._formMeta = null;

    // mode state: morph view (anatomy<->clusters slider) or a table form
    this.viewMode = 'morph';       // 'morph' | 'form' | 'morphPending'
    this.modeFrom = 'anatomy';
    this.modeTo = 'clusters';
    this._transition = false;
    this._fbT = 0;
    this._fbAnim = null;
    this.layoutMix = 0;
    this.layout = 'anatomy';
    this._ambLayout = 'anatomy';
    this.axes = { x: 'folder', y: 'time' };
    this.countsMode = true;
    this.showLinks = true;
    this.palette = 'rainbow';
    this.formBounds = { x0: 0.07, x1: 0.95, y0: 0.13, y1: 0.89 };

    this.topicFilter = null;
    this.periodNorm = { min: 0, max: 1 };
    this.spanMs = null;

    this.cam = { x: 0, y: 0, s: 1 };
    this.camTarget = { x: 0, y: 0, s: 1 };

    this.hovered = null;
    this.selected = null;
    this.mouseWorld = null;  // cursor light position (world px) | null
    this.hotIds = null; // Set<memoryId> | null (talk-pane lighting, step G)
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

  morphTNow() {
    return this.glOK ? this.renderer.morphT : (this._transition ? (this._fbT || 0) : this.layoutMix);
  }

  /* position of a point in a given mode (normalised coords) */
  posForAny(p, mode, isMem) {
    if (mode === 'anatomy') return isMem ? this.toNormF(p.au, p.av) : { x: p.nx, y: p.ny };
    if (mode === 'clusters') return isMem ? { x: p.cx, y: p.cy } : { x: p.cnx, y: p.cny };
    if (mode === 'morphBlend') {
      const a = this.posForAny(p, 'anatomy', isMem);
      const c = this.posForAny(p, 'clusters', isMem);
      const e = easeLocal(this.layoutMix, p.delay);
      return { x: lerp(a.x, c.x, e), y: lerp(a.y, c.y, e) };
    }
    return this.formPos(p, mode, isMem);
  }

  /* currently displayed position (morph-aware) */
  dispPos(p, isMem) {
    if (this._transition) {
      const e = easeLocal(this.morphTNow(), p.delay);
      const from = p.snap || this.posForAny(p, this.modeFrom, isMem);
      const to = this.posForAny(p, this.modeTo, isMem);
      return { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) };
    }
    if (this.viewMode === 'form') return this.posForAny(p, this.modeTo, isMem);
    const a = this.posForAny(p, 'anatomy', isMem);
    const c = this.posForAny(p, 'clusters', isMem);
    const e = easeLocal(this.layoutMix, p.delay);
    return { x: lerp(a.x, c.x, e), y: lerp(a.y, c.y, e) };
  }

  displayNorm(p) { return this.dispPos(p, true); }
  ambientDisplayNorm(p) { return this.dispPos(p, false); }

  pointWorld(p) {
    const d = this.dispPos(p, true);
    return { x: d.x * this.w, y: d.y * this.h };
  }

  /** Same drift the vertex shader applies to a star (world px). */
  starDrift(p, now) {
    if (this.instant || this.viewMode === 'form' || !this.renderer?.drift) return { dx: 0, dy: 0 };
    const t = (now * 0.001) % 100;
    const ph1 = p.growth * 25.1327 + p.delay * 20;
    const ph2 = p.growth * 43.9823 + p.delay * 31;
    const a = this.renderer.drift;
    return { dx: a * Math.sin(t * 0.50265 + ph1), dy: a * Math.cos(t * 0.37699 + ph2) };
  }

  snapshotAll() {
    for (const p of this.ambient) p.snap = this.dispPos(p, false);
    for (const p of this.points) p.snap = this.dispPos(p, true);
  }

  /* ── spine figure pool (figure units, aspect-independent) ─── */
  buildFigurePool() {
    const F = CONFIG.figure;
    const pool = [];
    const total = F.poolSize;
    const nBrain = Math.round(total * F.weights.brain);
    const nCord = Math.round(total * F.weights.cord);
    const nBranch = total - nBrain - nCord;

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

    for (let i = 0; i < nCord; i++) {
      const t = Math.random();
      const [u, v] = cordPoint(F.cord, t);
      const sig = 0.006 * (1.1 - t) + 0.002;
      pool.push({ u: u + randn() * sig, v: v + randn() * sig, region: 'cord', alphaMul: 0.9 });
    }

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
      const s = Math.pow(Math.random(), 1.35);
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

  /* ── form layout meta (group record shares + sectors) ─────── */
  computeFormMeta() {
    const G = Math.max(this.groupByTopic.size, 1);
    // Shares are real entry counts — chart geometry and "Scale by count"
    // follow the record, not the ambient star-field coverage.
    const counts = new Array(G).fill(0);
    for (const p of this.points) counts[p.group]++;
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    const groups = counts.map((c, i) => {
      const share = c / total;
      const g = { id: i, count: c, share, start: acc * Math.PI * 2, span: share * Math.PI * 2 };
      acc += share;
      return g;
    });
    this._formMeta = { groups, total };
    return this._formMeta;
  }

  formPos(p, mode, isMem) {
    const meta = this._formMeta || this.computeFormMeta();
    const G = meta.groups.length;
    // ambient dots are re-dealt by record share in forms (density = value)
    const g = Math.max(0, Math.min(G - 1, isMem ? p.group : (p.formGroup ?? p.group ?? 0)));
    const grp = meta.groups[g];
    const t = isMem ? p.timeNorm : (p.formT ?? p.growth);
    const jx = p.jx ?? 0.5, jy = p.jy ?? 0.5, jr = p.jr ?? 0.5;
    const { x0: X0, x1: X1, y0: Y0, y1: Y1 } = this.formBounds;
    const CX = (X0 + X1) / 2, CY = (Y0 + Y1) / 2;

    switch (mode) {
      case 'grid': {
        if (this.axes.x === 'folder') {
          const cols = Math.max(G, 1), rows = 24;
          const cellW = (X1 - X0) / cols, cellH = (Y1 - Y0) / rows;
          const row = Math.min(rows - 1, Math.floor(t * rows));
          return { x: X0 + g * cellW + (0.05 + jx * 0.9) * cellW, y: Y0 + row * cellH + (0.12 + jy * 0.76) * cellH };
        }
        const cols = 48, rows = Math.max(G, 1);
        const cellW = (X1 - X0) / cols, cellH = (Y1 - Y0) / rows;
        const col = Math.min(cols - 1, Math.floor(t * cols));
        return { x: X0 + col * cellW + (0.08 + jx * 0.84) * cellW, y: Y0 + g * cellH + (0.12 + jy * 0.76) * cellH };
      }
      case 'stream': {
        if (this.axes.y === 'folder') {
          const totalH = Y1 - Y0;
          let y0 = Y0;
          for (let i = 0; i < g; i++) y0 += totalH * (this.countsMode ? meta.groups[i].share : 1 / G);
          const bh = totalH * (this.countsMode ? grp.share : 1 / G);
          const wave = Math.sin(t * 9 + g * 1.7) * 0.004;
          return { x: X0 + t * (X1 - X0), y: y0 + (0.14 + jy * 0.72) * bh + wave };
        }
        const totalW = X1 - X0;
        let x0 = X0;
        for (let i = 0; i < g; i++) x0 += totalW * (this.countsMode ? meta.groups[i].share : 1 / G);
        const bw = totalW * (this.countsMode ? grp.share : 1 / G);
        return { x: x0 + (0.14 + jx * 0.72) * bw, y: Y0 + t * (Y1 - Y0) };
      }
      case 'chord': {
        const Rpx = Math.min((X1 - X0) * this.w, (Y1 - Y0) * this.h) * 0.46;
        const rx = Rpx / Math.max(this.w, 1), ry = Rpx / Math.max(this.h, 1);
        const ang = grp.start + (0.05 + jy * 0.90) * grp.span;
        const rr = 0.80 + 0.20 * jr;
        return { x: CX + Math.cos(ang) * rx * rr, y: CY + Math.sin(ang) * ry * rr };
      }
      case 'polar': {
        const Rpx = Math.min((X1 - X0) * this.w, (Y1 - Y0) * this.h) * 0.48;
        const rx = Rpx / Math.max(this.w, 1), ry = Rpx / Math.max(this.h, 1);
        const ang = grp.start + (0.06 + jy * 0.88) * grp.span;
        const rr = 0.12 + 0.88 * t;
        return { x: CX + Math.cos(ang) * rx * rr, y: CY + Math.sin(ang) * ry * rr };
      }
      case 'nodes': {
        const cx = G === 1 ? CX : lerp(X0 + 0.06, X1 - 0.06, g / (G - 1));
        const cy = CY;
        // size by sqrt(share) (area = share), capped at the lane spacing so
        // neighbouring node circles stay distinct instead of merging
        const spacing = G > 1 ? ((X1 - X0 - 0.12) / (G - 1)) * this.w : Infinity;
        const base = Math.sqrt(grp.share) * Math.min(this.w, this.h || 1) * 0.15;
        const rPx = Math.min(spacing * 0.46, Math.max(14, base)) * (this.countsMode ? 1 : 0.8);
        const ang = jy * Math.PI * 2;
        const rr = Math.sqrt(jr) * rPx;
        return { x: cx + Math.cos(ang) * rr / Math.max(this.w, 1), y: cy + Math.sin(ang) * rr / Math.max(this.h, 1) };
      }
      case 'lines': {
        const laneY = Y0 + (g + 0.5) * (Y1 - Y0) / Math.max(G, 1);
        const spike = Math.pow(jy, 2.5) * 0.085 * (0.35 + 0.65 * jr);
        return { x: X0 + t * (X1 - X0), y: laneY - spike + (jx - 0.5) * 0.006 };
      }
      default:
        return { x: 0.5, y: 0.5 };
    }
  }

  /* ── data ─────────────────────────────────────────────────── */
  setData(memories) {
    const aspect = this.h / Math.max(this.w, 1) || 1.6;
    const spine = CONFIG.spine;
    const F = CONFIG.figure;
    const pool = this.pool();

    this.groupByTopic = new Map();
    for (const m of memories) {
      if (!this.groupByTopic.has(m.topicId)) this.groupByTopic.set(m.topicId, this.groupByTopic.size);
    }
    const groupCount = Math.max(this.groupByTopic.size, 1);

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

    this.topicAnchorsF = new Map();
    const anchorFor = (topicId, idx) => {
      if (this.topicAnchorsF.has(topicId)) return this.topicAnchorsF.get(topicId);
      let a;
      if (idx % 3 !== 2) {
        const ang = idx * 2.399963;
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
      const [jx, jy, jr] = hash3(String(m.id));
      return { memory: m, au, av, cx, cy, d, group: grp, timeNorm: timeNormOf(m), jx, jy, jr };
    });

    const maxD = Math.max(...rawPts.map((p) => p.d), 1e-6);
    this.points = rawPts.map((p) => ({
      ...p,
      growth: p.d / maxD,
      delay: (p.d / maxD) * 0.4,
    }));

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
    this.computeFormMeta();
    this.assignFormGroups();
    this.refreshPointBuffers();
    this.buildAmbientLinkBuffer();
  }

  /* topic label anchors: centroid of displayed memory positions */
  topicAnchors() {
    const byTopic = new Map();
    for (const p of this.points) {
      const id = p.memory.topicId;
      if (!byTopic.has(id)) byTopic.set(id, { topicId: id, name: p.memory.topic.name, hue: p.memory.topic.hue, count: 0, sx: 0, sy: 0 });
      const e = byTopic.get(id);
      const d = this.dispPos(p, true);
      e.sx += d.x; e.sy += d.y; e.count++;
    }
    return [...byTopic.values()].map((e) => ({
      topicId: e.topicId, name: e.name, hue: e.hue, count: e.count,
      wx: (e.sx / e.count) * this.w, wy: (e.sy / e.count) * this.h,
    }));
  }

  recomputeAmbientClusters() {
    const centres = this.topicCentresCluster;
    const basePull = CONFIG.ambientClusterPull * (centres.length <= 2 ? 0.65 : 1);
    for (const p of this.ambient) {
      if (!centres.length) { p.cnx = p.nx; p.cny = p.ny; p.group = -1; continue; }
      let best = null, bestD = Infinity, bestIdx = 0;
      centres.forEach((c, ci) => {
        const d = (p.nx - c.x) ** 2 + (p.ny - c.y) ** 2;
        if (d < bestD) { bestD = d; best = c; bestIdx = ci; }
      });
      const pull = Math.min(0.85, basePull * (0.55 + Math.random() * 0.8));
      p.cnx = p.nx + (best.x - p.nx) * pull;
      p.cny = p.ny + (best.y - p.ny) * pull;
      p.group = bestIdx;
    }
  }

  palColor(baseHue, baseSat, baseLig, t) {
    switch (this.palette) {
      case 'mono': return { hue: baseHue, sat: 8, lig: baseLig };
      case 'ocean': return { hue: 185 + ((Math.round(baseHue) * 7) % 45), sat: 78, lig: baseLig };
      case 'lava': return { hue: (45 + 295 * t) % 360, sat: 88, lig: baseLig };
      default: return { hue: baseHue, sat: baseSat, lig: baseLig };
    }
  }

  setPalette(name) {
    this.palette = name;
    this.refreshPointBuffers();
  }

  /** Chrome theme: canvas clear colour (data palette stays independent). */
  setTheme(rgb) {
    this.themeClear = rgb;
    if (this.glOK) this.renderer.setClear(rgb[0], rgb[1], rgb[2]);
  }

  /** Living star field toggle: drift + twinkle on/off at runtime. */
  setMotion(on) {
    this.instant = !on;
  }

  /* unified point list for the renderer in a given mode */
  buildPoints(mode, posFn) {
    const { w, h } = this;
    const list = [];
    const pos = (p, isMem) => {
      // snapshots can be missing for points re-sampled by a mid-morph resize;
      // fall back to the live position instead of throwing
      const snapped = posFn ? posFn(p, isMem) : null;
      return snapped ?? this.posForAny(p, mode, isMem);
    };

    const inForm = FORM_MODES.includes(mode);
    for (const p of this.ambient) {
      const n = pos(p, false);
      const c = this.palColor(p.hue, p.sat, p.lig, p.growth);
      const dens = inForm && p.formGroup !== undefined ? this.formDensityAlpha(p) : 1;
      list.push({
        x: n.x * w, y: n.y * h,
        hue: c.hue, sat: c.sat, lig: c.lig,
        size: p.size, alpha: Math.min(1, p.alpha * dens),
        birth: p.growth, delay: p.delay, group: p.group ?? -1,
        time: inForm ? (p.formT ?? p.growth) : p.growth, hot: 0,
      });
    }
    for (const p of this.points) {
      const n = pos(p, true);
      const c = this.palColor(p.memory.topic.hue, CONFIG.memorySat, CONFIG.memoryLig, p.timeNorm);
      const hot = this.hotIds && this.hotIds.has(p.memory.id) ? 1 : 0;
      list.push({
        x: n.x * w, y: n.y * h,
        hue: c.hue, sat: c.sat, lig: c.lig,
        size: CONFIG.memorySize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group, time: p.timeNorm, hot,
      });
      list.push({
        x: n.x * w, y: n.y * h,
        r: 1, g: 1, b: 1,
        size: CONFIG.memoryCoreSize, alpha: 1,
        birth: p.growth, delay: p.delay, group: p.group, time: p.timeNorm, hot,
      });
    }
    return list;
  }

  refreshPointBuffers() {
    if (!this.w || !this.h || !this.glOK) return;
    const from = this._transition
      ? this.buildPoints(this.modeTo, (p) => p.snap)
      : this.buildPoints(this.modeFrom);
    const to = this.buildPoints(this.modeTo);
    this.renderer.setMorphLists(from, to);
    if (this._transition) {
      const cur = this.renderer.morphT;
      this.renderer.animateMorphTo(1, CONFIG.morphDurationMs * 0.6);
    } else if (this.viewMode === 'morph') {
      this.renderer.setMorphManual(this.layoutMix);
    } else {
      this.renderer.setMorphManual(1);
    }
  }

  /* ── dot-texture density (checklist D) ────────────────────────
     In table forms the ambient speck field is re-dealt to groups by
     record share, superlinearly (share^1.35): busier folders get
     visibly more dots per cell/bar/arc even where the form already
     scales their area, so density itself encodes value. Deterministic
     low-discrepancy deal, so layouts are stable. */
  assignFormGroups() {
    const meta = this._formMeta || this.computeFormMeta();
    const DOT_GAMMA = 1.35;
    const weights = meta.groups.map((g) => Math.pow(Math.max(g.share, 0), DOT_GAMMA));
    let sum = weights.reduce((a, b) => a + b, 0);
    if (sum <= 0) { for (let i = 0; i < weights.length; i++) weights[i] = 1; sum = weights.length || 1; }
    const cum = [];
    let acc = 0;
    for (const w of weights) { acc += w / sum; cum.push(acc); }
    if (cum.length) cum[cum.length - 1] = 1;
    const n = this.ambient.length;
    this.ambient.forEach((p, i) => {
      const u = (i * 0.61803398875 + 0.13) % 1;
      let g = 0;
      while (g < cum.length - 1 && u > cum[g]) g++;
      p.formGroup = g;
      // uniform low-discrepancy time for texture fills (all rows/bars used)
      p.formT = (i * 0.7548776662 + 0.41) % 1;
    });
    this._formDensity = meta.groups.map((g) => g.share);
    this._formDotShare = weights.map((w) => w / sum);
    return n;
  }

  formDensityAlpha(p) {
    if (!this._formDensity) return 1;
    const share = this._formDensity[p.formGroup] ?? 0;
    // brighter texture in busy groups, calmer in sparse ones
    return 0.72 + Math.min(1, share * 2.2) * 0.55;
  }

  /* ── mode switching ───────────────────────────────────────── */
  setForm(name) {
    if (name === 'brain') { this.enterMorphAnimated(); return; }
    if (!FORM_MODES.includes(name)) return;
    this.snapshotAll();
    this.viewMode = 'form';
    this.modeFrom = this.modeTo;
    this.modeTo = name;
    this._transition = true;
    this.assignFormGroups();
    const from = this.buildPoints(name, (p) => p.snap);
    const to = this.buildPoints(name);
    if (this.glOK) {
      this.renderer.setMorphLists(from, to);
      this.renderer.animateMorphTo(1, CONFIG.morphDurationMs);
    } else {
      this._fbT = 0;
      this._fbAnim = { kind: 'transition', start: performance.now(), dur: CONFIG.morphDurationMs };
    }
  }

  enterMorphAnimated() {
    if (this.viewMode === 'morph' && !this._transition) return;
    this.snapshotAll();
    this.viewMode = 'morphPending';
    this.modeTo = 'morphBlend';
    this._transition = true;
    const from = this.buildPoints('morphBlend', (p) => p.snap);
    const to = this.buildPoints('morphBlend');
    if (this.glOK) {
      this.renderer.setMorphLists(from, to);
      this.renderer.animateMorphTo(1, CONFIG.morphDurationMs);
    } else {
      this._fbT = 0;
      this._fbAnim = { kind: 'transition', start: performance.now(), dur: CONFIG.morphDurationMs };
    }
  }

  /* slider scrub: 0 = anatomy, 1 = clusters (morph view only) */
  setLayoutMix(v) {
    this.layoutMix = clamp(v, 0, 1);
    this._fbAnim = null;
    if (this.viewMode !== 'morph' || this._transition) {
      this.viewMode = 'morph';
      this._transition = false;
      this.modeFrom = 'anatomy';
      this.modeTo = 'clusters';
      if (this.glOK) {
        this.renderer.setMorphLists(this.buildPoints('anatomy'), this.buildPoints('clusters'));
      }
    }
    if (this.glOK) this.renderer.setMorphManual(this.layoutMix);
    else this._fbT = this.layoutMix;
  }

  toggleLayout() {
    if (this.viewMode !== 'morph') { this.enterMorphAnimated(); return 'anatomy'; }
    const target = this.layoutMix > 0.5 ? 0 : 1;
    if (this.glOK) {
      this.renderer.animateMorphTo(target, CONFIG.morphDurationMs);
    } else {
      this._fbAnim = { kind: 'layout', from: this.layoutMix, to: target, start: performance.now(), dur: CONFIG.morphDurationMs };
    }
    return target ? 'clusters' : 'anatomy';
  }

  setAxes(x, y) {
    this.axes = { x, y };
    if (this.viewMode === 'form') this.setForm(this.modeTo);
  }

  setCountsMode(b) {
    this.countsMode = !!b;
    if (this.viewMode === 'form') this.setForm(this.modeTo);
  }

  setLinks(b) { this.showLinks = !!b; }

  setFormBounds(b) {
    this.formBounds = { ...this.formBounds, ...b };
    if (this.viewMode === 'form') this.setForm(this.modeTo);
  }

  setTopicFilter(topicId) {
    this.topicFilter = topicId;
    if (this.glOK) {
      this.renderer.setHighlight(topicId == null ? -1 : (this.groupByTopic.get(topicId) ?? -1));
      this.renderer.setDimAlpha(CONFIG.dimAlpha);
    }
  }

  /* Talk-to-it lighting: Set<memoryId> of entries to keep lit (null = off) */
  setHotIds(set) {
    this.hotIds = set && set.size ? set : null;
    if (this.glOK) this.renderer.setHotDim(!!this.hotIds);
    this.refreshPointBuffers();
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
        group: -1,
        jx: Math.random(), jy: Math.random(), jr: Math.random(),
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
    // hard cap: the dense figure would otherwise generate 100k+ segments
    let finalCoords = coords;
    const segs = coords.length / 4;
    const MAXS = CONFIG.linkMaxSegments || 24000;
    if (segs > MAXS) {
      const stride = Math.ceil(segs / MAXS);
      const out = [];
      for (let i = 0; i < coords.length; i += 4 * stride) {
        out.push(coords[i], coords[i + 1], coords[i + 2], coords[i + 3]);
      }
      finalCoords = out;
    }
    this.ambientLinkCoords = new Float32Array(finalCoords);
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
    this.computeFormMeta();
    this.assignFormGroups();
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

    // fallback (no WebGL) animations
    if (!this.glOK && this._fbAnim) {
      const a = this._fbAnim;
      const t = clamp((now - a.start) / a.dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      if (a.kind === 'layout') this.layoutMix = lerp(a.from, a.to, e);
      else this._fbT = e;
      if (t >= 1) this._fbAnim = null;
    }

    // transition completion (form morphs + return-to-morph blend)
    const transDone = this.glOK ? !this.renderer.morphing : !this._fbAnim;
    if (this._transition && transDone) {
      this._transition = false;
      if (this.modeTo === 'morphBlend') {
        this.viewMode = 'morph';
        this.modeFrom = 'anatomy';
        this.modeTo = 'clusters';
        if (this.glOK) {
          this.renderer.setMorphLists(this.buildPoints('anatomy'), this.buildPoints('clusters'));
          this.renderer.setMorphManual(this.layoutMix);
        }
      }
    }

    // sync layoutMix from the renderer while in morph view
    if (this.glOK && this.viewMode === 'morph' && !this._transition) {
      this.layoutMix = this.renderer.morphT;
    }

    // ambient-link layout side tracking (morph view only)
    if (this.viewMode === 'morph') {
      const side = this.layoutMix >= 0.5 ? 'clusters' : 'anatomy';
      this.layout = side;
      if (side !== this._ambLayout) {
        this._ambLayout = side;
        this.buildAmbientLinkBuffer();
      }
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
    // star motion: off for reduced-motion/quality=instant, and off in
    // table forms where grid alignment and readability must stay crisp
    const still = this.instant || this.viewMode === 'form';
    r.twinkle = still ? 0 : CONFIG.twinkle;
    r.drift = still ? 0 : CONFIG.drift;
    if (this.mouseWorld) r.setMouse(this.mouseWorld.x, this.mouseWorld.y, CONFIG.mouseGlowR);
    else r.setMouse(0, 0, 0);
    r.lineAlpha = (this.viewMode === 'morph' && !this._transition) ? 1 : 0;

    const coords = [];
    if (this.showLinks) {
      for (const [i, j] of this.memoryLinks) {
        const a = this.points[i], b = this.points[j];
        if (!a || !b) continue;
        if (a.growth > this.progress || b.growth > this.progress) continue;
        if (this.topicFilter && a.memory.topicId !== this.topicFilter && b.memory.topicId !== this.topicFilter) continue;
        if (!this.isInPeriod(a) && !this.isInPeriod(b)) continue;
        const pa = this.pointWorld(a), pb = this.pointWorld(b);
        coords.push(pa.x, pa.y, pb.x, pb.y);
      }
    }
    const hot = this.hovered || this.selected;
    if (hot) {
      const c = this.pointWorld(hot);
      // follow the same GPU drift so the ring stays centred on the star
      const dr = this.starDrift(hot, now);
      c.x += dr.dx;
      c.y += dr.dy;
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

  /* Canvas2D fallback (no WebGL): CPU layout blend via dispPos. */
  render2D(now) {
    const ctx = this.ctx2d;
    const { w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = this.themeClear || [0, 0, 0];
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 + this.cam.x, h / 2 + this.cam.y);
    ctx.scale(this.cam.s, this.cam.s);
    ctx.translate(-w / 2, -h / 2);

    if (this.viewMode === 'morph' && this.ambientLinkCoords) {
      ctx.strokeStyle = `rgba(190,198,220,${CONFIG.linkAlpha})`;
      ctx.lineWidth = 1 / this.cam.s;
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
      const d = this.dispPos(p, false);
      const inWin = p.growth >= this.periodNorm.min - 0.02 && p.growth <= this.periodNorm.max + 0.02;
      ctx.globalAlpha = p.alpha * (inWin ? 1 : 0.28);
      ctx.fillStyle = `hsl(${p.hue.toFixed(0)} ${p.sat.toFixed(0)}% ${p.lig.toFixed(0)}%)`;
      const x = d.x * w, y = d.y * h, r = p.size / 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.2832);
      ctx.fill();
    }

    if (this.showLinks) {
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
    }

    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      const wp = this.pointWorld(p);
      const hue = p.memory.topic.hue;
      const dimmed = this.topicFilter && p.memory.topicId !== this.topicFilter;
      let ga = !this.isInPeriod(p) ? 0.06 : dimmed ? 0.14 : 1;
      if (this.hotIds && !this.hotIds.has(p.memory.id)) ga *= 0.07;
      ctx.globalAlpha = ga;
      ctx.fillStyle = `hsl(${hue} ${CONFIG.memorySat}% ${CONFIG.memoryLig}%)`;
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, CONFIG.memorySize / 2, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, CONFIG.memoryCoreSize / 2, 0, 6.2832);
      ctx.fill();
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
    const now = performance.now();
    let best = null;
    let bestD = Infinity;
    for (const p of this.points) {
      if (p.growth > this.progress) continue;
      if (!this.isInPeriod(p)) continue;
      const wp = this.pointWorld(p);
      const dr = this.starDrift(p, now);
      const sp = this.worldToScreen(wp.x + dr.dx, wp.y + dr.dy);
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
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic/no active pointer */ }
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this._dragMoved = 0;
      this._lastPinch = 0;
      c.classList.add('dragging');
    });

    c.addEventListener('pointermove', (e) => {
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.mouseWorld = this.screenToWorld(sx, sy);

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
      if (e.pointerType && e.pointerType !== 'mouse') this.mouseWorld = null; // no hover on touch
      if (wasDragging && this._pointers.size === 0 && this._dragMoved < 6) {
        const hit = this.pickAt(e.clientX, e.clientY);
        if (hit) this.selected = hit;
        this.onSelect(hit);
      }
      this._lastPinch = 0;
    };
    c.addEventListener('pointerup', endPointer);
    c.addEventListener('pointercancel', endPointer);
    c.addEventListener('pointerleave', () => { this.mouseWorld = null; });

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
