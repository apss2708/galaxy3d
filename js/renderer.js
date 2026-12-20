/* ==========================================================================
   renderer.js — WebGL point engine (foundation for mindsight).
   One draw call for every point; layout morphs run entirely on the GPU
   (per-point staggered interpolation in the vertex shader), so switching
   layouts/forms is a uniform update, not 45k CPU lerps.
   ========================================================================== */

const VERT = `
  attribute vec2  aPos;      // from-position (world px)
  attribute vec2  aPosTo;    // to-position (world px)
  attribute vec3  aColor;
  attribute float aSize;     // css px diameter
  attribute float aAlpha;    // from alpha
  attribute float aAlphaTo;  // to alpha
  attribute float aBirth;    // reveal order 0..1 (spine-out growth)
  attribute float aDelay;    // morph stagger 0..0.45
  attribute float aGroup;    // topic group id (-1 = ambient)
  attribute float aTime;     // normalised date 0..1 (period window filter)
  attribute float aHot;      // 1 = lit by Talk-to-it / ask matches

  uniform vec2  uCanvas;     // css px size
  uniform vec3  uCam;        // x offset, y offset, scale
  uniform float uMorph;      // 0..1 layout morph progress
  uniform float uReveal;     // 0..1 growth reveal
  uniform float uHighlight;  // group id to keep lit (-1 = all)
  uniform float uDimAlpha;   // alpha multiplier for non-highlighted
  uniform float uWinMin;     // period window start (normalised, pre-expanded)
  uniform float uWinMax;     // period window end (normalised, pre-expanded)
  uniform float uHotDim;     // 1 = dim non-hot points
  uniform float uPointScale; // dpr * cam.scale
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uDrift;     // world-px star wander (0 = still)
  uniform vec2  uMouse;     // cursor position, world px
  uniform float uMouseR;    // cursor glow radius, world px (0 = off)

  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    // staggered morph with smoothstep easing, on the GPU
    float local = clamp((uMorph - aDelay) / 0.55, 0.0, 1.0);
    float e = local * local * (3.0 - 2.0 * local);
    vec2 pos = mix(aPos, aPosTo, e);
    float alpha = mix(aAlpha, aAlphaTo, e);

    // star drift: every point wanders on its own slow orbit.
    // uTime is wrapped to [0,100) by the CPU and frequencies are integer
    // multiples of 2pi/100, so the loop is seamless and mediump-precision
    // stays accurate for arbitrarily long sessions.
    if (uDrift > 0.0) {
      float ph1 = aBirth * 25.1327 + aDelay * 20.0;
      float ph2 = aBirth * 43.9823 + aDelay * 31.0;
      pos += uDrift * vec2(sin(uTime * 0.50265 + ph1), cos(uTime * 0.37699 + ph2));
    }

    // cursor light: nearby stars swell and brighten
    float mg = 0.0;
    if (uMouseR > 0.0) {
      mg = 1.0 - smoothstep(0.0, uMouseR, distance(pos, uMouse));
    }

    // world (css px) -> screen (css px) -> clip
    vec2 p = (pos - uCanvas * 0.5) * uCam.z + uCanvas * 0.5 + uCam.xy;
    gl_Position = vec4(p / uCanvas * 2.0 - 1.0, 0.0, 1.0);
    gl_Position.y = -gl_Position.y;

    // 1.5x sprite room for the glow halo; cursor swells it further
    gl_PointSize = max(aSize * uPointScale * (1.5 + mg * 0.9), 2.0);

    // growth reveal: points appear in birth order
    float rev = smoothstep(aBirth, aBirth + 0.05, uReveal);

    // highlight / dim by group
    float lit = (uHighlight < -0.5 || abs(aGroup - uHighlight) < 0.5) ? 1.0 : uDimAlpha;

    // period window: memories ghost to 5%, ambient only dims to 28%
    float win = smoothstep(uWinMin, uWinMin + 0.03, aTime) * (1.0 - smoothstep(uWinMax - 0.03, uWinMax, aTime));
    float timeMul = (aGroup < -0.5) ? mix(0.28, 1.0, win) : mix(0.05, 1.0, win);

    // talk-to-it lighting: non-matching points recede
    float hotF = (uHotDim > 0.5 && aHot < 0.5) ? 0.07 : 1.0;

    // star shimmer: each point pulses on its own beat. Frequency is a
    // quantised harmonic of 2pi/100 (matching the wrapped uTime) so the
    // twinkle loops seamlessly and stays precise on mediump GPUs.
    float ph = aBirth * 6.2831 + aDelay * 37.0;
    float w = 18.0 + floor(fract(aBirth * 7.3) * 23.0);
    float tw = max(0.0, 1.0 + uTwinkle * 0.55 * sin(uTime * w * 0.0628319 + ph));

    vColor = aColor;
    vAlpha = alpha * rev * lit * tw * timeMul * hotF * (1.0 + mg * 0.8);
  }
`;

const FRAG = `
  precision mediump float;
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    // round star: bright core + soft halo (sprite is 1.5x the nominal size)
    vec2 pc = gl_PointCoord - 0.5;
    float d = length(pc) * 2.0;           // 0 at centre, 1 at sprite edge
    if (d > 1.0) discard;
    float core = smoothstep(0.8, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 1.6);
    // weights keep total emitted light >= the old square profile
    float a = vAlpha * (core * 1.2 + halo * 0.7);
    if (a < 0.004) discard;
    // only the very centre whitens — hue stays vivid everywhere else
    vec3 col = mix(vColor, vec3(1.0), smoothstep(0.30, 0.0, d) * 0.45);
    gl_FragColor = vec4(col, min(a, 1.0));
  }
`;

const LINE_VERT = `
  attribute vec2 aPos;
  uniform vec2 uCanvas;
  uniform vec3 uCam;
  void main() {
    vec2 p = (aPos - uCanvas * 0.5) * uCam.z + uCanvas * 0.5 + uCam.xy;
    gl_Position = vec4(p / uCanvas * 2.0 - 1.0, 0.0, 1.0);
    gl_Position.y = -gl_Position.y;
  }
`;

const LINE_FRAG = `
  precision mediump float;
  uniform vec4 uColor;
  void main() { gl_FragColor = uColor; }
`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error('shader compile:', gl.getShaderInfoLog(sh));
    return null;
  }
  return sh;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

const hslToRgb = (h, s, l) => {
  h = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
};

export class PointsRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ok = false;
    this.count = 0;
    this.morphT = 1;
    this._morphStart = 0;
    this._morphDur = 0;
    this.view = { x: 0, y: 0, s: 1 };
    this.reveal = 1;
    this.highlight = -1;
    this.winMin = -0.02;
    this.winMax = 1.02;
    this.hotDim = 0;
    this.dimAlpha = 0.1;
    this.twinkle = 0.1;
    this.drift = 0;        // world-px star wander (set by brain each frame)
    this.mouseX = -1e5;    // cursor, world px (off-screen = no glow)
    this.mouseY = -1e5;
    this.mouseR = 0;
    this.clearR = 0;       // canvas clear colour (chrome theme)
    this.clearG = 0;
    this.clearB = 0;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.lineAlpha = 1;    // multiplier for ambient links
    this.memLineAlpha = 1; // multiplier for memory links
    this._cur = null;      // JS copy of current targets (pos/alpha lanes)

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const prog = program(gl, VERT, FRAG);
    const lineProg = program(gl, LINE_VERT, LINE_FRAG);
    if (!prog || !lineProg) return;

    this.gl = gl;
    this.prog = prog;
    this.lineProg = lineProg;
    this.u = {};
    for (const n of ['uCanvas', 'uCam', 'uMorph', 'uReveal', 'uHighlight', 'uDimAlpha', 'uWinMin', 'uWinMax', 'uHotDim', 'uPointScale', 'uTime', 'uTwinkle', 'uDrift', 'uMouse', 'uMouseR']) {
      this.u[n] = gl.getUniformLocation(prog, n);
    }
    this.lu = {
      uCanvas: gl.getUniformLocation(lineProg, 'uCanvas'),
      uCam: gl.getUniformLocation(lineProg, 'uCam'),
      uColor: gl.getUniformLocation(lineProg, 'uColor'),
    };
    this.loc = {};
    for (const n of ['aPos', 'aPosTo', 'aColor', 'aSize', 'aAlpha', 'aAlphaTo', 'aBirth', 'aDelay', 'aGroup', 'aTime', 'aHot']) {
      this.loc[n] = gl.getAttribLocation(prog, n);
    }
    this.lineLoc = gl.getAttribLocation(lineProg, 'aPos');

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.ok = true;
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
    if (!this.ok) return;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setView(x, y, s) { this.view = { x, y, s }; }
  setReveal(v) { this.reveal = v; }
  setHighlight(groupIdx) { this.highlight = groupIdx == null ? -1 : groupIdx; }
  setDimAlpha(a) { this.dimAlpha = a; }
  /** Period window in normalised time; expanded in-shader-side by margin. */
  setWindow(min, max) {
    this.winMin = Math.min(min, max) - 0.02;
    this.winMax = Math.max(min, max) + 0.02;
  }

  setHotDim(on) { this.hotDim = on ? 1 : 0; }

  /** Cursor light: world-px position + radius (0 radius = glow off). */
  setMouse(x, y, r) {
    this.mouseX = x; this.mouseY = y; this.mouseR = r || 0;
  }

  /** Canvas clear colour (chrome theme: noir = black, paper = warm white). */
  setClear(r, g, b) {
    this.clearR = r / 255; this.clearG = g / 255; this.clearB = b / 255;
  }

  _pack(list, to) {
    // list items: {x,y,hue,sat,lig,size,alpha(group alpha),birth,delay,group}
    // or {x,y,r,g,b,...}. Returns packed arrays object.
    const n = list.length;
    const pos = new Float32Array(n * 2);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const alp = new Float32Array(n);
    const birth = new Float32Array(n);
    const delay = new Float32Array(n);
    const grp = new Float32Array(n);
    const tim = new Float32Array(n);
    const hot = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const p = list[i];
      pos[i * 2] = p.x; pos[i * 2 + 1] = p.y;
      let rgb;
      if (p.r !== undefined) rgb = [p.r, p.g, p.b];
      else {
        // sat/lig arrive as percents (0..100) from config; hslToRgb wants 0..1
        const s = p.sat > 1 ? p.sat / 100 : p.sat;
        const l = p.lig > 1 ? p.lig / 100 : p.lig;
        rgb = hslToRgb(p.hue, s, l);
      }
      col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
      size[i] = p.size;
      alp[i] = p.alpha;
      birth[i] = p.birth;
      delay[i] = p.delay;
      grp[i] = p.group;
      tim[i] = p.time !== undefined ? p.time : 0.5;
      hot[i] = p.hot ? 1 : 0;
    }
    return { pos, col, size, alp, birth, delay, grp, tim, hot, n };
  }

  _upload(packed) {
    const gl = this.gl;
    if (this.bufs) for (const b of Object.values(this.bufs)) gl.deleteBuffer(b);
    const mk = (data, itemSize, loc) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return buf;
    };
    this.bufs = {
      aPos: mk(packed.pos, 2),
      aPosTo: mk(packed.pos.slice(), 2),
      aColor: mk(packed.col, 3),
      aSize: mk(packed.size, 1),
      aAlpha: mk(packed.alp, 1),
      aAlphaTo: mk(packed.alp.slice(), 1),
      aBirth: mk(packed.birth, 1),
      aDelay: mk(packed.delay, 1),
      aGroup: mk(packed.grp, 1),
      aTime: mk(packed.tim, 1),
      aHot: mk(packed.hot, 1),
    };
    this._cur = {
      pos: packed.pos.slice(),
      alp: packed.alp.slice(),
      packed,
    };
    this.count = packed.n;
    this.morphT = 1;
  }

  /** Snap all points to a layout (no animation). */
  setPoints(list) {
    if (!this.ok) return;
    this._upload(this._pack(list));
  }

  /** Set from/to point lists without animating (slider scrubbing). */
  setMorphLists(fromList, toList) {
    if (!this.ok) return;
    const from = this._pack(fromList);
    const to = this._pack(toList);
    if (from.n !== to.n) { this.setPoints(toList); return; }
    this._upload(from);
    const gl = this.gl;
    const up = (name, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    };
    up('aPosTo', to.pos);
    up('aAlphaTo', to.alp);
    up('aColor', to.col);
    up('aSize', to.size);
    up('aBirth', to.birth);
    up('aDelay', to.delay);
    up('aGroup', to.grp);
    up('aTime', to.tim);
    up('aHot', to.hot);
    this._cur.pos = to.pos.slice();
    this._cur.alp = to.alp.slice();
    this._cur.packed = to;
    this.morphT = 0;
    this._manual = 0;
    this._anim = null;
  }

  /** Scrub the morph by hand (slider). Value 0..1. */
  setMorphManual(v) {
    this._manual = clamp01(v);
    this.morphT = this._manual;
    this._anim = null;
  }

  /** Animate the morph value to a target (toggle button / `m` key). */
  animateMorphTo(v, durationMs = 1500) {
    this._manual = null;
    this._anim = {
      from: this.morphT,
      to: clamp01(v),
      start: performance.now(),
      dur: Math.max(durationMs, 1),
    };
  }

  /** Legacy: snap-animate to a whole new layout list. */
  morphTo(list, durationMs = 1500) {
    if (!this.ok || !this._cur) { this.setPoints(list); return; }
    const packed = this._pack(list);
    if (packed.n !== this.count) { this.setPoints(list); return; }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.aPos);
    gl.bufferData(gl.ARRAY_BUFFER, this._cur.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.aPosTo);
    gl.bufferData(gl.ARRAY_BUFFER, packed.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.aAlpha);
    gl.bufferData(gl.ARRAY_BUFFER, this._cur.alp, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs.aAlphaTo);
    gl.bufferData(gl.ARRAY_BUFFER, packed.alp, gl.STATIC_DRAW);
    const up = (name, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    };
    up('aColor', packed.col);
    up('aSize', packed.size);
    up('aBirth', packed.birth);
    up('aDelay', packed.delay);
    up('aGroup', packed.grp);
    up('aTime', packed.tim);
    up('aHot', packed.hot);
    this._cur.pos = packed.pos.slice();
    this._cur.alp = packed.alp.slice();
    this._cur.packed = packed;
    this._manual = null;
    this._anim = { from: 0, to: 1, start: performance.now(), dur: Math.max(durationMs, 1) };
    this.morphT = 0;
  }

  get morphing() { return this._anim != null; }
  get midMorph() { return this.morphT > 0.02 && this.morphT < 0.98; }

  /** Line buffers: two sets (ambient links, memory links). Positions = world px pairs. */
  setLines(which, coords, color, alpha) {
    if (!this.ok) return;
    const gl = this.gl;
    const key = which === 'mem' ? 'memBuf' : 'ambBuf';
    if (!this[key]) this[key] = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this[key]);
    gl.bufferData(gl.ARRAY_BUFFER, coords, gl.DYNAMIC_DRAW);
    this[key + 'Count'] = coords.length / 2;
    this[key + 'Color'] = color;
    this[key + 'Alpha'] = alpha;
  }

  render(now) {
    if (!this.ok) return;
    const gl = this.gl;
    const { w, h, dpr, view } = this;

    if (this._manual != null) {
      this.morphT = this._manual;
    } else if (this._anim) {
      const a = this._anim;
      const t = clamp01((now - a.start) / a.dur);
      const e = 1 - Math.pow(1 - t, 3);
      this.morphT = a.from + (a.to - a.from) * e;
      if (t >= 1) { this.morphT = a.to; this._anim = null; }
    }

    gl.viewport(0, 0, Math.round(w * dpr), Math.round(h * dpr));
    gl.clearColor(this.clearR, this.clearG, this.clearB, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // lines first (under points)
    gl.useProgram(this.lineProg);
    gl.uniform2f(this.lu.uCanvas, w, h);
    gl.uniform3f(this.lu.uCam, view.x, view.y, view.s);
    const drawLines = (bufKey, alphaMul) => {
      const count = this[bufKey + 'Count'] || 0;
      if (!count) return;
      const c = this[bufKey + 'Color'] || [1, 1, 1];
      gl.uniform4f(this.lu.uColor, c[0], c[1], c[2], this[bufKey + 'Alpha'] * alphaMul);
      gl.bindBuffer(gl.ARRAY_BUFFER, this[bufKey]);
      gl.enableVertexAttribArray(this.lineLoc);
      gl.vertexAttribPointer(this.lineLoc, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, count);
      gl.disableVertexAttribArray(this.lineLoc);
    };
    drawLines('ambBuf', this.midMorph ? 0.25 : this.lineAlpha);
    drawLines('memBuf', this.memLineAlpha);

    // points
    gl.useProgram(this.prog);
    gl.uniform2f(this.u.uCanvas, w, h);
    gl.uniform3f(this.u.uCam, view.x, view.y, view.s);
    gl.uniform1f(this.u.uMorph, this.morphT);
    gl.uniform1f(this.u.uReveal, this.reveal);
    gl.uniform1f(this.u.uHighlight, this.highlight);
    gl.uniform1f(this.u.uDimAlpha, this.dimAlpha);
    gl.uniform1f(this.u.uWinMin, this.winMin);
    gl.uniform1f(this.u.uWinMax, this.winMax);
    gl.uniform1f(this.u.uHotDim, this.hotDim);
    gl.uniform1f(this.u.uPointScale, dpr * view.s);
    // uTime wrapped to [0,100): keeps mediump sin() precise forever and
    // (with harmonic frequencies in the shader) loops seamlessly
    gl.uniform1f(this.u.uTime, (now * 0.001) % 100);
    gl.uniform1f(this.u.uTwinkle, this.twinkle);
    gl.uniform1f(this.u.uDrift, this.drift);
    gl.uniform2f(this.u.uMouse, this.mouseX, this.mouseY);
    gl.uniform1f(this.u.uMouseR, this.mouseR);

    const bind = (name, itemSize) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]);
      gl.enableVertexAttribArray(this.loc[name]);
      gl.vertexAttribPointer(this.loc[name], itemSize, gl.FLOAT, false, 0, 0);
    };
    bind('aPos', 2); bind('aPosTo', 2); bind('aColor', 3); bind('aSize', 1);
    bind('aAlpha', 1); bind('aAlphaTo', 1); bind('aBirth', 1); bind('aDelay', 1); bind('aGroup', 1); bind('aTime', 1); bind('aHot', 1);

    gl.drawArrays(gl.POINTS, 0, this.count);

    for (const name of Object.keys(this.bufs)) gl.disableVertexAttribArray(this.loc[name]);
  }
}

function clamp01(v) { return Math.min(1, Math.max(0, v)); }

export { hslToRgb };
