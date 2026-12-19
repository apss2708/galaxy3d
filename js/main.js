/* ==========================================================================
   main.js — boot the brain cloud, handle resize, expose a debug handle.
   ========================================================================== */

import { CONFIG, detectProfile } from './config.js';
import { BrainCloud } from './brain.js';

const canvas = document.getElementById('brain');
const profile = detectProfile();

const cloud = new BrainCloud(canvas);
cloud.pointCount = profile.points;

let resizeTimer = null;
function fit() {
  cloud.resize(profile.instant);
}

function onResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => cloud.resize(true), 180);
}

fit();
addEventListener('resize', onResize);

// fonts/layout settled → one crisp final pass if growth was skipped
if (profile.instant) {
  requestAnimationFrame(() => cloud.render(1));
}

/* ── Debug handle (console tinkering) ─────────────────────── */
window.brainCloud = { CONFIG, cloud, profile };
console.info(
  '%c NEBULA ATLAS %c tune the cloud in js/config.js ',
  'background:#fff;color:#000;padding:3px 8px;border-radius:4px 0 0 4px;font-weight:700',
  'background:#1a1a1a;color:#ccc;padding:3px 8px;border-radius:0 4px 4px 0'
);
