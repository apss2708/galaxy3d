/* ==========================================================================
   main.js — app wiring: data, legend, panel, ask, ⌘K palette, add-entry.
   ========================================================================== */

import { CONFIG, detectProfile } from './config.js';
import { BrainCloud } from './brain.js';
import { loadData, askLive, askLocal, saveLive, fmtDate, truncate } from './data.js';

const profile = detectProfile();
const canvas = document.getElementById('brain');
const cloud = new BrainCloud(canvas, { instant: profile.instant, ambientCount: profile.ambient });

const $ = (id) => document.getElementById(id);
const els = {
  legendList: $('legend-list'),
  legendSource: $('legend-source'),
  panel: $('panel'),
  tooltip: $('tooltip'),
  answer: $('answer'),
  answerText: $('answer-text'),
  answerCites: $('answer-cites'),
  palette: $('palette'),
  paletteInput: $('palette-input'),
  paletteResults: $('palette-results'),
  addModal: $('add-modal'),
  addText: $('add-text'),
  addTopic: $('add-topic'),
  layoutSlider: $('layout-slider'),
  labels: $('labels'),
  leaders: $('leaders'),
};

let data = { topics: [], memories: [], live: false, api: '' };
let selectedPoint = null;
let paletteIndex = 0;
let paletteItems = [];

/* ── boot ───────────────────────────────────────────────────── */
cloud.resize();
cloud.start();
init().catch((e) => console.error('boot failed', e));

async function init() {
  data = await loadData(profile.api);
  applyData();
  els.legendSource.textContent = data.live ? 'live · second-brain' : 'demo data';
  els.legendSource.title = data.live
    ? 'Showing your real second-brain entries'
    : 'Backend not reachable — showing demo entries. Start second-brain on :8000 for your real brain.';
}

function applyData() {
  cloud.setData(data.memories);
  renderLegend();
  renderAddTopics();
  buildLabelEls();
}

/* ── legend ─────────────────────────────────────────────────── */
function renderLegend() {
  const counts = new Map();
  for (const m of data.memories) counts.set(m.topicId, (counts.get(m.topicId) || 0) + 1);

  els.legendList.innerHTML = '';
  for (const t of data.topics) {
    const n = counts.get(t.id) || 0;
    if (!n) continue;
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.dataset.topicId = t.id;
    if (cloud.topicFilter === t.id) btn.classList.add('active');
    btn.innerHTML = `<span class="dot" style="background:hsl(${t.hue} 88% 64%);color:hsl(${t.hue} 88% 64%)"></span><span>${escapeHtml(t.name)}</span><span class="count">${n}</span>`;
    btn.addEventListener('click', () => {
      cloud.setTopicFilter(cloud.topicFilter === t.id ? null : t.id);
      renderLegend();
    });
    li.appendChild(btn);
    els.legendList.appendChild(li);
  }
}

function renderAddTopics() {
  els.addTopic.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '__auto__';
  auto.textContent = 'Auto-file (agents choose)';
  els.addTopic.appendChild(auto);
  for (const t of data.topics) {
    if (t.id === '__none__') continue;
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.name;
    els.addTopic.appendChild(opt);
  }
}

/* ── memory panel ───────────────────────────────────────────── */
function openPanel(point) {
  selectedPoint = point;
  cloud.select(point);
  if (!point) { els.panel.hidden = true; return; }
  const m = point.memory;
  const dot = $('panel-dot');
  dot.style.background = `hsl(${m.topic.hue} 88% 64%)`;
  dot.style.color = `hsl(${m.topic.hue} 88% 64%)`;
  const topicEl = $('panel-topic');
  topicEl.textContent = m.topic.name;
  topicEl.style.color = `hsl(${m.topic.hue} 88% 70%)`;
  $('panel-content').textContent = m.content;
  $('panel-date').textContent = fmtDate(m.created_at);
  $('panel-source').textContent = m.source;
  $('panel-tags').innerHTML = (m.tags || []).map((t) => `<span>#${escapeHtml(t)}</span>`).join('');
  $('panel-seal').textContent = m.seal
    ? `sealed · sha256 ${m.seal.slice(0, 16)}…\nyour exact words, kept as written`
    : 'not sealed yet';
  els.panel.hidden = false;
}

function openMemoryById(id) {
  const point = cloud.points.find((p) => p.memory.id === id);
  if (point) openPanel(point);
}

$('panel-close').addEventListener('click', () => openPanel(null));
$('panel-centre').addEventListener('click', () => {
  if (selectedPoint) cloud.focusMemory(selectedPoint.memory.id);
});

/* ── cloud callbacks ────────────────────────────────────────── */
cloud.onHover = (point, clientX, clientY) => {
  if (!point) { els.tooltip.hidden = true; return; }
  const m = point.memory;
  els.tooltip.innerHTML = `<span class="tt-topic" style="color:hsl(${m.topic.hue} 88% 72%)">${escapeHtml(m.topic.name)}</span><span class="tt-text">${escapeHtml(truncate(m.content, 120))}</span>`;
  els.tooltip.style.left = Math.min(clientX, innerWidth - 340) + 'px';
  els.tooltip.style.top = Math.min(clientY, innerHeight - 110) + 'px';
  els.tooltip.hidden = false;
};
cloud.onSelect = (point) => {
  if (point) openPanel(point);
  else openPanel(null);
};

/* ── ask ────────────────────────────────────────────────────── */
$('ask-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('ask-input').value.trim();
  if (!q) return;
  runAsk(q);
});

async function runAsk(query) {
  els.answer.hidden = false;
  els.answerText.textContent = 'Searching your record…';
  els.answerCites.innerHTML = '';

  let result = data.live ? await askLive(data.api, query) : null;
  const local = askLocal(data.memories, query);
  const liveCites = (result && result.citations) || [];

  // Prefer the live backend when it actually cites entries; if it comes
  // back empty-handed, fall back to searching the loaded record locally.
  if (liveCites.length) {
    const citationMemories = liveCites
      .map((c) => {
        const id = typeof c === 'string' ? c : c.memory_id || c.id;
        return data.memories.find((m) => m.id === id) || (c && c.content ? { ...c, topic: data.topics.find((t) => t.id === c.topic_id) || data.topics[0], topicId: c.topic_id } : null);
      })
      .filter(Boolean);
    els.answerText.textContent = result.answer || '';
    renderCites(citationMemories);
  } else if (local.citations.length) {
    els.answerText.textContent = local.answer;
    renderCites(local.citations);
  } else if (result && result.answer) {
    els.answerText.textContent = result.answer;
    els.answerCites.innerHTML = '';
  } else {
    els.answerText.textContent = local.answer;
    els.answerCites.innerHTML = '';
  }
}

function renderCites(citationMemories) {
  els.answerCites.innerHTML = '';
  citationMemories.slice(0, 6).forEach((m, i) => {
    const btn = document.createElement('button');
    btn.className = 'cite-row';
    btn.innerHTML = `<span class="cite-n">[${i + 1}]</span><span class="cite-topic">${escapeHtml(m.topic?.name || '')}</span><span>${escapeHtml(truncate(m.content, 110))}</span>`;
    btn.addEventListener('click', () => {
      openMemoryById(m.id);
      cloud.focusMemory(m.id);
    });
    els.answerCites.appendChild(btn);
  });
}

$('answer-close').addEventListener('click', () => { els.answer.hidden = true; });

/* ── ⌘K palette ─────────────────────────────────────────────── */
function openPalette() {
  els.palette.hidden = false;
  els.paletteInput.value = '';
  renderPalette('');
  requestAnimationFrame(() => els.paletteInput.focus());
}
function closePalette() { els.palette.hidden = true; }

function renderPalette(query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  paletteItems = data.memories
    .filter((m) => !terms.length || terms.every((t) => `${m.topic.name} ${m.content} ${m.tags.join(' ')}`.toLowerCase().includes(t)))
    .slice(0, 9);
  paletteIndex = clampIndex(paletteIndex, paletteItems.length);
  els.paletteResults.innerHTML = paletteItems.length
    ? paletteItems.map((m, i) => `
        <li><button data-id="${m.id}" class="${i === paletteIndex ? 'selected' : ''}">
          <span class="p-topic" style="color:hsl(${m.topic.hue} 88% 72%)">${escapeHtml(m.topic.name)}</span>
          <span class="p-text">${escapeHtml(truncate(m.content, 90))}</span>
        </button></li>`).join('')
    : '<li class="p-none">Nothing in your record matches that yet.</li>';
  els.paletteResults.querySelectorAll('button[data-id]').forEach((b) => {
    b.addEventListener('click', () => choosePalette(b.dataset.id));
  });
}
function clampIndex(i, len) { return len ? Math.max(0, Math.min(i, len - 1)) : 0; }
function choosePalette(id) {
  closePalette();
  openMemoryById(id);
  cloud.focusMemory(id);
}

els.paletteInput.addEventListener('input', () => { paletteIndex = 0; renderPalette(els.paletteInput.value); });
els.paletteInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = clampIndex(paletteIndex + 1, paletteItems.length); renderPalette(els.paletteInput.value); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = clampIndex(paletteIndex - 1, paletteItems.length); renderPalette(els.paletteInput.value); }
  else if (e.key === 'Enter') { e.preventDefault(); const m = paletteItems[paletteIndex]; if (m) choosePalette(m.id); }
});
els.palette.addEventListener('click', (e) => { if (e.target === els.palette) closePalette(); });
$('btn-search').addEventListener('click', openPalette);

/* ── add entry ──────────────────────────────────────────────── */
function openAdd() { els.addModal.hidden = false; requestAnimationFrame(() => els.addText.focus()); }
function closeAdd() { els.addModal.hidden = true; }
$('btn-add').addEventListener('click', openAdd);
$('add-close').addEventListener('click', closeAdd);
$('add-cancel').addEventListener('click', closeAdd);
els.addModal.addEventListener('click', (e) => { if (e.target === els.addModal) closeAdd(); });

function autoTopic(text) {
  const words = text.toLowerCase();
  let best = null, bestScore = 0;
  for (const t of data.topics) {
    if (t.id === '__none__') continue;
    let score = 0;
    if (words.includes(t.name.toLowerCase())) score += 3;
    for (const m of data.memories.filter((x) => x.topicId === t.id)) {
      for (const tag of m.tags) if (words.includes(tag.toLowerCase())) score += 2;
    }
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best || data.topics.find((t) => t.id !== '__none__') || data.topics[0];
}

$('add-submit').addEventListener('click', async () => {
  const text = els.addText.value.trim();
  if (!text) { els.addText.focus(); return; }
  const chosen = els.addTopic.value;
  const topic = chosen === '__auto__' ? autoTopic(text) : data.topics.find((t) => t.id === chosen) || data.topics[0];
  const memory = {
    id: 'local-' + Date.now().toString(36),
    content: text,
    topic,
    topicId: topic.id,
    source: 'nebulaatlas',
    tags: [],
    created_at: new Date().toISOString(),
    seal: null,
  };
  data.memories.push(memory);
  applyData();
  closeAdd();
  els.addText.value = '';
  const point = cloud.points.find((p) => p.memory.id === memory.id);
  if (point) { openPanel(point); cloud.focusMemory(memory.id); }
  if (data.live) saveLive(data.api, memory);
});

/* ── reset / home / layout / keys ───────────────────────────── */
$('btn-reset').addEventListener('click', () => cloud.resetView());
$('logo-home').addEventListener('click', (e) => { e.preventDefault(); cloud.resetView(); openPanel(null); });

const layoutSlider = els.layoutSlider;
function toggleLayout() {
  cloud.toggleLayout();
}
layoutSlider.addEventListener('input', () => {
  cloud.setLayoutMix(layoutSlider.value / 1000);
});
layoutSlider.addEventListener('pointerdown', () => { layoutSlider.dataset.dragging = '1'; });
addEventListener('pointerup', () => { delete layoutSlider.dataset.dragging; });

/* ── topic labels with leader lines (mindsight annotations) ─── */
const labelEls = new Map(); // topicId -> {div, line, w, h}
const SVGNS = 'http://www.w3.org/2000/svg';

function buildLabelEls() {
  els.labels.innerHTML = '';
  els.leaders.innerHTML = '';
  labelEls.clear();
  const counts = new Map();
  for (const m of data.memories) counts.set(m.topicId, (counts.get(m.topicId) || 0) + 1);

  for (const t of data.topics) {
    const n = counts.get(t.id) || 0;
    if (!n) continue;
    const div = document.createElement('button');
    div.className = 'topic-label';
    div.style.borderLeftColor = `hsl(${t.hue} 88% 64%)`;
    div.innerHTML = `${escapeHtml(t.name)}<span class="tl-count">${n}</span>`;
    div.addEventListener('click', () => {
      cloud.setTopicFilter(cloud.topicFilter === t.id ? null : t.id);
      renderLegend();
    });
    els.labels.appendChild(div);
    const line = document.createElementNS(SVGNS, 'line');
    els.leaders.appendChild(line);
    labelEls.set(t.id, { div, line, w: 0, h: 0, measured: false });
  }
  // measure once after layout
  requestAnimationFrame(() => {
    for (const e of labelEls.values()) {
      e.w = e.div.offsetWidth || 120;
      e.h = e.div.offsetHeight || 26;
      e.measured = true;
    }
  });
}

function updateLabels() {
  const anchors = cloud.topicAnchors ? cloud.topicAnchors() : [];
  if (!anchors.length || !cloud.w) return;
  const W = innerWidth, H = innerHeight;
  const minY = W < 860 ? 238 : 84; // mobile: clear the hint bar under the title
  const fc = cloud.worldToScreen(CONFIG.figureCenterNorm.x * cloud.w, CONFIG.figureCenterNorm.y * cloud.h);

  const items = [];
  anchors.forEach((a, i) => {
    const entry = labelEls.get(a.topicId);
    if (!entry) return;
    const sp = cloud.worldToScreen(a.wx, a.wy);
    let dx = sp.x - fc.x, dy = sp.y - fc.y;
    const len = Math.hypot(dx, dy);
    if (len < 40) {
      const ang = i * 2.399963;
      dx = Math.cos(ang); dy = Math.sin(ang);
    } else { dx /= len; dy /= len; }
    const w = entry.measured ? entry.w : 120;
    let x = sp.x + dx * 118 - (dx < 0 ? w : 0);
    let y = sp.y + dy * 118 - 13;
    x = Math.max(10, Math.min(x, W - w - 10));
    y = Math.max(minY, Math.min(y, H - 130));
    items.push({ a, entry, sp, x, y, w });
  });

  // vertical de-overlap (3 relaxation passes)
  items.sort((p, q) => p.y - q.y);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < items.length; i++) {
      const minY = items[i - 1].y + 28;
      if (items[i].y < minY) items[i].y = minY;
    }
    for (let i = items.length - 2; i >= 0; i--) {
      const maxY = items[i + 1].y - 28;
      if (items[i].y > maxY) items[i].y = maxY;
    }
    for (const it of items) it.y = Math.max(minY, Math.min(it.y, H - 130));
  }

  for (const it of items) {
    const h = it.entry.measured ? it.entry.h : 26;
    it.entry.div.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;
    it.entry.div.classList.toggle('active', cloud.topicFilter === it.a.topicId);
    const lx = Math.max(it.x, Math.min(it.sp.x, it.x + it.w));
    const ly = Math.max(it.y, Math.min(it.sp.y, it.y + h));
    it.entry.line.setAttribute('x1', it.sp.x.toFixed(1));
    it.entry.line.setAttribute('y1', it.sp.y.toFixed(1));
    it.entry.line.setAttribute('x2', lx.toFixed(1));
    it.entry.line.setAttribute('y2', ly.toFixed(1));
    it.entry.line.style.opacity = cloud.topicFilter && cloud.topicFilter !== it.a.topicId ? '0.25' : '1';
  }
}

function labelLoop() {
  updateLabels();
  if (!layoutSlider.dataset.dragging && document.activeElement !== layoutSlider) {
    const v = Math.round((cloud.layoutMix || 0) * 1000);
    if (Number(layoutSlider.value) !== v) layoutSlider.value = v;
  }
  requestAnimationFrame(labelLoop);
}
requestAnimationFrame(labelLoop);

addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    els.palette.hidden ? openPalette() : closePalette();
  } else if (e.key === 'Escape') {
    closePalette(); closeAdd(); openPanel(null); els.answer.hidden = true;
  } else if (e.key === '/' && !typing) {
    e.preventDefault(); openPalette();
  } else if (e.key === '0' && !typing) {
    cloud.resetView();
  } else if (e.key.toLowerCase() === 'm' && !typing) {
    toggleLayout();
  }
});

/* ── resize ─────────────────────────────────────────────────── */
let resizeTimer = null;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => cloud.resize(), 180);
});

/* ── helpers ────────────────────────────────────────────────── */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ── debug handle ───────────────────────────────────────────── */
window.brainApp = {
  CONFIG, cloud, data: () => data, profile,
  pickAt: (x, y) => cloud.pickAt(x, y)?.memory.id || null,
  project: (id) => {
    const p = cloud.points.find((pt) => pt.memory.id === id);
    return p ? cloud.projectPoint(p) : null;
  },
  rendererInfo: () => ({
    glOK: cloud.glOK,
    points: cloud.renderer?.count ?? cloud.ambient.length,
    morphT: cloud.renderer?.morphT ?? cloud.layoutMix ?? 1,
    morphing: cloud.renderer?.morphing ?? false,
    layout: cloud.layout,
    layoutMix: cloud.layoutMix,
    figure: cloud.figureStats || null,
  }),
};
console.info(
  '%c NEBULA ATLAS %c your brain is live — tune js/config.js, ⌘K to search ',
  'background:#fff;color:#000;padding:3px 8px;border-radius:4px 0 0 4px;font-weight:700',
  'background:#1a1a1a;color:#ccc;padding:3px 8px;border-radius:0 4px 4px 0'
);
