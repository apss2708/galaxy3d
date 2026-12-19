/* ==========================================================================
   main.js — scene assembly, render loop, interaction & HUD wiring.
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CONFIG, detectQuality } from './config.js';
import { createGalaxy } from './galaxy.js';
import { createStarfield } from './starfield.js';
import { createNebula } from './nebula.js';
import { createNodes } from './nodes.js';
import { CameraRig } from './cameraRig.js';

/* ── Renderer ─────────────────────────────────────────────── */
const canvas = document.getElementById('scene');
const quality = detectQuality();

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: quality.level === 'high',
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(quality.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

/* ── Scene & camera ───────────────────────────────────────── */
const scene = new THREE.Scene();
scene.background = new THREE.Color('#05060f');

const camera = new THREE.PerspectiveCamera(
  CONFIG.camera.fov,
  innerWidth / innerHeight,
  0.1,
  400
);
camera.position.set(...CONFIG.camera.startPos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = CONFIG.camera.damping;
controls.minDistance = CONFIG.camera.minDistance;
controls.maxDistance = CONFIG.camera.maxDistance;
controls.target.set(...CONFIG.camera.startTarget);
controls.panSpeed = 0.6;

const rig = new CameraRig(camera, controls);

/* ── World ────────────────────────────────────────────────── */
const nebula = createNebula(CONFIG.nebula);
const galaxy = createGalaxy(CONFIG.galaxy, quality);
const starfield = createStarfield(CONFIG.starfield, quality);
const { group: nodeGroup, pickTargets, items: nodeItems } = createNodes(CONFIG);
scene.add(nebula, galaxy, starfield, nodeGroup);

/* ── Post-processing: bloom for the glow ──────────────────── */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

let bloomPass = null;
if (quality.bloom) {
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(innerWidth, innerHeight),
    CONFIG.bloom.strength,
    CONFIG.bloom.radius,
    CONFIG.bloom.threshold
  );
  composer.addPass(bloomPass);
}
composer.addPass(new OutputPass());

/* ── Resize ───────────────────────────────────────────────── */
function resize() {
  const w = innerWidth;
  const h = innerHeight;

  // portrait viewports get a wider FOV so the whole disc stays in frame
  camera.fov = w / h < 0.75 ? 72 : CONFIG.camera.fov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();

  renderer.setSize(w, h);
  composer.setSize(w, h);

  const pxHeight = h * quality.pixelRatio;
  galaxy.updateScale(pxHeight, camera.fov);
  starfield.updateScale(pxHeight);
}
addEventListener('resize', resize);
resize();

/* ── Raycasting: hover + click ────────────────────────────── */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(-2, -2);
let hovered = null;
let selected = null;

const label = document.getElementById('node-label');
const card = document.getElementById('node-card');
const cardDot = document.getElementById('card-dot');
const cardType = document.getElementById('card-type');
const cardTitle = document.getElementById('card-title');
const cardDesc = document.getElementById('card-desc');
const cardStats = document.getElementById('card-stats');

function setHover(item) {
  if (hovered === item) return;
  if (hovered) hovered.hover = 0;
  hovered = item;
  if (hovered) {
    hovered.hover = 1;
    label.textContent = hovered.data.name;
    label.hidden = false;
    canvas.style.cursor = 'pointer';
  } else {
    label.hidden = true;
    canvas.style.cursor = '';
  }
}

function openCard(item) {
  selected = item;
  const d = item.data;
  cardDot.style.background = d.color;
  cardDot.style.color = d.color;
  cardType.textContent = d.type;
  cardTitle.textContent = d.name;
  cardDesc.textContent = d.desc;
  cardStats.innerHTML = Object.entries(d.stats)
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('');
  card.hidden = false;
}

function closeCard() {
  card.hidden = true;
  selected = null;
}

function pick(clientX, clientY) {
  pointer.x = (clientX / innerWidth) * 2 - 1;
  pointer.y = -(clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(pickTargets, false);
  return hits.length ? hits[0].object : null;
}

let downAt = null;
addEventListener('pointermove', (e) => {
  if (e.target !== canvas) return;
  const hit = pick(e.clientX, e.clientY);
  setHover(hit ? nodeItems.find((i) => i.hit === hit) : null);
});
canvas.addEventListener('pointerdown', (e) => {
  downAt = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  if (!downAt) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  if (moved > 6) return; // it was a drag, not a click

  const hit = pick(e.clientX, e.clientY);
  if (hit) {
    const item = nodeItems.find((i) => i.hit === hit);
    if (item) openCard(item);
  } else {
    closeCard();
  }
});

/* ── HUD wiring ───────────────────────────────────────────── */
const hud = document.getElementById('hud');
const hint = document.getElementById('hint');
const btnReset = document.getElementById('btn-reset');
const btnSpin = document.getElementById('btn-spin');
const btnFocus = document.getElementById('btn-focus');
const btnHud = document.getElementById('btn-hud');
const btnShow = document.getElementById('btn-show');

let spinOn = true;

btnReset.addEventListener('click', () => {
  closeCard();
  rig.reset(CONFIG.camera.startPos, CONFIG.camera.startTarget);
});

btnSpin.addEventListener('click', () => {
  spinOn = !spinOn;
  btnSpin.classList.toggle('off', !spinOn);
});

let cycleIndex = 0;
btnFocus.addEventListener('click', () => {
  const item = nodeItems[cycleIndex++ % nodeItems.length];
  focusNode(item);
});

function focusNode(item) {
  const pos = item.core.position;
  // approach from the current camera direction, slightly above the disc
  const approach = camera.position.clone().sub(controls.target).setY(0.45);
  rig.flyTo(pos, approach, 3.2, CONFIG.camera.flyDuration);
  openCard(item);
}

document.getElementById('card-fly').addEventListener('click', () => {
  if (selected) focusNode(selected);
});
document.getElementById('card-close').addEventListener('click', closeCard);

btnHud.addEventListener('click', () => {
  hud.classList.add('hidden');
  btnShow.hidden = false;
});
btnShow.addEventListener('click', () => {
  hud.classList.remove('hidden');
  btnShow.hidden = true;
});

// fade the hint after first interaction
let hintFaded = false;
function fadeHint() {
  if (hintFaded) return;
  hintFaded = true;
  hint.classList.add('faded');
  setTimeout(() => hint.remove(), 800);
}
canvas.addEventListener('pointerdown', fadeHint, { once: true });
setTimeout(fadeHint, 9000);

/* ── Dynamic quality: degrade gracefully on weak GPUs ─────── */
let frames = 0;
let fpsWindowStart = performance.now();
let degraded = false;

function watchFps(now) {
  frames++;
  const elapsed = now - fpsWindowStart;
  if (elapsed < 3000) return;
  const fps = (frames * 1000) / elapsed;
  frames = 0;
  fpsWindowStart = now;

  if (!degraded && fps < 26 && quality.level !== 'low') {
    degraded = true;
    // halve resolution first — cheapest win
    renderer.setPixelRatio(Math.min(quality.pixelRatio, 1) * 0.85);
    resize();
    if (bloomPass) bloomPass.enabled = false;
  }
}

/* ── Render loop ──────────────────────────────────────────── */
const clock = new THREE.Clock();
let elapsed = 0;
let firstFrame = true;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (spinOn) elapsed += dt;

  rig.update();
  nebula.tick(elapsed);
  galaxy.tick(elapsed);
  starfield.tick(elapsed);
  nodeGroup.tick(elapsed);

  // follow the hovered node with its label
  if (hovered) {
    const v = hovered.core.position.clone().project(camera);
    label.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    label.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    label.style.display = v.z < 1 ? '' : 'none';
  }

  controls.update();
  composer.render();

  if (firstFrame) {
    firstFrame = false;
    requestAnimationFrame(() => document.getElementById('loader').classList.add('done'));
  }
  watchFps(performance.now());
});

/* ── Console easter egg for tinkerers ─────────────────────── */
window.galaxy = {
  CONFIG,
  scene,
  camera,
  renderer,
  quality,
  /** Debug helper: which node (if any) sits under a screen point? */
  pickAt(x, y) {
    const hit = pick(x, y);
    return hit ? hit.userData.node.id : null;
  },
};
console.info(
  `%c NEBULA ATLAS %c tweak galaxy params in js/config.js `,
  'background:#7aa2ff;color:#05060f;padding:3px 8px;border-radius:4px 0 0 4px;font-weight:700',
  'background:#12173a;color:#9aa3c7;padding:3px 8px;border-radius:0 4px 4px 0'
);
