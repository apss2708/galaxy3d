/* ==========================================================================
   config.js — every tunable parameter for the brain cloud + camera.
   ========================================================================== */

export const CONFIG = {
  /* ambient filler specks (the silhouette body) */
  ambientDesktop: 45000,
  ambientMobile: 9000,

  /* cloud grows outward from the spine, then holds still */
  growthDurationMs: 2600,
  playDurationMs: 6000,        // full-record growth replay length

  /* GPU layout morph (anatomy <-> clusters) */
  morphDurationMs: 1500,
  dimAlpha: 0.10,          // non-highlighted groups when a folder is isolated
  twinkle: 0.35,           // star shimmer: each point pulses on its own beat
  drift: 2.6,              // world-px wander of every star (0 = still)
  mouseGlowR: 150,         // world-px radius of the cursor light
  clusterRing: { cx: 0.585, cy: 0.50, radius: 0.27 },
  clusterBallSpread: 0.045,
  ambientClusterPull: 0.55,

  /* silhouette: union of rotated ellipses in canvas-normalised coords */
  ellipses: [
    { cx: 0.585, cy: 0.535, rx: 0.44, ry: 0.465, rot: -0.30 },
    { cx: 0.65, cy: 0.84, rx: 0.30, ry: 0.26, rot: -0.18 },
  ],
  spine: { x: 0.50, y: 1.06 },

  /* ── Spine figure (mindsight anatomy), in figure units where
     u = normalized-x * 1.6 (reference aspect), v = normalized-y ── */
  figure: {
    brainC: [0.936, 0.185],      // brain mass centre (u,v)
    brainR: [0.175, 0.145],      // brain ellipse radii
    cord: [                     // Catmull-Rom control points (u,v)
      [0.936, 0.24], [0.925, 0.42], [0.94, 0.60], [0.985, 0.78], [1.05, 0.97],
    ],
    branchOrigins: 11,           // cord t positions per side
    poolSize: 24000,             // skeleton sample pool for placement
    weights: { brain: 0.38, cord: 0.22, branch: 0.40 }, // of figure share
    haloFraction: 0.10,          // ambient share kept as silhouette halo
  },
  figureCenterNorm: { x: 0.585, y: 0.42 }, // for hue field + label directions

  rimFalloff: 0.62,
  hueCenter: { x: 0.59, y: 0.50 },

  /* ambient speck colours: hue by polar angle + jitter (measured field) */
  hueStops: [
    [0, 105], [30, 50], [90, 12], [145, 352], [180, 343],
    [215, 285], [270, 224], [320, 178], [360, 105],
  ],
  hueJitter: 48,
  outlierChance: 0.14,
  ambientSat: [65, 100],
  ambientLig: [45, 66],
  ambientAlpha: [0.30, 0.85],

  /* ambient point size in CSS px (rendered as round stars) */
  sizeMin: 1.4,
  sizeMax: 2.9,

  /* faint ambient neighbour links */
  linkDistance: 16,
  linkChance: 0.012,
  linkMaxSegments: 24000,
  linkAlpha: 0.055,

  /* memory points (the actual entries — larger, topic-coloured) */
  memorySize: 6.5,          // css px square
  memoryCoreSize: 2.6,      // white centre dot
  memorySat: 88,
  memoryLig: 64,
  /* topic hue palette, assigned in order */
  topicHues: [348, 18, 48, 95, 150, 190, 222, 262, 305, 125, 205, 325],
  /* spread of a topic's memories around its cluster centre (normalised) */
  clusterSpread: 0.085,

  /* camera */
  scaleMin: 0.65,
  scaleMax: 3.4,
  damping: 0.14,
};

/** Pick counts / motion preference / api base for this device. */
export function detectProfile() {
  const small =
    matchMedia('(max-width: 720px)').matches ||
    matchMedia('(pointer: coarse)').matches;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const q = new URLSearchParams(location.search).get('quality');
  const api =
    localStorage.getItem('sb_api') ||
    document.querySelector('meta[name="api-base"]')?.content ||
    (location.protocol === 'file:' || location.port === '8123' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'
      ? 'http://127.0.0.1:8000'
      : '');
  return {
    ambient: q === 'low' || small ? CONFIG.ambientMobile : CONFIG.ambientDesktop,
    reducedMotion,
    instant: reducedMotion || q === 'instant',
    api: api.replace(/\/$/, ''),
  };
}
