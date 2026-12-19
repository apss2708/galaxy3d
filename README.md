# 🌌 Nebula Atlas — Interactive 3D Galaxy

A WebGL galaxy explorer: a high-density spiral rendered with custom shaders,
twinkling starfields, a domain-warped nebula backdrop, bloom glow, and
glassmorphic floating HUD — zero build step, zero runtime dependencies.

![screenshot](docs/screenshot.png)

## ✨ Features

- **Custom-shader spiral galaxy** — 70k GPU particles with *differential
  rotation* (inner stars orbit faster), per-star twinkle, warm-core → violet-rim
  colour ramp, and depth-based opacity fading.
- **Nebula backdrop** — inverted sphere shaded with domain-warped 5-octave fbm
  noise (slow drift, dithered to prevent banding).
- **Twinkling starfield** — 4.2k ambient stars, each breathing on its own phase.
- **Interactive nodes** — raycast hover highlight + floating label, click for a
  glassmorphic info card, "Fly closer" eased camera transition.
- **Smooth camera** — OrbitControls with inertia/damping, drag cancels in-flight
  transitions so it always feels responsive.
- **Bloom** — UnrealBloom post-processing for real glow (auto-disabled on weak
  devices after an FPS watchdog trips).
- **Responsive & adaptive** — mobile particle counts, capped pixel ratio,
  `?quality=high|low` override, clean resize, touch-friendly hit targets.

## 🚀 Setup

No build, no npm. Any static server works:

```bash
cd galaxy3d
python3 -m http.server 8080
# open http://localhost:8080
```

Or just open `index.html` directly — everything (Three.js included) is vendored
locally in `vendor/`, so it works fully offline.

> Three.js **r161** is vendored under `vendor/three/`. To upgrade: replace the
> files in `build/` and `examples/jsm/` from the [three.js release](https://github.com/mrdoob/three.js/releases)
> keeping the same folder structure.

## 🗂 Project structure

```
galaxy3d/
├── index.html            # shell + HUD markup + import map
├── css/style.css         # glassmorphic HUD styling
├── js/
│   ├── config.js         # ⭐ ALL tunable parameters (start here)
│   ├── main.js           # scene assembly, loop, raycasting, HUD wiring
│   ├── galaxy.js         # spiral particle shader
│   ├── starfield.js      # twinkling background stars
│   ├── nebula.js         # fbm nebula backdrop
│   ├── nodes.js          # interactive nodes (hover / click / glow)
│   └── cameraRig.js      # eased fly-to transitions
└── vendor/three/         # local Three.js r161 (no CDN)
```

## 🎛 Customizing

Everything lives in **`js/config.js`**:

| What you want to change | Where |
|---|---|
| Particle counts | `galaxy.count`, `starfield.count` (auto-scaled ×0.32 on mobile) |
| Galaxy shape | `galaxy.radius`, `branches`, `spin`, `randomness`, `thickness` |
| Colours | `galaxy.coreColor / midColor / rimColor`, `nebula.*` |
| Rotation speed | `galaxy.speed` (or the **Spin** HUD button at runtime) |
| Star sizes | `galaxy.coreSize`, `rimSize` |
| Bloom glow | `bloom.strength / radius / threshold` |
| Nebula look | `nebula.scale` (larger = smaller clouds), `nebula.speed` |
| Camera feel | `camera.fov`, `damping`, `flyDuration`, `startPos` |
| **Node data** | `nodes[]` — name, type, color, `orbit {radius, angle, y}` or explicit `position:[x,y,z]`, `desc`, `stats` |
| Quality tiers | `detectQuality()` — mobile scale factors, pixel-ratio caps |

### Adding a node

```js
{
  id: 'my-node',
  name: 'My Node',
  type: 'Whatever cluster',
  color: '#5fe3c0',
  orbit: { radius: 8, angle: 1.2, y: 0.4 },   // place on the disc
  desc: 'Shown in the info card on click.',
  stats: { Entries: '42', Links: '9' },
}
```

## ⌨️ Interactions

| Input | Action |
|---|---|
| Drag | Orbit (with inertia) |
| Scroll / pinch | Zoom |
| Right-drag / two-finger drag | Pan |
| Hover node | Highlight + floating label |
| Click node | Glass info card |
| Click empty space | Dismiss card |
| **Reset** | Return to the opening shot |
| **Spin** | Pause/resume galaxy rotation |
| **Cycle** | Cycle focus through all nodes |
| **Hide** | Collapse the HUD |

## 📱 Performance notes

- Low tier (mobile / ≤4 cores / ≤4 GB RAM): 32% particles, 45% stars, pixel
  ratio ≤ 1.5, bloom off.
- An FPS watchdog samples the first 3 seconds; below 26 fps it drops render
  resolution and disables bloom before touching particle counts.
- Force a tier: `?quality=high` or `?quality=low` in the URL.

## 📄 License

MIT — placeholder node labels/data are yours to replace.
