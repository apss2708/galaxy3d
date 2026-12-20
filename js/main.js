/* ==========================================================================
   main.js — app wiring: data, legend, panel, ask, ⌘K palette, add-entry.
   ========================================================================== */

import { CONFIG, detectProfile } from './config.js';
import { BrainCloud, FORM_MODES, FORM_LABELS } from './brain.js';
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
  timeScrub: $('time-scrub'),
  btnPlay: $('btn-play'),
  btnPeriodClear: $('btn-period-clear'),
  timeStart: $('time-start-label'),
  timeNow: $('time-now-label'),
  timeEnd: $('time-end-label'),
  monthsList: $('months-list'),
  monthsTotal: $('months-total'),
  monthsLedger: $('months-ledger'),
  activity: $('activity'),
  talkPanel: $('talk-panel'),
  talkMsgs: $('talk-msgs'),
  talkInput: $('talk-input'),
  btnTalk: $('btn-talk'),
  talkClearLight: $('talk-clear-light'),
  formLabels: $('form-labels'),
  spacesList: $('spaces-list'),
  spaceName: $('space-name'),
  spaceSave: $('space-save'),
  importInput: $('import-input'),
  sidebar: $('sidebar'),
  sideSearch: $('side-search'),
  contextPanel: $('context-panel'),
  contextBody: $('context-body'),
  minimap: $('minimap'),
  aiStatus: $('ai-status'),
  btnMenu: $('btn-menu'),
  moreMenu: $('more-menu'),
  btnActivity: $('btn-activity'),
  activityBadge: $('activity-badge'),
  settingsModal: $('settings-modal'),
  paletteSelect: $('palette-select'),
  settingsPalette: $('settings-palette'),
  settingsMotion: $('settings-motion'),
  cta: $('cta'),
  ctaLabel: $('cta-label'),
  toast: $('toast'),
};

const storeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const storeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

let data = { topics: [], memories: [], live: false, api: '' };
let selectedPoint = null;
let paletteIndex = 0;
let paletteItems = [];

/* ── boot ───────────────────────────────────────────────────── */
cloud.resize();
cloud.start();
init().catch((e) => console.error('boot failed', e));

async function init() {
  const demo = new URLSearchParams(location.search).has('demo');
  data = await loadData(demo ? '' : profile.api);
  applyData();
  applyShareState();
  els.legendSource.textContent = data.live ? 'live · second-brain' : 'demo data';
  setStatus(data.live ? 'SECOND-BRAIN LINKED' : 'NO AI RUNNING NOW');
  els.legendSource.title = data.live
    ? 'Showing your real second-brain entries'
    : 'Backend not reachable — showing demo entries. Start second-brain on :8000 for your real brain.';
}

function applyData() {
  cloud.setData(data.memories);
  renderLegend();
  renderAddTopics();
  buildLabelEls();
  buildMonthsLedger();
  buildActivityBuckets();
  applyPeriod(0, 1);
  renderSpaces();
  minimapBucket = -1;
  drawMinimap();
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
      activeSpaceId = null;
      renderLegend();
      renderSpaces();
    });
    li.appendChild(btn);
    els.legendList.appendChild(li);
  }
  updateTableReading();
  updateReviewBadge();
  updateCta();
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
  els.contextPanel.hidden = true;
  els.talkPanel.hidden = true;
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
  $('panel-tags').innerHTML = (m.tags && m.tags.length)
    ? m.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join('')
    : '<span style="color:var(--ink-faint);font-size:12.5px">none yet — agents will add tags in Review</span>';
  const histWrap = $('panel-history-wrap');
  const histEl = $('panel-history');
  if (m.versions && m.versions.length) {
    histWrap.hidden = false;
    histEl.innerHTML = m.versions.map((v) => `
      <div class="version-row"><span class="v-meta">v${v.v ?? '?'} · ${escapeHtml(v.by || '—')} · ${fmtDate(v.at || m.created_at)}</span>${escapeHtml(truncate(v.content || '', 180))}</div>`).join('');
  } else {
    histWrap.hidden = true;
    histEl.innerHTML = '';
  }
  $('panel-seal').textContent = m.seal
    ? `sealed · sha256 ${m.seal.slice(0, 16)}…\nyour exact words, kept as written`
    : 'not sealed yet';
  els.panel.hidden = false;
}

function openMemoryById(id) {
  const point = cloud.points.find((p) => p.memory.id === id);
  if (point) {
    if (!cloud.isInPeriod(point)) applyPeriod(0, 1);
    openPanel(point);
  }
}

$('panel-close').addEventListener('click', () => openPanel(null));
$('panel-proof').addEventListener('click', async () => {
  if (!selectedPoint) return;
  const m = selectedPoint.memory;
  let sha = m.seal || null;
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(m.content));
    sha = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { /* keep stored seal */ }
  const proof = {
    proof: 'nebulaatlas sealed entry',
    content: m.content,
    topic: m.topic.name,
    source: m.source,
    created_at: m.created_at,
    tags: m.tags,
    seal: m.seal,
    sha256: sha,
    versions: m.versions || null,
    exported_at: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(proof, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nebula-proof-${String(m.id).slice(0, 8)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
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

/* ── time system: period state, MONTHS ledger, growth replay ── */
let period = { min: 0, max: 1 };
let playAnim = null;
let activityCounts = [];
const ACTIVITY_BUCKETS = 56;

function isFullPeriod() { return period.min <= 0.001 && period.max >= 0.999; }
function normToMs(n) { const s = cloud.span(); return s.min + n * (s.max - s.min); }
function msToNorm(ms) { const s = cloud.span(); return Math.max(0, Math.min(1, (ms - s.min) / (s.max - s.min))); }
function fmtPeriodDate(ms) {
  const s = cloud.span();
  const days = (s.max - s.min) / 86400000;
  const d = new Date(ms);
  return days > 400
    ? d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function applyPeriod(min, max, opts = {}) {
  if (!opts.fromPlay && !opts.keepPlay) stopPlay();
  period = { min: Math.min(min, max), max: Math.max(min, max) };
  cloud.setPeriod(period.min, period.max);
  const full = isFullPeriod();
  els.timeStart.textContent = fmtPeriodDate(normToMs(period.min));
  els.timeEnd.textContent = fmtPeriodDate(normToMs(period.max));
  els.timeNow.textContent = full
    ? 'All time'
    : period.min <= 0.001
      ? `Up to ${fmtPeriodDate(normToMs(period.max))}`
      : `${fmtPeriodDate(normToMs(period.min))} – ${fmtPeriodDate(normToMs(period.max))}`;
  els.btnPeriodClear.hidden = full;
  if (!opts.keepScrub) els.timeScrub.value = Math.round(period.max * 1000);
  syncLedgerActive();
  drawActivity();
  updateTableReading();
}

function toggleRange(n0, n1) {
  if (Math.abs(period.min - n0) < 0.002 && Math.abs(period.max - n1) < 0.002) applyPeriod(0, 1);
  else applyPeriod(n0, n1);
}

/* MONTHS ledger: per-year rows expanding to months, click = period */
function buildMonthsLedger() {
  const byYear = new Map(); // year -> Map(month -> count)
  for (const m of data.memories) {
    const t = new Date(m.created_at);
    if (isNaN(t)) continue;
    const y = t.getFullYear(), mo = t.getMonth();
    if (!byYear.has(y)) byYear.set(y, new Map());
    byYear.get(y).set(mo, (byYear.get(y).get(mo) || 0) + 1);
  }
  els.monthsTotal.textContent = `${data.memories.length} entries`;
  els.monthsList.innerHTML = '';

  const row = (label, count, msMin, msMax, cls) => {
    const btn = document.createElement('button');
    btn.className = cls || '';
    btn.dataset.n0 = msToNorm(msMin).toFixed(4);
    btn.dataset.n1 = msToNorm(msMax).toFixed(4);
    btn.innerHTML = `<span>${label}</span><span class="m-count">${count}</span>`;
    btn.addEventListener('click', () => toggleRange(parseFloat(btn.dataset.n0), parseFloat(btn.dataset.n1)));
    els.monthsList.appendChild(btn);
  };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (const y of [...byYear.keys()].sort((a, b) => b - a)) {
    const months = byYear.get(y);
    const total = [...months.values()].reduce((a, b) => a + b, 0);
    row(String(y), total, new Date(y, 0, 1).getTime(), new Date(y, 11, 31, 23, 59).getTime(), 'year-row');
    for (const mo of [...months.keys()].sort((a, b) => b - a)) {
      row(MONTHS[mo], months.get(mo), new Date(y, mo, 1).getTime(), new Date(y, mo + 1, 0, 23, 59).getTime(), 'month-row');
    }
  }
  if (innerWidth < 860) els.monthsLedger.open = false;
  syncLedgerActive();
}

function syncLedgerActive() {
  els.monthsList.querySelectorAll('button').forEach((b) => {
    const n0 = parseFloat(b.dataset.n0), n1 = parseFloat(b.dataset.n1);
    b.classList.toggle('active', Math.abs(period.min - n0) < 0.002 && Math.abs(period.max - n1) < 0.002);
  });
}

/* activity bars (inside the time dock) */
function buildActivityBuckets() {
  activityCounts = new Array(ACTIVITY_BUCKETS).fill(0);
  const s = cloud.span();
  for (const m of data.memories) {
    const t = Date.parse(m.created_at);
    if (isNaN(t)) continue;
    const n = (t - s.min) / (s.max - s.min);
    const i = Math.max(0, Math.min(ACTIVITY_BUCKETS - 1, Math.floor(n * ACTIVITY_BUCKETS)));
    activityCounts[i]++;
  }
}

function drawActivity() {
  const cvs = els.activity;
  if (!cvs.clientWidth) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = cvs.clientWidth, H = cvs.clientHeight;
  if (cvs.width !== Math.round(W * dpr)) { cvs.width = Math.round(W * dpr); cvs.height = Math.round(H * dpr); }
  const ctx = cvs.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const maxC = Math.max(...activityCounts, 1);
  const barW = W / ACTIVITY_BUCKETS;
  for (let i = 0; i < ACTIVITY_BUCKETS; i++) {
    const c = (i + 0.5) / ACTIVITY_BUCKETS;
    const inWin = c >= period.min && c <= period.max;
    const h = 3 + (activityCounts[i] / maxC) * (H - 8);
    ctx.fillStyle = inWin ? '#e8e8e8' : '#3a3a3a';
    ctx.fillRect(i * barW + 0.5, H - h, Math.max(barW - 1.5, 1), h);
  }
  // period edges
  ctx.fillStyle = '#fff';
  if (period.min > 0.001) ctx.fillRect(period.min * W - 0.5, 0, 1, H);
  if (period.max < 0.999) ctx.fillRect(period.max * W - 0.5, 0, 1, H);
}

/* scrubber = playhead (growth replay ending point) */
els.timeScrub.addEventListener('input', () => {
  const v = els.timeScrub.value / 1000;
  applyPeriod(0, v, { keepScrub: true });
});

/* play / pause growth replay */
function stopPlay() {
  if (!playAnim) return;
  playAnim = null;
  els.btnPlay.textContent = '▶';
  els.btnPlay.setAttribute('aria-label', 'Play record growth');
}
function startPlay() {
  const from = isFullPeriod() ? 0 : period.max;
  playAnim = { start: performance.now(), from };
  els.btnPlay.textContent = '❚❚';
  els.btnPlay.setAttribute('aria-label', 'Pause');
  const step = (now) => {
    if (!playAnim) return;
    const t = Math.min((now - playAnim.start) / CONFIG.playDurationMs, 1);
    const v = playAnim.from + (1 - playAnim.from) * t;
    applyPeriod(0, v, { fromPlay: true });
    if (t < 1) requestAnimationFrame(step);
    else { playAnim = null; els.btnPlay.textContent = '▶'; }
  };
  requestAnimationFrame(step);
}
els.btnPlay.addEventListener('click', () => { playAnim ? stopPlay() : startPlay(); });
els.btnPeriodClear.addEventListener('click', () => applyPeriod(0, 1));

/* drag on activity bars = select period; click = set playhead; dblclick = clear */
(() => {
  const cvs = els.activity;
  let drag = null;
  const normAt = (e) => {
    const r = cvs.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  cvs.addEventListener('pointerdown', (e) => {
    cvs.setPointerCapture(e.pointerId);
    drag = { x0: normAt(e), moved: false };
  });
  cvs.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const x1 = normAt(e);
    if (Math.abs(x1 - drag.x0) > 0.004) drag.moved = true;
    if (drag.moved) applyPeriod(Math.min(drag.x0, x1), Math.max(drag.x0, x1));
  });
  cvs.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) applyPeriod(0, normAt(e));
    drag = null;
  });
  cvs.addEventListener('dblclick', () => applyPeriod(0, 1));
})();

/* ── ask ────────────────────────────────────────────────────── */
$('ask-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('ask-input').value.trim();
  if (!q) return;
  runAsk(q);
});

/* Shared ask pipeline: live backend when it cites, local search otherwise. */
async function askRecord(query) {
  const result = data.live ? await askLive(data.api, query) : null;
  const local = askLocal(data.memories, query);
  const liveCites = (result && result.citations) || [];
  if (liveCites.length) {
    const citationMemories = liveCites
      .map((c) => {
        const id = typeof c === 'string' ? c : c.memory_id || c.id;
        // Entries added this session carry a local temp id, so a live
        // citation (backend uuid) misses by id — match by content too.
        return (
          data.memories.find((m) => m.id === id) ||
          (c && c.content ? data.memories.find((m) => m.content === c.content) : null) ||
          (c && c.content ? { ...c, topic: data.topics.find((t) => t.id === c.topic_id) || data.topics[0], topicId: c.topic_id } : null)
        );
      })
      .filter(Boolean);
    return { text: result.answer || '', citations: citationMemories };
  }
  if (local.citations.length) return { text: local.answer, citations: local.citations };
  if (result && result.answer) return { text: result.answer, citations: [] };
  return { text: local.answer, citations: [] };
}

async function runAsk(query) {
  els.answer.hidden = false;
  els.answerText.textContent = 'Searching your record…';
  els.answerCites.innerHTML = '';
  setStatus('ASKING YOUR RECORD…');
  const { text, citations } = await askRecord(query);
  els.answerText.textContent = text;
  renderCites(citations);
  setStatus(data.live ? 'SECOND-BRAIN LINKED' : 'NO AI RUNNING NOW');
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
      activeSpaceId = null;
      renderLegend();
      renderSpaces();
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
  const maxY = H - (W < 860 ? 215 : 195); // stay clear of hint/ask/dock zone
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
    y = Math.max(minY, Math.min(y, maxY));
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
    for (const it of items) it.y = Math.max(minY, Math.min(it.y, maxY));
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
  updateFormLabels();
  document.body.classList.toggle('form-active', cloud.viewMode === 'form');
  if (typeof maybeDrawMinimap === 'function') maybeDrawMinimap();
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
    closePalette(); closeAdd(); closeSettings(); openPanel(null); els.answer.hidden = true;
    els.talkPanel.hidden = true;
    cloud.setHotIds(null); els.talkClearLight.hidden = true;
  } else if (e.key === '/' && !typing) {
    e.preventDefault(); openPalette();
  } else if (e.key === '0' && !typing) {
    cloud.resetView();
  } else if (e.key.toLowerCase() === 'm' && !typing) {
    toggleLayout();
  }
});

/* ── app shell: sidebar nav, context column, minimap, status ── */
function setStatus(text) {
  if (els.aiStatus) els.aiStatus.textContent = text;
}

function setActiveNav(view) {
  document.querySelectorAll('#side-nav > button, #side-nav .more-wrap > button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
}

function closeContext() {
  els.contextPanel.hidden = true;
  if (cloud.viewMode === 'form') cloud.setForm('brain');
}

function openContext(view) {
  els.panel.hidden = true;
  els.talkPanel.hidden = true;
  const byDate = [...data.memories].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const itemBtn = (m) => `
    <button class="ctx-item" data-mem-id="${m.id}">
      <span class="ctx-item-topic" style="color:hsl(${m.topic.hue} 88% 72%)">${escapeHtml(m.topic.name)}</span>
      <span class="ctx-item-text">${escapeHtml(truncate(m.content, 150))}</span>
      <span class="ctx-item-meta">${fmtDate(m.created_at)} · ${escapeHtml(m.source)}${m.tags.length ? ' · ' + m.tags.map((t) => '#' + escapeHtml(t)).join(' ') : ''}</span>
    </button>`;

  let html = '';
  if (view === 'notes') {
    html = `<h2 class="ctx-title">Notes</h2>
      <p class="ctx-sub">Every entry in your record, newest first. Click one to open it in the brain.</p>
      <div class="ctx-list">${byDate.map(itemBtn).join('') || '<p class="ctx-sub">No entries yet.</p>'}</div>`;
  } else if (view === 'living') {
    const sections = data.topics
      .filter((t) => byDate.some((m) => m.topicId === t.id))
      .map((t) => {
        const items = byDate.filter((m) => m.topicId === t.id);
        const generated = items.map((m) => `${fmtDate(m.created_at)} — ${m.content}`).join('\n');
        let saved = null;
        try { saved = localStorage.getItem('living_' + t.id); } catch { /* private mode */ }
        return `<div class="ctx-head" style="color:hsl(${t.hue} 88% 75%)">${escapeHtml(t.name)} · living file${saved ? ' · edited' : ''}</div>
          <div class="ctx-list">${items.map(itemBtn).join('')}</div>
          <details class="living-edit">
            <summary>Living file text</summary>
            <textarea class="ctx-textarea" data-living="${t.id}" rows="6">${escapeHtml(saved || generated)}</textarea>
            <p style="margin-top:8px">
              <button class="btn small" data-living-save="${t.id}">Save living file</button>
              <button class="btn small" data-living-reset="${t.id}">Reset to generated</button>
              <span class="living-saved-msg" style="margin-left:8px;font-size:12px;color:var(--ink-faint)"></span>
            </p>
          </details>`;
      }).join('');
    html = `<h2 class="ctx-title">Living files</h2>
      <p class="ctx-sub">One self-updating page per area of your work — rebuilt from your record as it grows, every line traceable to its entry.</p>
      ${sections || '<p class="ctx-sub">Nothing filed yet.</p>'}`;
  } else if (view === 'today') {
    const todayStr = new Date().toDateString();
    let rows = data.memories.filter((m) => new Date(m.created_at).toDateString() === todayStr);
    let label = 'Today';
    if (!rows.length && byDate.length) {
      const latest = fmtDate(byDate[0].created_at);
      rows = data.memories.filter((m) => fmtDate(m.created_at) === latest);
      label = `Latest day in your record — ${latest}`;
    }
    html = `<h2 class="ctx-title">Today</h2>
      <p class="ctx-sub">${label}. ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}.</p>
      <div class="ctx-list">${rows.map(itemBtn).join('') || '<p class="ctx-sub">Nothing here yet — capture the thought before it goes.</p>'}</div>
      <p style="margin-top:18px"><button class="btn solid" id="ctx-add-today">＋ Add to today</button></p>`;
  } else if (view === 'review') {
    const stale = data.memories.filter((m) => !m.tags.length || m.topicId === '__none__');
    html = `<h2 class="ctx-title">Review</h2>
      <p class="ctx-sub">Entries the agents haven't tagged or filed yet. One click tags them from their folder — nothing of yours is rewritten.</p>
      <div class="ctx-list">${stale.map((m) => `
        <div class="ctx-item" style="cursor:default">
          ${itemBtn(m).replace('<button class="ctx-item"', '<button class="ctx-item" style="border:none;padding:0"')}
          <button class="btn small" data-autotag="${m.id}" style="margin-top:8px;align-self:flex-start">Auto-tag · #${escapeHtml(m.topic.name.toLowerCase().replace(/\s+/g, '-'))}</button>
        </div>`).join('') || '<p class="ctx-sub">Inbox zero — everything is tagged and filed.</p>'}</div>
      <div class="ctx-head">Tagging run</div>
      <p class="ctx-sub">Sample first, check the proposals, then apply. Accuracy is measured against your judgement; uncheck anything wrong.</p>
      <label class="ctx-field">Sample
        <select id="tag-sample"><option value="5">5 entries</option><option value="10">10 entries</option><option value="all">All untagged</option></select>
      </label>
      <p style="margin-top:12px">
        <button class="btn small" id="tag-propose">Propose tags</button>
        <button class="btn small" id="review-undo" ${mutations.length ? '' : 'hidden'}>Undo last change</button>
      </p>
      <div id="tag-proposals"></div>
      <p id="tag-run-result" class="ctx-sub" style="margin-top:10px"></p>`;
  } else if (view === 'write') {
    html = `<h2 class="ctx-title">Write</h2>
      <p class="ctx-sub">A note, in your words. Link with [[brackets]] — linked topics become tags. On save it's dated and sealed like every entry.</p>
      <textarea id="write-text" class="ctx-textarea" rows="7" placeholder="Write… try linking [[Stud"></textarea>
      <div id="write-suggest" class="write-suggest"></div>
      <p style="margin-top:14px"><button class="btn solid" id="write-save">Save note</button></p>`;
  } else if (view === 'tables') {
    html = `<h2 class="ctx-title">Tables</h2>
      <p class="ctx-sub">The same record, six ways of seeing it. Pick a form — every point morphs into place.</p>
      <div id="table-builder"></div>`;
  }

  els.contextBody.innerHTML = html;
  els.contextPanel.hidden = false;
  setActiveNav(view);

  if (view === 'tables' && typeof buildTableBuilder === 'function') {
    cloud.setFormBounds(formBoundsForContext());
    buildTableBuilder();
  }
  const addToday = $('ctx-add-today');
  if (addToday) addToday.addEventListener('click', () => openAdd());
}

els.contextBody.addEventListener('click', (e) => {
  const lvSave = e.target.closest('[data-living-save]');
  if (lvSave) {
    const id = lvSave.dataset.livingSave;
    const ta = document.querySelector(`textarea[data-living="${id}"]`);
    try { localStorage.setItem('living_' + id, ta ? ta.value : ''); } catch { /* private mode */ }
    const msg = lvSave.parentElement.querySelector('.living-saved-msg');
    if (msg) msg.textContent = 'Saved ✓';
    return;
  }
  const lvReset = e.target.closest('[data-living-reset]');
  if (lvReset) {
    try { localStorage.removeItem('living_' + lvReset.dataset.livingReset); } catch { /* ignore */ }
    openContext('living');
    return;
  }
  if (e.target.closest('#review-undo')) {
    if (undoLastMutation()) openContext('review');
    return;
  }
  if (e.target.closest('#tag-propose')) { runTagProposal(); return; }
  if (e.target.closest('#tag-apply')) { applyTagProposals(); return; }
  if (e.target.closest('#write-save')) { saveWriteNote(); return; }
  const chip = e.target.closest('[data-write-chip]');
  if (chip) { insertWriteLink(chip.dataset.writeChip); return; }
  const item = e.target.closest('[data-mem-id]');
  if (item) { openMemoryById(item.dataset.memId); cloud.focusMemory(item.dataset.memId); return; }
  const tagBtn = e.target.closest('[data-autotag]');
  if (tagBtn) {
    const m = data.memories.find((x) => x.id === tagBtn.dataset.autotag);
    if (m) {
      const tag = m.topic.name.toLowerCase().replace(/\s+/g, '-');
      if (!m.tags.includes(tag)) { pushTagMutation(m, tag); m.tags.push(tag); patchTags(m); }
      renderLegend();
      openContext('review');
    }
  }
});

els.contextBody.addEventListener('input', (e) => {
  if (e.target.id === 'write-text') updateWriteSuggestions(e.target);
});
$('context-close').addEventListener('click', () => { closeContext(); setActiveNav('brain'); });

document.querySelectorAll('#side-nav [data-view]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const view = btn.dataset.view;
    if (view === 'more') { els.moreMenu.hidden = !els.moreMenu.hidden; return; }
    els.moreMenu.hidden = true;
    els.sidebar.classList.remove('open');
    if (view === 'brain') {
      closeContext();
      openPanel(null);
      cloud.setForm('brain');
      cloud.resetView();
      setActiveNav('brain');
    } else if (view === 'write') {
      openContext('write');
    } else if (view === 'add') {
      openAdd();
    } else {
      openContext(view);
    }
  });
});
els.sideSearch.addEventListener('click', openPalette);
els.btnMenu.addEventListener('click', () => els.sidebar.classList.toggle('open'));
document.addEventListener('click', (e) => {
  if (!els.moreMenu.hidden && !e.target.closest('.more-wrap')) els.moreMenu.hidden = true;
});

$('more-reset').addEventListener('click', () => { cloud.resetView(); els.moreMenu.hidden = true; });
$('more-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), live: data.live, topics: data.topics, memories: data.memories }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'nebula-brain.json';
  a.click();
  URL.revokeObjectURL(a.href);
  els.moreMenu.hidden = true;
});
$('more-demo').addEventListener('click', () => { location.search = '?demo=1'; });
$('more-live').addEventListener('click', () => { location.href = location.pathname; });

/* minimap: downscaled constellation overview in the sidebar */
function drawMinimap() {
  const cvs = els.minimap;
  if (!cvs || !cloud.w) return;
  const ctx = cvs.getContext('2d');
  const W = cvs.width, H = cvs.height;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const mix = cloud.layoutMix || 0;
  const smooth = mix * mix * (3 - 2 * mix);
  const step = Math.max(1, Math.ceil(cloud.ambient.length / 2600));
  for (let i = 0; i < cloud.ambient.length; i += step) {
    const p = cloud.ambient[i];
    const d = cloud.ambientDisplayNorm(p);
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = `hsl(${p.hue.toFixed(0)} ${p.sat.toFixed(0)}% ${p.lig.toFixed(0)}%)`;
    ctx.fillRect(d.x * W, d.y * H, 2, 2);
  }
  for (const p of cloud.points) {
    const d = cloud.displayNorm(p);
    ctx.globalAlpha = 1;
    ctx.fillStyle = `hsl(${p.memory.topic.hue} 88% 64%)`;
    ctx.fillRect(d.x * W - 2, d.y * H - 2, 4, 4);
    ctx.fillStyle = '#fff';
    ctx.fillRect(d.x * W - 1, d.y * H - 1, 2, 2);
  }
  ctx.globalAlpha = 1;
}
let minimapBucket = -1;
function maybeDrawMinimap() {
  const b = Math.round((cloud.layoutMix || 0) * 20);
  if (b !== minimapBucket) { minimapBucket = b; drawMinimap(); }
}

/* ── table builder (context column) + palette ──────────────── */
function formBoundsForContext() {
  const W = innerWidth, H = innerHeight;
  return {
    // left gutter leaves room for row captions beside the sidebar
    x0: W > 860 ? Math.min(304 / W, 0.42) : 0.24,
    x1: W > 860 ? Math.max(0.45, (W - 424) / W) : 0.94,
    y0: 0.13,
    y1: Math.max(0.62, 1 - 185 / H),
  };
}
function buildTableBuilder() {
  const host = $('table-builder');
  if (!host) return;
  const cur = cloud.viewMode === 'form' ? cloud.modeTo : null;
  host.innerHTML = `
    <div class="ctx-head">Form</div>
    <div class="form-grid">${FORM_MODES.map((f) => `<button data-form="${f}" class="${cur === f ? 'active' : ''}">${FORM_LABELS[f]}</button>`).join('')}</div>
    <div class="ctx-head">Axes</div>
    <label class="ctx-field">Across
      <select id="ax-x"><option value="folder">Folder</option><option value="time">Time</option></select>
    </label>
    <label class="ctx-field">Down
      <select id="ax-y"><option value="folder">Folder</option><option value="time">Time</option></select>
    </label>
    <div class="ctx-head">Options</div>
    <label class="ctx-check"><input type="checkbox" id="opt-counts" ${cloud.countsMode ? 'checked' : ''}> Scale by count</label>
    <label class="ctx-check"><input type="checkbox" id="opt-links" ${cloud.showLinks ? 'checked' : ''}> Links</label>
    <p class="ctx-sub" style="margin-top:18px">The same record, six ways of seeing it. Pick a form and every point morphs into place. Brain in the sidebar returns to mindsight.</p>
    <div class="ctx-head">Reading</div>
    <p class="ctx-sub" id="tbl-reading-sub" style="margin-bottom:8px"></p>
    <div class="ctx-list" id="tbl-reading"></div>`;

  const axX = $('ax-x'), axY = $('ax-y');
  axX.value = cloud.axes.x;
  axY.value = cloud.axes.y;
  host.querySelectorAll('[data-form]').forEach((b) => {
    b.addEventListener('click', () => {
      cloud.setForm(b.dataset.form);
      host.querySelectorAll('[data-form]').forEach((x) => x.classList.toggle('active', x === b));
    });
  });
  axX.addEventListener('change', () => cloud.setAxes(axX.value, axY.value));
  axY.addEventListener('change', () => cloud.setAxes(axX.value, axY.value));
  $('opt-counts').addEventListener('change', (e) => cloud.setCountsMode(e.target.checked));
  $('opt-links').addEventListener('change', (e) => cloud.setLinks(e.target.checked));
  updateTableReading();
}

/* reading column: entries currently in view (period × filter × lighting) */
function updateTableReading() {
  const host = $('tbl-reading');
  if (!host) return;
  const sub = $('tbl-reading-sub');
  const hot = cloud.hotIds;
  const items = data.memories
    .filter((m) => {
      const pt = cloud.points.find((p) => p.memory.id === m.id);
      if (!pt || !cloud.isInPeriod(pt)) return false;
      if (hot && !hot.has(m.id)) return false;
      if (cloud.topicFilter && m.topicId !== cloud.topicFilter) return false;
      return true;
    })
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (sub) sub.textContent = `${items.length} ${items.length === 1 ? 'entry' : 'entries'} in view — click to open.`;
  host.innerHTML = items.slice(0, 40).map((m) => `
    <button class="ctx-item" data-mem-id="${m.id}">
      <span class="ctx-item-topic" style="color:hsl(${m.topic.hue} 88% 72%)">${escapeHtml(m.topic.name)}</span>
      <span class="ctx-item-text">${escapeHtml(truncate(m.content, 130))}</span>
      <span class="ctx-item-meta">${fmtDate(m.created_at)} · ${escapeHtml(m.source)}</span>
    </button>`).join('') || '<p class="ctx-sub">Nothing in this slice of time.</p>';
}

/* form axis labels (grid/stream/nodes/lines captions) */
function updateFormLabels() {
  const host = els.formLabels;
  if (!host) return;
  if (cloud.viewMode !== 'form') {
    if (host.dataset.on) { host.innerHTML = ''; host.dataset.on = ''; }
    return;
  }
  host.dataset.on = '1';
  const fb = cloud.formBounds, W = innerWidth, H = innerHeight;
  const x0 = fb.x0 * W, x1 = fb.x1 * W, y0 = fb.y0 * H, y1 = fb.y1 * H;
  const mode = cloud.modeTo;
  const meta = cloud._formMeta;
  if (!meta) return;
  const nameByGroup = {};
  for (const [tid, idx] of cloud.groupByTopic) nameByGroup[idx] = data.topics.find((t) => t.id === tid)?.name || '';
  const G = meta.groups.length;
  const items = [];

  if (mode === 'grid') {
    if (cloud.axes.x === 'folder') {
      meta.groups.forEach((g, i) => items.push({ text: nameByGroup[g.id] || '', x: x0 + (x1 - x0) * (i + 0.5) / Math.max(G, 1), y: y0 - 24, align: 'center' }));
      items.push({ text: 'Time ↓', x: x0, y: y1 + 10, align: 'left', cls: 'axis-title' });
    } else {
      items.push({ text: fmtPeriodDate(cloud.span().min), x: x0, y: y1 + 10, align: 'left' });
      items.push({ text: fmtPeriodDate(cloud.span().max), x: x1, y: y1 + 10, align: 'right' });
      items.push({ text: 'Time →', x: (x0 + x1) / 2, y: y1 + 30, align: 'center', cls: 'axis-title' });
    }
  } else if (mode === 'stream') {
    if (cloud.axes.y === 'folder') {
      let y = y0;
      meta.groups.forEach((g) => {
        const bh = (y1 - y0) * (cloud.countsMode ? g.share : 1 / Math.max(G, 1));
        items.push({ text: nameByGroup[g.id] || '', x: x0 - 10, y: y + bh / 2, align: 'right' });
        y += bh;
      });
      items.push({ text: 'Time →', x: (x0 + x1) / 2, y: y1 + 12, align: 'center', cls: 'axis-title' });
    } else {
      let x = x0;
      meta.groups.forEach((g) => {
        const bw = (x1 - x0) * (cloud.countsMode ? g.share : 1 / Math.max(G, 1));
        items.push({ text: nameByGroup[g.id] || '', x: x + bw / 2, y: y0 - 22, align: 'center' });
        x += bw;
      });
    }
  } else if (mode === 'nodes') {
    meta.groups.forEach((g, i) => {
      const cxN = G === 1 ? (fb.x0 + fb.x1) / 2 : (fb.x0 + 0.06) + (i / (G - 1)) * ((fb.x1 - 0.06) - (fb.x0 + 0.06));
      items.push({ text: nameByGroup[g.id] || '', x: cxN * W, y: y1 + 12, align: 'center' });
    });
  } else if (mode === 'lines') {
    meta.groups.forEach((g, i) => {
      const laneY = y0 + (i + 0.5) * (y1 - y0) / Math.max(G, 1);
      items.push({ text: nameByGroup[g.id] || '', x: x0 - 10, y: laneY, align: 'right' });
    });
    items.push({ text: 'Time →', x: (x0 + x1) / 2, y: y1 + 12, align: 'center', cls: 'axis-title' });
  }

  while (host.children.length < items.length) {
    const d = document.createElement('div');
    d.className = 'form-axis-label';
    host.appendChild(d);
  }
  items.forEach((it, i) => {
    const el = host.children[i];
    el.className = 'form-axis-label' + (it.cls ? ' ' + it.cls : '');
    if (el.textContent !== it.text) el.textContent = it.text;
    const shift = it.align === 'center' ? ' translateX(-50%)' : it.align === 'right' ? ' translateX(-100%)' : '';
    el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)${shift}`;
    el.style.display = '';
  });
  for (let i = items.length; i < host.children.length; i++) host.children[i].style.display = 'none';
}

if (els.paletteSelect) {
  els.paletteSelect.addEventListener('change', () => setPalette(els.paletteSelect.value));
}

/* ── talk-to-it pane ────────────────────────────────────────── */
function talkBubble(text, who) {
  const d = document.createElement('div');
  d.className = 'msg ' + (who || 'ai');
  d.textContent = text;
  els.talkMsgs.appendChild(d);
  els.talkPanel.scrollTop = els.talkPanel.scrollHeight;
  return d;
}

function talkAi(text, chipText, citations) {
  const wrap = document.createElement('div');
  wrap.className = 'msg ai';
  if (chipText) {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.textContent = chipText;
    wrap.appendChild(chip);
  }
  const p = document.createElement('div');
  p.textContent = text;
  wrap.appendChild(p);
  if (citations && citations.length) {
    const box = document.createElement('div');
    box.className = 'talk-cites';
    citations.slice(0, 6).forEach((m, i) => {
      const b = document.createElement('button');
      b.className = 'cite-row';
      b.dataset.memId = m.id;
      b.innerHTML = `<span class="cite-n">[${i + 1}]</span><span class="cite-topic">${escapeHtml(m.topic?.name || '')}</span><span>${escapeHtml(truncate(m.content, 110))}</span>`;
      box.appendChild(b);
    });
    wrap.appendChild(box);
  }
  els.talkMsgs.appendChild(wrap);
  els.talkPanel.scrollTop = els.talkPanel.scrollHeight;
}

function openTalk() {
  els.panel.hidden = true;
  els.contextPanel.hidden = true;
  els.talkPanel.hidden = false;
  if (!els.talkMsgs.children.length) {
    talkAi('Tell me what to show — “show my studies from December”, “table of projects by month”, or ask me anything about your record.', null);
  }
  requestAnimationFrame(() => els.talkInput.focus());
}
function closeTalk() { els.talkPanel.hidden = true; }

els.btnTalk.addEventListener('click', () => { els.talkPanel.hidden ? openTalk() : closeTalk(); });
$('talk-close').addEventListener('click', closeTalk);
els.talkClearLight.addEventListener('click', () => {
  cloud.setHotIds(null);
  els.talkClearLight.hidden = true;
});
els.talkMsgs.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mem-id]');
  if (b) { openMemoryById(b.dataset.memId); cloud.focusMemory(b.dataset.memId); }
});

const MONTH_NAMES = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };

function parsePeriod(q) {
  const years = [...new Set(data.memories.map((m) => new Date(m.created_at).getFullYear()).filter((y) => !isNaN(y)))];
  const maxY = years.length ? Math.max(...years) : new Date().getFullYear();
  let m;
  if (/last spring/.test(q)) return { range: [msToNorm(new Date(maxY, 2, 1).getTime()), msToNorm(new Date(maxY, 4, 31, 23, 59).getTime())], label: `last spring ${maxY}` };
  for (const [name, mo] of Object.entries(MONTH_NAMES)) {
    if (q.includes(name)) return { range: [msToNorm(new Date(maxY, mo, 1).getTime()), msToNorm(new Date(maxY, mo + 1, 0, 23, 59).getTime())], label: `${name[0].toUpperCase()}${name.slice(1)} ${maxY}` };
  }
  if ((m = q.match(/\b(19|20)\d{2}\b/))) {
    const y = parseInt(m[0], 10);
    return { range: [msToNorm(new Date(y, 0, 1).getTime()), msToNorm(new Date(y, 11, 31, 23, 59).getTime())], label: `${y}` };
  }
  if (/this year/.test(q)) return { range: [msToNorm(new Date(maxY, 0, 1).getTime()), msToNorm(new Date(maxY, 11, 31, 23, 59).getTime())], label: `${maxY}` };
  return null;
}

async function sendTalk(raw) {
  const q = raw.trim();
  if (!q) return;
  talkBubble(q, 'user');
  setStatus('ASKING YOUR RECORD…');
  const low = q.toLowerCase();
  try {
    if (/^(hi|hey|hello)\b/.test(low)) {
      talkAi('Hello. Your brain is right there — ask me for anything in it, or tell me what to show.', null);
    } else if (/\btable\b/.test(low)) {
      const formMatch = FORM_MODES.find((f) => low.includes(f));
      openContext('tables');
      els.talkPanel.hidden = false;
      if (formMatch) cloud.setForm(formMatch);
      if (/by month|by time/.test(low)) cloud.setAxes('folder', 'time');
      else if (/by folder/.test(low)) cloud.setAxes('time', 'folder');
      talkAi(`Showing your record as a ${formMatch ? FORM_LABELS[formMatch].toLowerCase() : 'table'}${/by month/.test(low) ? ' — folders across, time down' : ''}. Same points, new shape; use the form buttons to morph between all six.`, 'Table builder open');
    } else if (/^(show|light|find)\b|show me|everything about/.test(low)) {
      const matched = askLocal(data.memories, q, 500).citations;
      const per = parsePeriod(low);
      if (per) applyPeriod(per.range[0], per.range[1]);
      if (matched.length) {
        cloud.setHotIds(new Set(matched.map((m) => m.id)));
        els.talkClearLight.hidden = false;
        const topics = [...new Set(matched.map((m) => m.topic.name))];
        talkAi(
          `Here it is. ${matched.length} ${matched.length === 1 ? 'entry' : 'entries'} lit${per ? ` from ${per.label}` : ''} — click any of them below, or click the point itself.`,
          `Showing ${topics.join(', ')}${per ? ', ' + per.label : ''} in nebulaatlas`,
          matched
        );
      } else {
        talkAi('Nothing in your record matches that yet. Add a note with ＋ Entry and it will be here.', null);
      }
    } else if (/tag my record|bring my notes up to date|make my folders|bring in my notes|review/.test(low)) {
      openContext('review');
      els.talkPanel.hidden = false;
      talkAi('Here is your review queue — entries that are untagged or unfiled. Auto-tag adds folder-derived tags beside your words; nothing of yours is rewritten.', 'Review open');
    } else if (/^(undo|never mind|oops)\b/.test(low)) {
      if (undoLastMutation()) {
        talkAi('Undone. The last agent change is reversed — your words were never touched.', null);
        if (!els.contextPanel.hidden) openContext('review');
      } else {
        talkAi('Nothing to undo right now.', null);
      }
    } else if (/^(reset|clear)\b/.test(low)) {
      cloud.setHotIds(null);
      els.talkClearLight.hidden = true;
      cloud.setTopicFilter(null);
      renderLegend();
      applyPeriod(0, 1);
      cloud.resetView();
      talkAi('Cleared. Back to the whole brain.', null);
    } else {
      const { text, citations } = await askRecord(q);
      talkAi(text, citations.length ? `Answered from ${citations.length} ${citations.length === 1 ? 'entry' : 'entries'}` : null, citations);
      if (citations.length) {
        cloud.setHotIds(new Set(citations.map((c) => c.id)));
        els.talkClearLight.hidden = false;
      }
    }
  } finally {
    setStatus(data.live ? 'SECOND-BRAIN LINKED' : 'NO AI RUNNING NOW');
  }
}

$('talk-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = els.talkInput.value;
  els.talkInput.value = '';
  sendTalk(v);
});

/* ── agent mutations + one-word undo ────────────────────────── */
const mutations = [];
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const isRealId = (id) => data.live && !String(id).startsWith('local-') && !/^d\d+$/.test(String(id));

function patchTags(m) {
  if (!isRealId(m.id)) return;
  fetch(`${data.api}/memories/${m.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tags: m.tags }),
  }).catch(() => {});
}

function pushTagMutation(m, tag) {
  mutations.push({ type: 'tag', memId: m.id, tag });
}

function undoLastMutation() {
  const mu = mutations.pop();
  if (!mu) return false;
  const m = data.memories.find((x) => x.id === mu.memId);
  if (m && mu.type === 'tag') {
    m.tags = m.tags.filter((t) => t !== mu.tag);
    patchTags(m);
    renderLegend();
  }
  return true;
}

/* ── tagging runs: sample, propose, approve, apply ──────────── */
const TAG_STOP = new Set(['about', 'after', 'again', 'being', 'every', 'first', 'great', 'their', 'there', 'these', 'thing', 'think', 'those', 'under', 'very', 'what', 'when', 'which', 'while', 'would', 'yours', 'should', 'could']);
let tagProposals = [];

function proposeTags(m) {
  const tags = [slugify(m.topic.name)];
  const freq = new Map();
  for (const w of (m.content.toLowerCase().match(/[a-z][a-z\-]{4,}/g) || [])) {
    if (TAG_STOP.has(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w]) => w);
  for (const t of top) if (!tags.includes(t)) tags.push(t);
  return tags.filter((t) => t && !m.tags.includes(t));
}

function runTagProposal() {
  const sel = $('tag-sample');
  const n = sel && sel.value === 'all' ? Infinity : parseInt(sel?.value || '5', 10);
  const untagged = data.memories.filter((m) => !m.tags.length || m.topicId === '__none__');
  const sample = untagged.slice(0, n === Infinity ? untagged.length : n);
  tagProposals = sample.map((m) => ({ id: m.id, tags: proposeTags(m) }));

  const host = $('tag-proposals');
  const result = $('tag-run-result');
  if (!host) return;
  if (!sample.length) {
    host.innerHTML = '';
    if (result) result.textContent = 'Nothing untagged to propose for — inbox is clean.';
    return;
  }
  host.innerHTML = tagProposals.map((p, i) => {
    const m = data.memories.find((x) => x.id === p.id);
    return `<label class="proposal-row">
      <input type="checkbox" data-proposal="${i}" checked>
      <span><span class="p-tags">${p.tags.map((t) => '#' + escapeHtml(t)).join(' ')}</span><br>${escapeHtml(truncate(m.content, 110))}</span>
    </label>`;
  }).join('') + '<p style="margin-top:12px"><button class="btn solid" id="tag-apply">Apply approved tags</button></p>';
  if (result) result.textContent = `${sample.length} sampled · ${tagProposals.reduce((a, p) => a + p.tags.length, 0)} proposed tags. Uncheck anything wrong — your corrections set the accuracy.`;
}

function applyTagProposals() {
  const boxes = document.querySelectorAll('#tag-proposals input[data-proposal]');
  let appliedTags = 0;
  let touched = 0;
  boxes.forEach((box) => {
    if (!box.checked) return;
    const p = tagProposals[parseInt(box.dataset.proposal, 10)];
    const m = p && data.memories.find((x) => x.id === p.id);
    if (!m) return;
    let changed = false;
    for (const t of p.tags) {
      if (!m.tags.includes(t)) { pushTagMutation(m, t); m.tags.push(t); appliedTags++; changed = true; }
    }
    if (changed) { touched++; patchTags(m); }
  });
  const proposed = tagProposals.reduce((a, p) => a + p.tags.length, 0);
  const host = $('tag-proposals');
  const result = $('tag-run-result');
  if (host) host.innerHTML = '';
  if (result) {
    const acc = proposed ? Math.round((appliedTags / proposed) * 100) : 100;
    result.textContent = `Applied ${appliedTags} tags to ${touched} entries · accuracy ${acc}% against your judgement · coverage now ${data.memories.filter((m) => m.tags.length).length}/${data.memories.length}. Undo is one word away.`;
  }
  tagProposals = [];
  renderLegend();
  const undoBtn = $('review-undo');
  if (undoBtn) undoBtn.hidden = false;
}

/* ── spaces: named views (topic set + period), localStorage ─── */
let spaces = [];
try { spaces = JSON.parse(localStorage.getItem('sb_spaces') || '[]'); } catch { spaces = []; }
let activeSpaceId = null;

function saveSpaces() {
  try { localStorage.setItem('sb_spaces', JSON.stringify(spaces)); } catch { /* private mode */ }
}

function renderSpaces() {
  const list = els.spacesList;
  if (!list) return;
  list.innerHTML = '';
  if (!spaces.length) {
    list.innerHTML = '<p class="ctx-sub" style="margin:0">None yet — frame a view, name it, save it.</p>';
    return;
  }
  for (const s of spaces) {
    const row = document.createElement('div');
    row.className = 'space-item';
    const b = document.createElement('button');
    b.className = 'space-name' + (activeSpaceId === s.id ? ' active' : '');
    b.textContent = s.name;
    b.addEventListener('click', () => applySpace(s));
    const del = document.createElement('button');
    del.className = 'space-del';
    del.textContent = '✕';
    del.title = 'Delete space';
    del.addEventListener('click', () => {
      spaces = spaces.filter((x) => x.id !== s.id);
      if (activeSpaceId === s.id) activeSpaceId = null;
      saveSpaces();
      renderSpaces();
    });
    row.appendChild(b);
    row.appendChild(del);
    list.appendChild(row);
  }
}

function applySpace(s) {
  activeSpaceId = s.id;
  applyPeriod(s.period.min, s.period.max);
  if (s.topicIds.length === 1) {
    cloud.setTopicFilter(s.topicIds[0]);
    cloud.setHotIds(null);
  } else {
    cloud.setTopicFilter(null);
    cloud.setHotIds(new Set(data.memories.filter((m) => s.topicIds.includes(m.topicId)).map((m) => m.id)));
  }
  renderLegend();
  renderSpaces();
}

els.spaceSave.addEventListener('click', () => {
  const name = els.spaceName.value.trim();
  if (!name) { els.spaceName.focus(); return; }
  const topicIds = cloud.topicFilter
    ? [cloud.topicFilter]
    : [...new Set(data.memories.map((m) => m.topicId).filter((t) => t !== '__none__'))];
  const s = { id: 'sp' + Date.now().toString(36), name, topicIds, period: { ...period } };
  spaces.push(s);
  activeSpaceId = s.id;
  saveSpaces();
  els.spaceName.value = '';
  renderSpaces();
});

/* ── write view: [[link]] suggestions + save ────────────────── */
function updateWriteSuggestions(ta) {
  const host = $('write-suggest');
  if (!host) return;
  const upto = ta.value.slice(0, ta.selectionStart);
  const dbl = upto.lastIndexOf('[[');
  const open = dbl >= 0 ? dbl : upto.lastIndexOf('[');
  const frag = open >= 0 ? upto.slice(open).replace(/^\[+/, '').toLowerCase() : null;
  if (frag === null || upto.slice(open).includes(']]')) { host.innerHTML = ''; return; }
  const pool = [
    ...data.topics.filter((t) => t.id !== '__none__').map((t) => t.name),
    ...data.memories.slice(0, 30).map((m) => m.content.split(/\s+/).slice(0, 3).join(' ')),
  ];
  const seen = new Set();
  const hits = pool.filter((n) => n && !seen.has(n) && seen.add(n) && n.toLowerCase().includes(frag)).slice(0, 6);
  host.innerHTML = hits.map((n) => `<button type="button" data-write-chip="${escapeHtml(n)}">[[${escapeHtml(n)}]]</button>`).join('');
}

function insertWriteLink(name) {
  const ta = $('write-text');
  if (!ta) return;
  const upto = ta.value.slice(0, ta.selectionStart);
  const dbl = upto.lastIndexOf('[[');
  const open = dbl >= 0 ? dbl : upto.lastIndexOf('[');
  const insert = `[[${name}]] `;
  if (open >= 0 && !upto.slice(open).includes(']]')) {
    ta.value = upto.slice(0, open) + insert + ta.value.slice(ta.selectionStart);
    ta.selectionStart = ta.selectionEnd = open + insert.length;
  } else {
    ta.value += insert;
    ta.selectionStart = ta.selectionEnd = ta.value.length;
  }
  ta.focus();
  updateWriteSuggestions(ta);
}

function saveWriteNote() {
  const ta = $('write-text');
  const text = ta?.value.trim();
  if (!text) { ta?.focus(); return; }
  const tags = [...new Set([...text.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => slugify(m[1])).filter(Boolean))];
  const topic = autoTopic(text);
  const memory = {
    id: 'local-' + Date.now().toString(36),
    content: text,
    topic,
    topicId: topic.id,
    source: 'nebulaatlas-write',
    tags,
    created_at: new Date().toISOString(),
    seal: null,
    versions: null,
  };
  data.memories.push(memory);
  applyData();
  if (data.live) saveLive(data.api, memory);
  const point = cloud.points.find((p) => p.memory.id === memory.id);
  if (point) { openPanel(point); cloud.focusMemory(memory.id); }
}

/* ── import: drag-drop files + More menu ────────────────────── */
function parseImportFile(name, text) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) {
    let data;
    try { data = JSON.parse(text); } catch { return []; }
    const arr = Array.isArray(data) ? data : (data.conversations || data.chats || []);
    const out = [];
    for (const c of arr.slice(0, 200)) {
      let content = '', date = null, title = '';
      if (c.mapping) {
        const turns = [];
        for (const node of Object.values(c.mapping)) {
          const msg = node && node.message;
          if (!msg || !msg.content) continue;
          const txt = (msg.content.parts || []).filter((p) => typeof p === 'string').join('\n');
          if (!txt.trim()) continue;
          turns.push(`${msg.author?.role || 'user'}: ${txt}`);
        }
        content = turns.join('\n\n');
        title = c.title || '';
        date = c.create_time ? new Date(c.create_time * 1000).toISOString() : null;
      } else if (Array.isArray(c.chat_messages)) {
        content = c.chat_messages.map((m) => `${m.sender || 'user'}: ${m.text || ''}`).join('\n\n');
        title = c.name || c.title || '';
        date = c.created_at || null;
      } else {
        content = c.content || c.text || c.message || '';
        title = c.title || '';
        date = c.created_at || c.date || null;
      }
      content = String(content).trim();
      if (!content) continue;
      out.push({ content: content.slice(0, 20000), created_at: date, tags: title ? [slugify(title)] : [] });
    }
    if (out.length) return out;
    if (data && typeof data === 'object' && (data.content || data.text)) {
      return [{ content: String(data.content || data.text).slice(0, 20000), created_at: data.created_at || null, tags: [] }];
    }
    return [];
  }
  const t = text.trim();
  if (!t) return [];
  return [{ content: t.slice(0, 20000), created_at: null, tags: [slugify(name.replace(/\.[^.]+$/, ''))] }];
}

async function handleImportedFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return 0;
  let added = 0;
  for (const f of files) {
    try {
      const text = await f.text();
      const items = parseImportFile(f.name, text);
      for (const it of items) {
        const topic = autoTopic(it.content);
        const memory = {
          id: 'local-' + Date.now().toString(36) + '-' + added,
          content: it.content,
          topic,
          topicId: topic.id,
          source: 'import:' + f.name,
          tags: it.tags || [],
          created_at: it.created_at || new Date().toISOString(),
          seal: null,
          versions: null,
        };
        data.memories.push(memory);
        added++;
        if (data.live) saveLive(data.api, memory);
      }
    } catch (err) {
      console.warn('import failed', f.name, err);
    }
  }
  if (added) {
    applyData();
    setStatus(`IMPORTED ${added} ${added === 1 ? 'ENTRY' : 'ENTRIES'}`);
    setTimeout(() => setStatus(data.live ? 'SECOND-BRAIN LINKED' : 'NO AI RUNNING NOW'), 4000);
    openContext('notes');
  }
  return added;
}

$('more-import').addEventListener('click', () => { els.moreMenu.hidden = true; els.importInput.click(); });
els.importInput.addEventListener('change', () => {
  handleImportedFiles(els.importInput.files);
  els.importInput.value = '';
});

let dragDepth = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; document.body.classList.add('dragging-files'); });
addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging-files'); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging-files');
  if (e.dataTransfer?.files?.length) handleImportedFiles(e.dataTransfer.files);
});

/* ── chrome: themes, settings, share, CTA, toast ────────────── */
const THEMES = {
  noir: { rgb: [0, 0, 0], meta: '#000000' },
  graphite: { rgb: [10, 11, 13], meta: '#0a0b0d' },
  umber: { rgb: [12, 9, 7], meta: '#0c0907' },
};

function applyTheme(name, persist = true) {
  if (!THEMES[name]) name = 'noir';
  document.body.dataset.theme = name;
  cloud.setTheme(THEMES[name].rgb);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEMES[name].meta);
  document.querySelectorAll('#theme-grid [data-theme]').forEach((b) => {
    const on = b.dataset.theme === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  if (persist) storeSet('nebula_theme', name);
}

function setPalette(name) {
  if (!['rainbow', 'mono', 'ocean', 'lava'].includes(name)) return;
  cloud.setPalette(name);
  if (els.paletteSelect) els.paletteSelect.value = name;
  if (els.settingsPalette) els.settingsPalette.value = name;
}

function setMotion(on, persist = true) {
  cloud.setMotion(on);
  if (els.settingsMotion) els.settingsMotion.checked = on;
  if (persist) storeSet('nebula_motion', on ? '1' : '0');
}

function openSettings() {
  els.settingsPalette.value = cloud.palette;
  els.settingsMotion.checked = !cloud.instant;
  els.settingsModal.hidden = false;
}
function closeSettings() { els.settingsModal.hidden = true; }

/* shareable view state: palette, folder, period, form */
function viewLink() {
  const q = new URLSearchParams();
  if (new URLSearchParams(location.search).has('demo')) q.set('demo', '1');
  if (cloud.palette && cloud.palette !== 'rainbow') q.set('palette', cloud.palette);
  if (cloud.topicFilter) q.set('topic', cloud.topicFilter);
  if (!isFullPeriod()) {
    q.set('from', period.min.toFixed(4));
    q.set('to', period.max.toFixed(4));
  }
  if (cloud.viewMode === 'form') q.set('form', cloud.modeTo);
  const u = new URL(location.href);
  u.search = q.toString();
  u.hash = '';
  return u.toString();
}

function applyShareState() {
  const q = new URLSearchParams(location.search);
  const pal = q.get('palette');
  if (pal) setPalette(pal);
  const topic = q.get('topic');
  if (topic && data.topics.some((t) => t.id === topic)) {
    cloud.setTopicFilter(topic);
    activeSpaceId = null;
    renderLegend();
    renderSpaces();
  }
  const from = parseFloat(q.get('from') || '');
  const to = parseFloat(q.get('to') || '');
  if (Number.isFinite(from) && Number.isFinite(to) && !(from <= 0.001 && to >= 0.999)) {
    applyPeriod(Math.max(0, Math.min(1, from)), Math.max(0, Math.min(1, to)));
  }
  const form = q.get('form');
  if (form && FORM_MODES.includes(form)) {
    openContext('tables');
    cloud.setForm(form);
    buildTableBuilder();
  }
}

let toastTimer = null;
function toast(text, ms = 2400) {
  els.toast.textContent = text;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to execCommand */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

async function shareView() {
  const link = viewLink();
  try { history.replaceState(null, '', link); } catch { /* file:// */ }
  const copied = await copyText(link);
  toast(copied ? 'Link to this view copied' : 'Link is in the address bar — copy it there');
}

function reviewCount() {
  return data.memories.filter((m) => !m.tags.length || m.topicId === '__none__').length;
}

function updateReviewBadge() {
  const n = reviewCount();
  els.activityBadge.hidden = !n;
  els.btnActivity.title = n ? `Review queue · ${n} untagged` : 'Review queue';
  els.btnActivity.setAttribute('aria-label', els.btnActivity.title);
}

function updateCta() {
  const n = reviewCount();
  if (n) {
    els.cta.dataset.action = 'review';
    els.ctaLabel.textContent = `Begin tagging · ${n}`;
  } else {
    els.cta.dataset.action = 'talk';
    els.ctaLabel.textContent = 'Talk to your AI';
  }
  els.cta.hidden = false;
}

els.btnActivity.addEventListener('click', () => openContext('review'));
$('btn-share').addEventListener('click', shareView);
$('more-share').addEventListener('click', () => { els.moreMenu.hidden = true; shareView(); });
$('btn-settings').addEventListener('click', openSettings);
$('more-settings').addEventListener('click', () => { els.moreMenu.hidden = true; openSettings(); });
$('settings-close').addEventListener('click', closeSettings);
els.settingsModal.addEventListener('click', (e) => { if (e.target === els.settingsModal) closeSettings(); });
document.querySelectorAll('#theme-grid [data-theme]').forEach((b) => {
  b.addEventListener('click', () => applyTheme(b.dataset.theme));
});
els.settingsPalette.addEventListener('change', () => setPalette(els.settingsPalette.value));
els.settingsMotion.addEventListener('change', () => setMotion(els.settingsMotion.checked));
els.cta.addEventListener('click', () => {
  if (els.cta.dataset.action === 'review') openContext('review');
  else openTalk();
});

/* restore saved chrome + motion (fall back to OS reduced-motion) */
applyTheme(storeGet('nebula_theme') || 'noir', false);
{
  const savedMotion = storeGet('nebula_motion');
  setMotion(savedMotion === null ? !profile.instant : savedMotion === '1', false);
}

/* ── resize ─────────────────────────────────────────────────── */
let resizeTimer = null;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    cloud.resize();
    drawActivity();
    drawMinimap();
    minimapBucket = -1;
    if (cloud.viewMode === 'form') cloud.setFormBounds(formBoundsForContext());
  }, 180);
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
    period: () => ({ ...period }),
    span: () => cloud.span(),
  }),
  importFiles: (files) => handleImportedFiles(files),
  mutations: () => mutations.length,
};
console.info(
  '%c NEBULA ATLAS %c your brain is live — tune js/config.js, ⌘K to search ',
  'background:#fff;color:#000;padding:3px 8px;border-radius:4px 0 0 4px;font-weight:700',
  'background:#1a1a1a;color:#ccc;padding:3px 8px;border-radius:0 4px 4px 0'
);
