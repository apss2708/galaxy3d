/* ==========================================================================
   galaxy.js — high-density spiral galaxy as a custom-shader particle system.
   Rotation is differential (inner stars orbit faster) and computed in the
   vertex shader, so the CPU only touches the camera.
   ========================================================================== */

import * as THREE from 'three';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uScale;      // px-per-world-unit at 1u distance

  attribute float aScale;    // per-star size multiplier
  attribute float aRand;     // per-star random phase (twinkle)
  attribute vec3  aColor;

  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;

    // differential rotation: inner stars whip around faster
    float r = length(p.xz);
    float ang = uTime * uSpeed * (0.35 + 2.4 / (r + 1.4));
    float c = cos(ang), s = sin(ang);
    p.xz = mat2(c, -s, s, c) * p.xz;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;
    gl_Position = projectionMatrix * mv;

    // perspective size + gentle organic twinkle
    float tw = 0.85 + 0.3 * sin(uTime * 1.7 + aRand * 62.83);
    gl_PointSize = aScale * tw * uScale / max(dist, 0.001);

    // depth-based opacity: fade stars far from the camera …
    float far  = smoothstep(95.0, 30.0, dist);
    // … and stars the camera is about to fly through
    float near = smoothstep(0.25, 1.4, dist);
    vAlpha = far * near;

    vColor = aColor;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;

    // soft radial falloff with a hot centre → reads as a glowing star
    float core = smoothstep(0.5, 0.0, d);
    core = pow(core, 2.1);

    gl_FragColor = vec4(vColor, core * vAlpha);
  }
`;

export function createGalaxy(cfg, quality) {
  const count = Math.round(cfg.count * quality.galaxyScale);

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const rands = new Float32Array(count);

  const core = new THREE.Color(cfg.coreColor);
  const mid = new THREE.Color(cfg.midColor);
  const rim = new THREE.Color(cfg.rimColor);
  const mixed = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;

    // radius biased toward the rim, but with a dense nucleus
    const r = Math.pow(Math.random(), 0.62) * cfg.radius;
    const branch = ((i % cfg.branches) / cfg.branches) * Math.PI * 2;
    const spinAngle = r * cfg.spin;

    // scatter perpendicular to the arm, tighter near the core
    const scatter = () =>
      Math.pow(Math.random(), cfg.randomnessPower) * (Math.random() < 0.5 ? 1 : -1) *
      cfg.randomness * r;

    const sx = scatter();
    const sz = scatter();
    // disc thickness thins out toward the rim
    const sy = (Math.random() - 0.5) * cfg.thickness * (0.25 + (r / cfg.radius));

    const angle = branch + spinAngle;
    positions[i3 + 0] = Math.cos(angle) * r + sx;
    positions[i3 + 1] = sy;
    positions[i3 + 2] = Math.sin(angle) * r + sz;

    // colour: warm core → blue mid → violet rim, with per-star jitter
    const t = r / cfg.radius;
    if (t < 0.45) mixed.copy(core).lerp(mid, t / 0.45);
    else mixed.copy(mid).lerp(rim, (t - 0.45) / 0.55);
    mixed.offsetHSL((Math.random() - 0.5) * 0.03, 0, (Math.random() - 0.5) * 0.12);
    colors[i3 + 0] = mixed.r;
    colors[i3 + 1] = mixed.g;
    colors[i3 + 2] = mixed.b;

    // size: fat glowing stars near the core, dust at the rim.
    // aScale is a world-space diameter; the vertex shader turns it into pixels.
    scales[i] =
      (cfg.coreSize + (cfg.rimSize - cfg.coreSize) * t) *
      (0.55 + Math.random() * 0.95);
    rands[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geometry.setAttribute('aRand', new THREE.BufferAttribute(rands, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: cfg.speed },
      uScale: { value: 600 }, // updated on resize
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'galaxy';
  points.frustumCulled = false;

  /** px-per-world-unit factor for point sizing (call on resize). */
  points.updateScale = (height, fovDeg) => {
    material.uniforms.uScale.value =
      (height * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
  };

  points.tick = (t) => {
    material.uniforms.uTime.value = t;
  };

  return points;
}
