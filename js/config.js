/* ==========================================================================
   config.js — every tunable parameter lives here.
   Tweak particle counts, colours, speeds and node data in one place.
   ========================================================================== */

export const CONFIG = {
  /* ── Spiral galaxy ─────────────────────────────────────── */
  galaxy: {
    count: 70000,          // total galaxy particles (auto-scaled down on mobile)
    radius: 15,            // world units, core → rim
    branches: 4,           // number of spiral arms
    spin: 0.9,             // how tightly arms wrap
    randomness: 0.42,      // scatter of stars off the arm centreline (0–1)
    randomnessPower: 3.4,  // higher = stars hug the arm tighter
    coreColor: '#ffe3b0',  // warm nucleus
    midColor: '#8fb4ff',   // inner arms
    rimColor: '#6f5bff',   // outer arms / violet rim
    coreSize: 0.15,        // star diameter (world units) at the centre
    rimSize: 0.05,         // star diameter at the rim
    speed: 0.055,          // differential rotation speed (rad/s-ish)
    thickness: 0.55,       // vertical spread of the disc
  },

  /* ── Background starfield (twinkling) ──────────────────── */
  starfield: {
    count: 4200,           // ambient background stars (auto-scaled on mobile)
    minRadius: 55,
    maxRadius: 110,
    twinkleSpeed: 1.4,
    size: 0.11,
  },

  /* ── Nebula backdrop ───────────────────────────────────── */
  nebula: {
    scale: 1.6,            // fbm noise scale — larger = smaller clouds
    speed: 0.008,          // slow drift
    deep: '#04050f',       // darkest sky
    blue: '#12225e',       // cool cloud
    violet: '#3a1d63',     // warm cloud
    glow: '#5b7cff',       // faint rim light
    glowStrength: 0.5,
  },

  /* ── Post-processing (bloom) ───────────────────────────── */
  bloom: {
    strength: 0.62,
    radius: 0.65,
    threshold: 0.12,
  },

  /* ── Camera / controls ─────────────────────────────────── */
  camera: {
    fov: 55,
    startPos: [0, 13, 28],
    startTarget: [0, 0, 0],
    minDistance: 1.6,
    maxDistance: 70,
    damping: 0.055,        // orbit inertia
    flyDuration: 1500,     // ms for focus transitions
  },

  /* ── Interactive nodes (placeholder data — replace freely) ─ */
  /* position is derived from orbit: radius + angle on the disc,
     or give explicit [x,y,z] to place it anywhere. */
  nodes: [
    {
      id: 'core',
      name: 'Origin',
      type: 'Central node',
      color: '#ffd9a0',
      orbit: { radius: 0.9, angle: 0, y: 0.3 },
      desc: 'The nucleus of the map. Every path in the galaxy was seeded from this single point of intent.',
      stats: { Links: '128', Density: '98%', Age: '2y' },
    },
    {
      id: 'atlas',
      name: 'Atlas',
      type: 'Knowledge cluster',
      color: '#7aa2ff',
      orbit: { radius: 5.2, angle: 0.6, y: 0.5 },
      desc: 'Reference material and long-lived facts, filed automatically and cross-linked as new entries arrive.',
      stats: { Entries: '1,204', Links: '3,411', Fresh: '2h' },
    },
    {
      id: 'forge',
      name: 'Forge',
      type: 'Project cluster',
      color: '#b78bff',
      orbit: { radius: 7.4, angle: 2.3, y: -0.4 },
      desc: 'Work in progress. Experiments, prototypes and half-finished ideas that still emit light.',
      stats: { Active: '17', Shipped: '42', Mood: 'hot' },
    },
    {
      id: 'drift',
      name: 'Drift',
      type: 'Journal cluster',
      color: '#5fe3c0',
      orbit: { radius: 9.6, angle: 3.9, y: 0.7 },
      desc: 'Unfiled thoughts in motion — captured raw, left unedited, waiting for the right orbit to catch them.',
      stats: { Loose: '63', Sealed: '100%', Span: '90d' },
    },
    {
      id: 'echo',
      name: 'Echo',
      type: 'Conversation archive',
      color: '#ff8fb1',
      orbit: { radius: 11.8, angle: 5.2, y: -0.6 },
      desc: 'Imported conversations from other minds. Quoted, dated and fingerprinted so nothing drifts out of frame.',
      stats: { Chats: '312', Msgs: '18k', Sources: '3' },
    },
    {
      id: 'ember',
      name: 'Ember',
      type: 'Interest cluster',
      color: '#ffb454',
      orbit: { radius: 13.2, angle: 1.6, y: 0.25 },
      desc: 'Slow-burning interests that flare up occasionally. Low traffic, high heat.',
      stats: { Sparks: '9', Peaks: '3', Trend: '↗' },
    },
  ],
};

/* ── Quality detection ───────────────────────────────────────
   Mobile / weak devices get fewer particles, capped pixel ratio
   and (optionally) no bloom. Override with ?quality=high|low.  */
export function detectQuality() {
  const q = new URLSearchParams(location.search).get('quality');
  const mobile =
    matchMedia('(max-width: 720px)').matches ||
    navigator.hardwareConcurrency <= 4 ||
    navigator.deviceMemory <= 4;

  const level = q === 'high' ? 'high' : q === 'low' ? 'low' : mobile ? 'low' : 'high';

  return {
    level,
    galaxyScale: level === 'low' ? 0.32 : 1,
    starScale: level === 'low' ? 0.45 : 1,
    pixelRatio: Math.min(devicePixelRatio || 1, level === 'low' ? 1.5 : 2),
    bloom: level !== 'low',
  };
}
