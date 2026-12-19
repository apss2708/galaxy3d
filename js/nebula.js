/* ==========================================================================
   nebula.js — seamless deep-space backdrop: an inverted sphere shaded with
   domain-warped fbm noise (cool blues + violet clouds, slow drift).
   ========================================================================== */

import * as THREE from 'three';

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uGlowStrength;
  uniform vec3  uDeep;
  uniform vec3  uBlue;
  uniform vec3  uViolet;
  uniform vec3  uGlow;

  varying vec3 vDir;

  // ── value noise + fbm ──────────────────────────────────
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0, a = 0.55;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.02 + 11.5;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vDir);
    float t = uTime * 0.008 * uScale;

    // domain warp: clouds that look curved and volumetric
    vec3 q = dir * 3.0 * uScale;
    vec3 warp = vec3(
      fbm(q + vec3(0.0, t, 0.0)),
      fbm(q + vec3(5.2, 1.3 - t, 1.8)),
      fbm(q + vec3(1.7, 9.2, t * 0.5))
    );
    float clouds = fbm(q + warp * 1.7 + vec3(0.0, t * 0.6, 0.0));
    clouds = smoothstep(0.32, 0.95, clouds);

    // base sky → blue clouds → violet pockets
    vec3 col = uDeep;
    col = mix(col, uBlue, clouds * 0.75);
    col = mix(col, uViolet, smoothstep(0.55, 1.0, clouds) * 0.7);

    // faint rim glow near the horizon band of the sky sphere
    float band = pow(1.0 - abs(dir.y), 3.0);
    col += uGlow * band * uGlowStrength * 0.22;

    // subtle large-scale vignette so the centre stays darkest
    col *= 0.85 + 0.15 * smoothstep(-0.6, 0.8, dir.y);

    // dithering to kill gradient banding on 8-bit displays
    col += (hash(dir * 999.0 + uTime) - 0.5) * 0.012;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createNebula(cfg) {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: cfg.scale },
      uGlowStrength: { value: cfg.glowStrength },
      uDeep: { value: new THREE.Color(cfg.deep) },
      uBlue: { value: new THREE.Color(cfg.blue) },
      uViolet: { value: new THREE.Color(cfg.violet) },
      uGlow: { value: new THREE.Color(cfg.glow) },
    },
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(140, 48, 32), material);
  mesh.name = 'nebula';
  mesh.frustumCulled = false;
  mesh.tick = (t) => {
    material.uniforms.uTime.value = t;
  };
  return mesh;
}
