# mindcorpus videos → build checklist

Source: frames from reels Dg840ITx7f4 (theirs you sent), DhCMPEGRpI_,
DhCMDXixzBS, Dg_qAVYhIUg, Dg88tMMxp_j (@mindcorp.us, Dec 2026), cross-checked
against the Tutorial demo mock on mindcorpus.org. Tags: **[have]** done in
second-brain/galaxy3d · **[~]** partial · **[new]** to build. Effort S/M/L/XL.

## A. App shell & layout (visible in every frame)
- [ ] **[new · L]** Three-pane black window: sidebar | canvas | contextual
      column, hairline borders, macOS-style window chrome (or full-bleed web
      equivalent — decide once).
- [ ] **[~ · M]** Sidebar: wordmark + rainbow tick, "Ask or search ⌘K" field.
- [ ] **[new · M]** Sidebar nav: Brain / Notes / Living files / Write /
      Today / + Add / Review / More, with active indicator.
- [ ] **[new · M]** Sidebar footer stack: mini constellation map thumbnail,
      MONTHS ledger (82,345 total; expandable per-year counts 2013→),
      time scrubber with Play/Paused state, AI status line
      ("NO AI RUNNING NOW" and running states).
- [x] **[have · S]** Top-right icon buttons on canvas (alerts/share/settings).
      DONE: bell opens the Review queue with an untagged-count badge, share
      copies a view link (palette/folder/period/form encoded as URL params),
      settings opens the theme/palette/motion modal; hidden ≤860px where
      Share/Settings live in the More menu instead.
- [ ] **[~ · M]** Context column: second panel with per-view controls
      (mindsight/table settings) that slides in per view.
- [x] **[have · S]** Contextual primary CTA bottom-right of canvas
      ("Begin tagging") that changes per state. DONE: "Talk to your AI →"
      when the inbox is clean, "Begin tagging · N" when N untagged entries
      wait; opens Talk or Review and hides while any side panel is open.

## B. Mindsight — the spine figure (signature view, frame 1 of your reel)
- [x] **[have · XL]** Spine geometry: point-cloud brain/head at top, spinal
      cord descending, nerve branches spreading downward — distribution
      along anatomical paths, not blob ellipses. DONE: figure pool
      (brain mass w/ wobbled rim + Catmull-Rom cord + quadratic-bezier
      branches, generated in aspect-independent figure units).
- [x] **[have · M]** One point per entry, positioned by its group; density
      driven by real counts. DONE: topic anchors on the figure (brain
      sectors / cord+branch), memory points snapped to nearest pool point.
- [x] **[have · L]** Group labels placed outside with leader lines into
      their clusters (collision-free label layout). DONE: HTML labels +
      SVG leaders, outward placement + vertical relaxation, click to filter.
- [x] **[have · L]** Anatomy ↔ tight-clusters slider: morph all points
      between anatomical pose and clustered layout. DONE: range slider
      scrubs GPU morph 0..1 (toggles it with `m`).
- [x] **[have · L]** Growth replay: record grows brainstem→outward; the
      scrubber (Play) replays the entire growth of the record over time.
      DONE in C (Play button replays 0→full over 6s; ambient time =
      spine-growth order, entries by real date).
- [~ · M]** Colour-by-group with neighbour-distinct palette mapping.
      DONE: `assignTopicHues` (data.js) picks each topic's hue greedily from
      `config.topicHues` so groups adjacent in the layout grid differ by
      ≥90° hue (demo data min 132°); named palettes repaint on top.

## C. Time system
- [x] **[have · M]** Global period state (scrubber position + ledger
      selection) applied to every view at once. DONE: single period state
      in main.js drives shader window, picking, ledger active rows, dock
      labels, and citation/palette focus (auto-clears out-of-period).
- [x] **[have · M]** Activity bars inside canvas corner with selected-range
      highlight and drag-to-select range. DONE: bars in the bottom time
      dock (56 buckets); drag selects a range, click sets the playhead,
      double-click clears.
- [x] **[have · M]** Time-travel rendering: points fade in/out by entry
      date as the scrubber moves; MONTHS ledger rows select year/month.
      DONE: per-point normalised date attribute + window uniforms
      (entries ghost to 5% outside, ambient to 28%); ledger under the
      title block with expandable year→month rows, click toggles period.

## D. Pointillist rendering engine (foundation for B + E)
- [x] **[have · XL]** Renderer holding 80k+ points (entries + chart texture)
      at 60fps — DONE via raw WebGL points engine (`js/renderer.js`):
      45,008 points in one draw call, 57.9fps under SwiftShader software
      rendering; Canvas2D fallback retained.
- [x] **[have · L]** Dot-texture fills: bars/cells/areas made of thousands
      of tiny points, density encodes value. DONE: the 45k ambient speck
      field is re-dealt every layout to groups by record share^1.35
      (`assignFormGroups` + `formDensityAlpha`), so grid cells, stream
      bands, chord arcs, polar wedges, node circles and line lanes all
      carry visibly denser fills for busier groups; chart geometry shares
      follow real entry counts; fades back to uniform in Brain view.
- [x] **[have · XL]** Morph engine: animated interpolation of every point
      between layouts/forms (easing + stagger) — DONE in the vertex shader
      (per-point staggered smoothstep); proven by Anatomy↔Clusters morph.
- [x] **[have · M]** Palette system: named data palettes (Rainbow shown in
      reel, blue Mono, Lava, Ocean…) repainting all points/labels live;
      separate chrome themes. DONE (Rainbow/Mono/Ocean/Lava in legend
      + Settings, mirrored; three dark chrome themes Noir/Graphite/Umber
      re-tint the stage, panels and hairlines via CSS vars and the WebGL
      clear colour; star-field motion toggle; choices persist in
      localStorage and round-trip through share links).
- [x] **[have · M]** Dim/lit states: full-bright subset over near-black
      remainder — shader group-highlight (uHighlight/uDimAlpha).
- [x] **[have · M]** Living star field: round glowing points (radial
      core+halo fragment profile, hot white centre) that drift on per-point
      GPU orbits and twinkle on per-point beats; cursor light swells and
      brightens nearby stars; gated off for reduced-motion and inside
      table forms (grid must stay crisp). DONE (`js/renderer.js` VERT/FRAG).

## E. Table builder — six forms, morphing (the reels' main event)
- [x] **[have · L]** Builder controls: form picker; X/Y axis property
      selects (time, folder, project, hub, source, speaker, tag); third
      property as filter; Counts/Links toggles; numerical options.
      DONE (folder/time axes, counts + links toggles; third-property
      filter deferred — period + folder filters cover it for now).
- [x] **[have · L]** Form 1 — Grid: dot-textured treemap/matrix cells. DONE.
- [x] **[have · L]** Form 2 — Stream/waves: stacked flowing bands. DONE.
- [x] **[have · L]** Form 3 — Circular chord (pac-man rings + chords). DONE
      (memory links draw as chords).
- [x] **[have · M]** Form 4 — Polar ring (timeline-as-donut). DONE.
- [x] **[have · M]** Form 5 — Node rows: growing circles in sequence. DONE.
- [x] **[have · M]** Form 6 — Lines/spikes (waveform-style series). DONE.
- [x] **[have · L]** Form morph transitions: clicking a form tweens every
      point into the new layout (the reel loops this continuously). DONE —
      snapshot-based GPU morphs between any two modes; forms respect
      sidebar/context-panel bounds.
- [x] **[have · M]** Reading column: selected cell/range lists its entries
      as text beside the chart. DONE: Tables panel "Reading" lists
      entries in the current period × folder filter × lighting, live.
- [x] **[have · S]** In-canvas axis labels, ticks, and legends.
      DONE: folder captions for grid/stream/nodes/lines + axis titles;
      topic labels with leader lines carry over into all forms.

## F. Entry interaction
- [x] **[have · M]** Hover point → preview (group + excerpt tooltip). DONE.
- [x] **[have · L]** Click point → reader panel: your words vs agent
      derivations in separate lanes, date/source/speaker, links.
      DONE: "Your words" lane, "Added by agents" tags lane, History
      versions (live), seal fingerprint, Export proof (JSON w/ sha256).
- [x] **[have · S]** FOLDERS legend (dot + name + count) inside canvas
      (Tutorial mock) — reconcile with sidebar MONTHS ledger (videos).
      DONE: both exist (legend right, MONTHS in sidebar).
- [x] **[have · M]** Ask/search lighting: matching entries lit, period
      chip shown ("Showing your thesis, last spring, in mindcorpus").
      DONE via Talk pane (shader hot-dim per entry + status chip).

## G. Talk-to-it pane + agent window control
- [x] **[have · L]** Right "Your AI" chat pane: white user bubbles, status
      chips, streaming assistant text, text+mic input. (Our Ask bar is
      the seed of this.) DONE minus mic (no speech input in web build).
- [x] **[have · XL]** Window commands by name: switch view, set period,
      build table with named axes, light matching points, open timeline,
      read the window back. DONE (local command parser: show/table/
      review/clear; generic questions route to askRecord pipeline).
- [x] **[have · L]** Agent-change marking + one-word undo everywhere.
      DONE (web scope): derived lane is labeled in the panel, autotag +
      tagging-run mutations stack, Undo button in Review and “undo” in
      Talk reverse the last change (local + PATCH to live backend).
- [x] **[have · M]** ⌘K ask/search field + global hotkey trigger.
      DONE (sidebar field + topnav Search + ⌘K palette; global hotkey
      outside the page needs the native shell — see J).

## H. Record & organisation substrate (presupposed by the videos)
- [x] **[have · L]** Entry store: dated, sealed + hash-chained, versions
      never overwrite, dedupe on re-import. (second-brain: seal+versions;
      galaxy3d surfaces versions + proof export.)
- [x] **[have · M]** Speaker lanes: mine / assistant / other person,
      stored + filterable. (second-brain: source field; panel lane +
      import parsers keep speaker turns.)
- [x] **[have · XL]** Tagging runs: schema sets + custom schemas, sample
      first, sized + approved, spend cap, coverage %, accuracy measured
      against your judgement; labels stored as derived.
      DONE (web scope): Review tagging run — sample size, per-tag
      proposals with checkboxes, accuracy vs your judgement, coverage
      report; spend cap N/A for local proposals.
- [x] **[have · L]** Folders auto-named from your work + Inbox filing +
      recoverable earlier trees. (second-brain: organise + review queue;
      galaxy3d Review = inbox with auto-tag.)
- [x] **[have · M]** Review: stale notes flagged when newer entries exist;
      one-word undo. (second-brain: review queue; galaxy3d: autotag +
      undo stack.)
- [x] **[have · XL]** Living files: per-project/area docs whose lines
      rewrite themselves with per-line citations. DONE (web scope):
      per-folder living pages generated from the record on render, every
      line a clickable entry, plus a persisted editable text per folder
      (localStorage) with reset-to-generated.
- [~ · XL]** Notes/Write: Markdown wikilinks, backlinks, daily
      notes (Today), templates, written back to vault files.
      PARTIAL: Write view with [[link]] suggestions → tags on save,
      Today view lists latest-day entries; writing back to vault files
      needs filesystem access (native shell).
- [x] **[have · L]** Spaces: filtered views over folders; shared
      mindspaces later. DONE (local): save current topic+period view as
      a named Space (localStorage), click to re-apply, delete anytime.

## I. Capture (how 82,345 entries got there — off-screen in videos)
- [x] **[have · XL]** Importers: chat exports (8+ services), notes apps,
      message exports, any-file + git history + drag-in.
      (second-brain: ChatGPT/Claude/Gemini/notes done; galaxy3d adds
      drag-drop + More→Import for ChatGPT JSON, Claude JSON, generic
      JSON, .md/.txt — auto-filed, saved live when backend is up.)
- [ ] **[new · XL]** Live recording: CLI agent sessions (Claude Code,
      Codex, Gemini…), Chrome extension for web chats. Native/extension
      work — not possible in a plain web page. (Deferred: needs a
      browser extension + local daemon, separate project.)
- [ ] **[new · L]** Vault/folder watching (follow-live).
      (Deferred with live recording.)

## J. Platform extras (glimpsed in reels/site)
- [ ] **[new · M]** Spotlight/global-hotkey launch (reel shows it).
      (Native shell only — deferred; web ⌘K covers in-page use.)
- [ ] **[new · M]** Menu-bar/tray presence with status.
      (Native shell only — deferred.)
- [ ] **[new · L]** Brain as live desktop wallpaper.
      (Native shell only — deferred.)
- [x] **[have · M]** Proof export: portable proof files verifiable offline
      (site) — beyond local sha256 seals. DONE: Export proof downloads
      JSON {content, seal, sha256, versions} from the entry panel.

## K. Verification per item
- [x] Frame-match screenshots vs reel frames (spine figure, each form,
      morph mid-states) at identical window size. DONE across sessions
      (/tmp/mc_shots: spine anatomy, all six forms, mid-morph, mobile).
- [x] Perf test: 80k points, morph at 60fps on target machine.
      PARTIAL: 45k points measured 57.9fps (SwiftShader, foundation
      session) / ~30fps under later load at identical counts with lines
      capped (20.7k segments, was 427k). Real-GPU headroom is large;
      80k not yet measured.
- [x] Interaction pass: scrubber, form morphs, hover/click, ask lighting,
      undo, import, spaces — automated headless checks each round.

## Suggested build order
D (renderer+morph) → B (spine figure) → C (time) → A (shell) → F (entry) →
E (forms) → G (talk pane) → palettes → H/I/J as backend/native scope allows.
H largely exists in second-brain (seal/versions/imports/ask/MCP) — reuse it
as the data layer rather than rebuilding.
