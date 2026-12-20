# 🌌 Nebula Atlas — your second brain, as a mindcorpus-style point cloud

The design language of mindcorpus.org (pure black, white grotesque type,
hairline rules, a rainbow brain) — but as a **working app**, not a poster.
Every bright point in the cloud is a real entry from your record. Drag to
pan, scroll to zoom, hover for a preview, click to open the entry.

![screenshot](docs/screenshot.png)

## ✨ What you can do

- **Explore the brain** — ~45,000 ambient rainbow specks form the
  silhouette as round glowing stars; your entries sit in it as larger
  topic-coloured points with white cores, clustered by folder and faintly
  linked. The cloud grows outward from a spine point on load. Every star
  drifts on its own slow orbit and twinkles on its own beat; moving the
  cursor over the cloud lights a soft glow that swells the nearby stars.
  Motion is disabled for reduced-motion users and inside table forms
  where grid alignment must stay crisp.
- **Layout morph** — the *Anatomy ↔ Clusters* slider in the bottom-right
  bar (or press `M`) tweens all ~45,000 points between the anatomical
  spread and tight per-folder clusters, entirely on the GPU (WebGL point
  engine, one draw call, per-point staggered morphs in the vertex shader).
- **Spine figure** — the anatomy layout is mindsight's spine figure: a
  point-cloud brain mass with an organic rim at top, a spinal cord
  descending from it, and nerve branches fanning downward (generated from
  a skeleton pool, aspect-compensated). Entries sit on the figure by
  folder, with outside labels and leader lines per folder (click a label
  to isolate that folder).
- **Time dock** — press ▶ to replay your record growing over time, drag
  the scrubber to any date, drag across the activity bars to select a
  period, or click a year/month in the MONTHS ledger. The period applies
  everywhere at once (entries outside it ghost out; ambient dims).
- **Talk to it** — the ✦ Talk button (top-right) opens the "Your AI"
  pane from the Tutorial demo: tell it what to show ("show my studies
  from December" lights those entries and sets the period; "table of
  projects by month" opens the builder) or ask anything — answers come
  with clickable citations and the matched points light up in the brain.
- **Entry panel lanes** — clicking a point separates *Your words*, agent
  additions (tags, labeled as such), and version History, with seal
  fingerprint and an **Export proof** JSON download.
- **Tables view** — sidebar → Tables opens the six forms from the reels
  (Grid, Stream, Chord, Polar, Nodes, Lines). Pick a form and every point
  morphs into place; Axes (Folder/Time), Scale-by-count, and Links
  toggles reshape it. Brain in the sidebar returns to mindsight. The
  legend footer switches data palettes (Rainbow/Mono/Ocean/Lava).
- **Review + tagging runs** — untagged/unfiled entries wait in Review.
  Auto-tag from folder, or run a tagging pass: sample → proposals →
  check what's wrong → apply, with coverage and accuracy reported.
  Every agent change is undoable (button in Review, or say "undo" to Talk).
- **Spaces** — frame any view (folder filter + period), name it in the
  legend footer, and re-apply it later with one click.
- **Write + import** — Write view captures notes with `[[link]]`
  suggestions (links become tags); drag files onto the page (or More →
  Import) to bring in ChatGPT/Claude JSON exports and .md/.txt notes —
  auto-filed by topic, saved to your backend when live.
- **Open any entry** — hover for a preview tooltip, click for the full
  panel: folder, date, source, tags, and its sha256 seal when present.
- **Ask in plain words** — bottom bar answers from your record with
  clickable citations (live `/ask` when the backend cites entries, local
  search fallback otherwise).
- **Search with ⌘K** (or `/`) — fuzzy palette over all entries; Enter
  flies the camera to the point and opens it.
- **Folders legend** — counts per folder; click to isolate one folder's
  points, click again to clear.
- **＋ Entry** — write a new entry (auto-file or pick a folder); it appears
  in the cloud immediately and saves to the backend when live.
- **Camera** — drag pan, scroll/pinch zoom to cursor, `0` or *Reset view*
  to return. Click empty space or press Esc to dismiss.

## 🔌 Data: live or demo

On load it tries your second-brain backend (`http://127.0.0.1:8000`, or
`localStorage.sb_api` if you set one):

- **Live** — fetches `/memories` + `/topics`; the legend badge reads
  `live · second-brain`. Entries you add here are POSTed back.
- **Demo** — if the backend is unreachable, 15 placeholder entries across
  6 folders are shown instead (badge: `demo data`). Everything still works.
  Append `?demo=1` to force demo data.

## 🚀 Setup

Zero build, zero runtime dependencies. Any static server:

```bash
cd galaxy3d
python3 -m http.server 8123
# open http://127.0.0.1:8123
```

For live data, run the second-brain server first (see the `second-brain`
repo), then reload. To point at a deployed backend instead:

```js
localStorage.setItem('sb_api', 'https://your-backend.example')
```

## 🗂 Project structure

```
galaxy3d/
├── index.html          # app shell: nav, canvas, legend, panel, ask, palette, add
├── css/style.css       # black editorial system (panels, modals, tooltip, responsive)
├── js/
│   ├── config.js       # ⭐ cloud + camera parameters
│   ├── brain.js        # silhouette sampling, memory placement, camera, picking
│   ├── renderer.js     # WebGL point engine: GPU morphs, reveal, highlight-dim
│   ├── data.js         # live fetch / demo fallback, ask (live+local), save
│   └── main.js         # wiring: legend, panel, ask, ⌘K, add-entry, keys
└── docs/screenshot.png
```

## 🎛 Customizing (`js/config.js`)

| What | Where |
|---|---|
| Ambient density | `ambientDesktop` / `ambientMobile` |
| Brain shape | `ellipses[]` (rotated-ellipse union, canvas-normalised) |
| Growth | `spine`, `growthDurationMs` |
| Ambient colour field | `hueStops`, `hueJitter`, `outlierChance`, `ambientSat/Lig/Alpha` |
| Memory points | `memorySize`, `memoryCoreSize`, `topicHues`, `clusterSpread` |
| Morph + dimming | `morphDurationMs`, `dimAlpha`, `clusterRing`, `ambientClusterPull` |
| Star motion | `twinkle`, `drift`, `mouseGlowR` |
| Camera | `scaleMin/Max`, `damping` |

`prefers-reduced-motion` renders the finished cloud instantly;
`?quality=low` forces the mobile point count. Portrait screens
auto-widen/flatten the silhouette.

## 📄 License

MIT. Placeholder copy and demo entries are yours to replace.
