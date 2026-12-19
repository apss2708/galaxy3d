/* ==========================================================================
   starfield.js — ambient background stars with per-star twinkle.
   ========================================================================== */

import * as THREE from 'three';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uScale;

  attribute float aRand;
  attribute vec3  aColor;

  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = -mv.z;
    gl_Position = projectionMatrix * mv;

    gl_PointSize = (0.6 + aRand * 0.9) * uScale * 0.0045 / max(dist, 0.001) * 140.0;

    // asynchronous twinkle: each star breathes on its own phase
    float tw = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * uSpeed * (0.5 + aRand * 2.0) + aRand * 40.0));
    vAlpha = tw;
    vColor = aColor;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3  vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float core = pow(smoothstep(0.5, 0.0, d), 1.6);
    gl_FragColor = vec4(vColor, core * vAlpha);
  }
`;

export function createStarfield(cfg, quality) {
  const count = Math.round(cfg.count * quality.starScale);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const rands = new Float32Array(count);

  const white = new THREE.Color('#ffffff');
  const blue = new THREE.Color('#9db8ff');
  const warm = new THREE.Color('#ffe0c0');
  const mixed = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;

    // uniform shell around the scene
    const r = cfg.minRadius + Math.random() * (cfg.maxRadius - cfg.minRadius);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);

    positions[i3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i3 + 2] = r * Math.cos(phi);

    const pick = Math.random();
    mixed.copy(pick < 0.75 ? white : pick < 0.92 ? blue : warm);
    mixed.offsetHSL(0, 0, (Math.random() - 0.5) * 0.25);
    colors[i3 + 0] = mixed.r;
    colors[i3 + 1] = mixed.g;
    colors[i3 + 2] = mixed.b;

    rands[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aRand', new THREE.BufferAttribute(rands, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: cfg.twinkleSpeed },
      uScale: { value: 600 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'starfield';
  points.frustumCulled = false;

  points.updateScale = (height) => {
    material.uniforms.uScale.value = height * 0.5;
  };
  points.tick = (t) => {
    material.uniforms.uTime.value = t;
  };

  return points;
}
