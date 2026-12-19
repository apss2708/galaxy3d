# 🌌 Nebula Atlas — a mindcorpus-style brain poster

A pure-black editorial page whose hero is a living point cloud: ~20,000 tiny
square specks distributed through a brain silhouette, coloured by region
(red → orange → yellow → green → cyan → blue → purple → pink), growing
outward from a single spine point on load, then holding perfectly still.
No nebula, no glass, no chrome — just black, white grotesque type, hairline
rules, and the cloud.

![screenshot](docs/screenshot.png)

## ✨ What it replicates

Measured directly from the reference site at `1440×900` (pixel analysis, not
eyeballed):

- `background: #000`, white ink, grotesque type (Inter stands in for their
  custom face), tight letter-spacing, huge stacked headline bottom-left
  overlapping the canvas
- Top nav: bold+regular lowercase logo, text links, outlined **Join**
  button, white search chip, white phase chip
- Canvas is `pointer-events: none` — a poster, not a widget; the page
  scrolls past a statement, three numbered columns, a six-item feature
  grid, questions, and a closing line with one rainbow-gradient word
- Points: sharp ~2px squares, saturated hues with per-point jitter and
  outliers, denser core / sparser rim, extremely faint neighbour links
- Motion: the cloud **grows outward from the spine over ~2.6s, then stops**
  (reference frames are pixel-identical 20s apart)

> Copy and labels are original placeholders in the same layout rhythm —
> same structure, palette and motion, none of their brand text or assets.

## 🚀 Setup

Zero build, zero dependencies (not even Three.js anymore — one
`<canvas>` 2D system). Any static server works:

```bash
cd galaxy3d
python3 -m http.server 8123
# open http://127.0.0.1:8123
```

Works offline except the Google Fonts stylesheet (falls back to Helvetica
fine).

## 🗂 Project structure

```
galaxy3d/
├── index.html          # nav, hero + headline, statement/steps/features/Q&A/closing
├── css/style.css       # black editorial system: type scale, hairlines, chips
├── js/
│   ├── config.js       # ⭐ all cloud parameters (points, silhouette, hues, growth)
│   ├── brain.js        # silhouette sampling, hue field, growth animation, links
│   └── main.js         # boot + resize handling
└── docs/screenshot.png
```

## 🎛 Customizing (`js/config.js`)

| What | Where |
|---|---|
| Point counts | `pointsDesktop` / `pointsMobile` (auto by viewport/pointer) |
| Brain shape | `ellipses[]` — union of rotated ellipses (`cx, cy, rx, ry, rot`, canvas-normalised) |
| Growth origin/speed | `spine` (normalised point below canvas), `growthDurationMs` |
| Colour field | `hueStops` (polar-angle → hue, measured from reference), `hueJitter`, `outlierChance`, `saturation`, `lightness` |
| Density falloff | `rimFalloff` |
| Point size | `sizeMin` / `sizeMax` (CSS px, squares) |
| Links | `linkDistance`, `linkChance`, `linkAlpha` |
| Headline copy | `index.html` `.hero-title` |

Behaviour notes:

- `prefers-reduced-motion: reduce` (or `?quality=instant`) renders the
  finished cloud immediately; `?quality=low` forces the mobile point count.
- Portrait screens auto-widen/flatten the silhouette so it stays brain-like.
- Resize regenerates the cloud (debounced) and renders it complete.

## 📄 License

MIT. Placeholder copy and labels are yours to replace.
