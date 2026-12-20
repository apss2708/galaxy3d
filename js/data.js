/* ==========================================================================
   data.js — where the points come from.
   Tries the live second-brain backend first; falls back to demo entries so
   the page always works standalone.
   ========================================================================== */

import { CONFIG } from './config.js';

/* Demo entries (placeholder text) used when no backend is reachable. */
export const DEMO = {
  topics: [
    { id: 't-personality', name: 'Personality', color: '#ff4d6d' },
    { id: 't-studies', name: 'Studies', color: '#ffa02e' },
    { id: 't-projects', name: 'Projects', color: '#ffd60a' },
    { id: 't-internships', name: 'Internships', color: '#3ddc84' },
    { id: 't-research', name: 'AI Research', color: '#40c4ff' },
    { id: 't-archive', name: 'Archive', color: '#b388ff' },
  ],
  memories: [
    { id: 'd1', topic_id: 't-personality', source: 'manual', tags: ['identity'], created_at: '2026-12-01T09:00:00Z', content: 'Building a second brain so every AI assistant I use already knows who I am — no re-explaining myself every chat.' },
    { id: 'd2', topic_id: 't-personality', source: 'manual', tags: ['style'], created_at: '2026-12-03T22:14:00Z', content: 'Prefer direct answers over long explanations. Short first, detail on request.' },
    { id: 'd3', topic_id: 't-personality', source: 'manual', tags: ['habits'], created_at: '2026-12-05T23:40:00Z', content: 'Night owl. Best deep work happens after 11pm with headphones on.' },
    { id: 'd4', topic_id: 't-studies', source: 'studies', tags: ['nlp', 'transformers'], created_at: '2026-12-06T06:50:00Z', content: 'Transformers use self-attention to weigh input tokens differently.' },
    { id: 'd5', topic_id: 't-studies', source: 'studies', tags: ['llm'], created_at: '2026-12-06T06:50:00Z', content: 'Fine-tuning adapts a pretrained model to a specific task.' },
    { id: 'd6', topic_id: 't-studies', source: 'notes', tags: ['maths'], created_at: '2026-12-08T10:05:00Z', content: 'Linear algebra revision: eigenvectors, eigenvalues, and why A·v = λ·v keeps showing up everywhere.' },
    { id: 'd7', topic_id: 't-projects', source: 'manual', tags: ['galaxy-ui'], created_at: '2026-12-10T18:22:00Z', content: 'Ship the galaxy UI this weekend: planets for topics, stars for memories, drag to rearrange.' },
    { id: 'd8', topic_id: 't-projects', source: 'manual', tags: ['ops'], created_at: '2026-12-11T08:30:00Z', content: 'Automate a weekly backup of the brain and keep the last four copies.' },
    { id: 'd9', topic_id: 't-projects', source: 'chatgpt', tags: ['mcp'], created_at: '2026-12-12T21:10:00Z', content: 'Connect Claude over MCP so it can read the same record as the web UI.' },
    { id: 'd10', topic_id: 't-internships', source: 'manual', tags: ['applications'], created_at: '2026-12-13T11:00:00Z', content: 'Application tracker: three roles shortlisted, two deadlines this week.' },
    { id: 'd11', topic_id: 't-internships', source: 'notes', tags: ['interview'], created_at: '2026-12-14T19:45:00Z', content: 'Mock interview prep — STAR stories for the galaxy project and the RAG experiment.' },
    { id: 'd12', topic_id: 't-research', source: 'studies', tags: ['rag'], created_at: '2026-12-15T14:20:00Z', content: 'RAG notes: chunking strategy matters more than the embedding model for small corpora.' },
    { id: 'd13', topic_id: 't-research', source: 'studies', tags: ['agents'], created_at: '2026-12-16T16:05:00Z', content: 'Agents that file entries automatically need a review queue, or the map quietly rots.' },
    { id: 'd14', topic_id: 't-archive', source: 'notes', tags: ['old'], created_at: '2026-11-20T12:00:00Z', content: 'Old portfolio ideas, parked for later — revisit when the backend migrates to Postgres.' },
    { id: 'd15', topic_id: 't-archive', source: 'chatgpt', tags: ['old'], created_at: '2026-11-28T12:00:00Z', content: 'First sketch of the memory API: add, search, link. Remember when search was just grep?' },
  ],
};

const topicHue = (i) => CONFIG.topicHues[i % CONFIG.topicHues.length];

/**
 * Neighbour-distinct hue assignment (checklist B).
 * Groups are laid out on a near-square grid (brain.js cluster ring), and the
 * group order is each topic's first appearance in the record. Greedy colour
 * the grid graph from the tuned topic palette so adjacent groups never share
 * a similar hue.
 */
function assignTopicHues(topics, memories) {
  const n = topics.length;
  if (!n) return [];
  const idx = new Map(topics.map((t, i) => [t.id, i]));
  // layout order = first appearance in the record (matches groupByTopic)
  const order = [];
  const seen = new Set();
  for (const m of memories) {
    if (idx.has(m.topic_id) && !seen.has(m.topic_id)) { seen.add(m.topic_id); order.push(idx.get(m.topic_id)); }
  }
  for (let i = 0; i < n; i++) if (!seen.has(topics[i].id)) order.push(i);
  const slot = new Array(n); // topic index -> layout position
  order.forEach((ti, pos) => { slot[ti] = pos; });

  const cols = Math.ceil(Math.sqrt(n));
  const adj = Array.from({ length: n }, () => new Set());
  const link = (a, b) => { adj[a].add(b); adj[b].add(a); };
  for (let pos = 0; pos < n; pos++) {
    const r = Math.floor(pos / cols), c = pos % cols;
    if (c + 1 < cols && pos + 1 < n) link(pos, pos + 1);
    if (pos + cols < n) link(pos, pos + cols);
  }

  const palette = CONFIG.topicHues;
  const dist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  const assigned = new Array(n).fill(null);
  const used = new Set();
  // most-constrained-first
  const visit = [...Array(n).keys()].sort((a, b) => adj[b].size - adj[a].size);
  for (const pos of visit) {
    let best = null, bestScore = -1;
    for (const h of palette) {
      if (used.has(h)) continue;
      let minD = 180;
      for (const nb of adj[pos]) if (assigned[nb] !== null) minD = Math.min(minD, dist(h, assigned[nb]));
      if (minD > bestScore) { bestScore = minD; best = h; }
    }
    if (best === null) best = (palette[0] + pos * 137.508) % 360; // palette exhausted
    assigned[pos] = best;
    used.add(best);
  }

  const hues = new Array(n);
  for (let ti = 0; ti < n; ti++) hues[ti] = assigned[slot[ti]];
  return hues;
}

function normalise(topics, memories) {
  const byId = new Map();
  const raw = memories.map((m) => ({ id: m.id, topic_id: m.topic_id }));
  const hues = assignTopicHues(topics, raw);
  const normTopics = topics.map((t, i) => {
    const hue = hues[i] ?? topicHue(i);
    const topic = {
      id: t.id,
      name: t.name || 'General',
      hue,
      color: t.color || `hsl(${hue} 85% 64%)`,
    };
    byId.set(t.id, topic);
    return topic;
  });
  if (!byId.has('__none__')) {
    const fallback = { id: '__none__', name: 'Unfiled', hue: 0, color: '#9aa3c7' };
    fallback.hue = (hues[hues.length - 1] ?? 0) + 60;
    byId.set('__none__', fallback);
    normTopics.push(fallback);
  }
  const normMemories = memories.map((m) => ({
    id: m.id,
    content: m.content || '',
    topic: byId.get(m.topic_id) || byId.get('__none__'),
    topicId: m.topic_id || '__none__',
    source: m.source || 'manual',
    tags: Array.isArray(m.tags) ? m.tags : [],
    created_at: m.created_at || new Date().toISOString(),
    seal: (m.metadata && m.metadata.seal) || null,
    versions: (m.metadata && Array.isArray(m.metadata.versions)) ? m.metadata.versions : null,
  }));
  return { topics: normTopics, memories: normMemories };
}

async function fetchJSON(url, ms = 1600) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(url + ' → ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Load live data from the second-brain backend when reachable.
 * Returns { topics, memories, live:boolean, api:string }.
 */
export async function loadData(api) {
  if (api) {
    try {
      const [memories, topics] = await Promise.all([
        fetchJSON(`${api}/memories?limit=200`),
        fetchJSON(`${api}/topics`),
      ]);
      if (Array.isArray(memories) && memories.length) {
        return { ...normalise(Array.isArray(topics) ? topics : [], memories), live: true, api };
      }
    } catch {
      /* backend down or wrong origin — demo data below */
    }
  }
  return { ...normalise(DEMO.topics, DEMO.memories), live: false, api: '' };
}

/** Ask the live backend. Returns null when unavailable/no api. */
export async function askLive(api, query) {
  if (!api) return null;
  try {
    const res = await fetch(`${api}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Fire-and-forget save to the live backend (local state already updated). */
export async function saveLive(api, memory) {
  if (!api) return;
  try {
    await fetch(`${api}/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: memory.content,
        topic_id: memory.topicId === '__none__' ? undefined : memory.topicId,
        source: 'nebulaatlas',
        tags: memory.tags || [],
      }),
    });
  } catch {
    /* offline — the entry still lives in this session */
  }
}

/** Tiny local search-ranked answer over demo/offline data. */
export function askLocal(memories, query, limit = 5) {
  const stop = new Set(['what', 'when', 'where', 'who', 'why', 'how', 'did', 'does', 'the', 'and', 'about', 'that', 'this', 'with', 'from', 'have', 'has', 'you', 'your', 'are', 'was', 'were', 'find', 'anything', 'record', 'tell', 'show']);
  const terms = query.toLowerCase().match(/[a-z0-9][a-z0-9\-]{1,}/g)?.filter((t) => !stop.has(t)) || [];
  if (!terms.length) return { answer: 'Ask me about a topic, project, or word from your entries — try “transformers” or “interview”.', citations: [] };

  const scored = memories
    .map((m) => {
      const hay = `${m.topic.name} ${m.content} ${m.tags.join(' ')}`.toLowerCase();
      let score = 0;
      for (const t of terms) if (hay.includes(t)) score += t.length >= 5 ? 2 : 1;
      return { m, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (!scored.length) {
    return { answer: `I couldn't find anything in your record about that yet. Add a note with ＋ Entry, and I'll remember it.`, citations: [] };
  }
  const lines = scored.map((s, i) => `[${i + 1}] (${s.m.topic.name} · ${fmtDate(s.m.created_at)}) ${truncate(s.m.content, 140)}`);
  return {
    answer: `From your record (${scored.length} ${scored.length === 1 ? 'entry' : 'entries'}):\n\n${lines.join('\n')}`,
    citations: scored.map((s) => s.m),
  };
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function truncate(text, n) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
