/* ==========================================================================
   config.js — every tunable parameter for the brain point-cloud.
   ========================================================================== */

export const CONFIG = {
  /* point counts (desktop / small screens) */
  pointsDesktop: 20000,
  pointsMobile: 9000,

  /* growth: points appear outward from the spine point, then hold still */
  growthDurationMs: 2600,

  /* silhouette: union of rotated ellipses in canvas-normalised coords.
     Tune cx/cy/rx/ry/rot to reshape the brain. */
  ellipses: [
    { cx: 0.585, cy: 0.535, rx: 0.44, ry: 0.465, rot: -0.30 },
    { cx: 0.65, cy: 0.84, rx: 0.30, ry: 0.26, rot: -0.18 },
  ],

  /* growth origin ("spine"): normalised, just below the canvas */
  spine: { x: 0.50, y: 1.06 },

  /* density: acceptance probability falls off toward the rim */
  rimFalloff: 0.62,

  /* point size in CSS px (squares, like the reference) */
  sizeMin: 1.5,
  sizeMax: 3.1,

  /* colour: hue stops by polar angle (deg, y-up) around the cloud centre.
     Measured from the reference: red top → yellow/green right →
     cyan/blue/purple bottom → pink left. */
  hueStops: [
    [0, 105], [30, 50], [90, 12], [145, 352], [180, 343],
    [215, 285], [270, 224], [320, 178], [360, 105],
  ],
  hueJitter: 48,        // ±deg per point
  outlierChance: 0.14,  // points given a fully random hue
  saturation: [72, 100],
  lightness: [50, 70],

  /* faint neighbour links — sparse and barely visible, as in the reference */
  linkDistance: 16,     // css px
  linkChance: 0.07,
  linkAlpha: 0.055,

  /* hero centre used for the hue field */
  hueCenter: { x: 0.59, y: 0.50 },
};

/** Pick point counts / motion preference for this device. */
export function detectProfile() {
  const small =
    matchMedia('(max-width: 720px)').matches ||
    matchMedia('(pointer: coarse)').matches;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const q = new URLSearchParams(location.search).get('quality');
  return {
    points: q === 'low' || small ? CONFIG.pointsMobile : CONFIG.pointsDesktop,
    reducedMotion,
    instant: reducedMotion || q === 'instant',
  };
}
