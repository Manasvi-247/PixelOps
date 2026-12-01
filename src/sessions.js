// Watches Claude Code transcripts (and optional hook events) and turns them into one
// live state per session. Read-only: it never writes to Claude Code's files.

import fs from 'node:fs';
import path from 'node:path';
import { EVENTS_PATH } from './config.js';
import { hash } from './looks.js';

const TOOL_STATE = {
  Edit: 'typing', Write: 'typing', MultiEdit: 'typing', NotebookEdit: 'typing',
  Read: 'reading', Grep: 'reading', Glob: 'reading', LS: 'reading', WebFetch: 'reading', WebSearch: 'reading',
  Bash: 'running', BashOutput: 'running', KillShell: 'running',
  Agent: 'delegating', Task: 'delegating',
  AskUserQuestion: 'asking', ExitPlanMode: 'asking',
};
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const FIRST_READ = 256 * 1024;

export const NEEDS_YOU = new Set(['approval', 'asking']);
export const ACTIVE = new Set(['typing', 'reading', 'running', 'thinking', 'delegating']);

// Context window size for a model. Per-model overrides match by substring; a "[1m]"
// model or usage past the default limit means the 1M window.
export function contextLimit(model, maxUsed, cfg) {
  const m = String(model || '');
  const over = cfg.contextLimits || {};
  if (over[m]) return over[m];
  for (const [k, v] of Object.entries(over)) if (k && m.includes(k)) return v;
  if (m.includes('[1m]') || maxUsed > cfg.contextLimit) return Math.max(cfg.contextLimitLarge, maxUsed);
  return cfg.contextLimit;
}

// Loop signature for a tool call: Bash keys on the command only, so a changed description
// does not hide a repeat.
export function callSig(name, input) {
  if (name === 'Bash') return `Bash:${input?.command ?? ''}`;
  return `${name}:${JSON.stringify(input ?? {})}`;
}

// Splits the last spanMs into n buckets and returns the dominant state of each (null = no data).
export function historyBuckets(hist, now, spanMs, n) {
  const out = new Array(n).fill(null);
  if (!hist?.length || n <= 0) return out;
  const w = spanMs / n;
  const start = now - spanMs;
  for (let b = 0; b < n; b++) {
    const b0 = start + b * w;
    const b1 = b0 + w;
    const tally = {};
    for (let i = 0; i < hist.length; i++) {
      const s0 = Math.max(hist[i].at, b0);
      const s1 = Math.min(i + 1 < hist.length ? hist[i + 1].at : now, b1);
      if (s1 > s0) tally[hist[i].state] = (tally[hist[i].state] || 0) + s1 - s0;
    }
    let best = null;
    for (const [st, t] of Object.entries(tally)) if (!best || t > tally[best]) best = st;
    out[b] = best;
  }
  return out;
}

// Header / status-line tallies over main sessions.
export function counts(agents) {
  const c = { working: 0, needs: 0, done: 0, asleep: 0, looping: 0 };
  for (const a of agents) {
    if (a.isSub) continue;
    if (a.looping) c.looping++;
    if (a.needsYou) c.needs++;
    else if (a.state === 'done') c.done++;
    else if (a.state === 'sleeping' || a.state === 'idle') c.asleep++;
    else c.working++;
  }
  return c;
}

function readdir(p) {
  try { return fs.readdirSync(p); } catch { return []; }
}
function stat(p) {
  try { return fs.statSync(p); } catch { return null; }
}
const base = (p) => (p ? path.basename(p) : '');

// From a transcript's first entries, read once: the folder the session started in, and
// the session id those entries carry. A file whose first entries name another session
// continues that session (Claude Code moved the conversation to a new file).
function readHead(file) {
  const out = { cwd: '', sessionId: '' };
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.subarray(0, n).toString('utf8').split('\n')) {
      const cwd = !out.cwd && line.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
      if (cwd) out.cwd = JSON.parse(`"${cwd[1]}"`);
      const sid = !out.sessionId && line.match(/"sessionId":"([^"]+)"/);
      if (sid) out.sessionId = sid[1];
      if (out.cwd && out.sessionId) break;
    }
  } catch {
    // Unreadable or still empty: fall back to the latest cwd.
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return out;
}

// The git repo a folder belongs to (its top-level folder), cached; the folder itself if none.
const repoCache = new Map();

export function repoRoot(dir) {
  if (!dir || !path.isAbsolute(dir)) return dir || '';
  if (repoCache.has(dir)) return repoCache.get(dir);
  let found = dir;
  for (let d = dir, i = 0; i < 40; i++) {
    if (fs.existsSync(path.join(d, '.git'))) { found = d; break; }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  repoCache.set(dir, found);
  return found;
}
const clipStr = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join(' ');
  return '';
}

export function toolDetail(name, input) {
  if (!input || typeof input !== 'object') return '';
  if (input.file_path) return base(input.file_path);
  if (input.notebook_path) return base(input.notebook_path);
  if (name === 'Bash') return input.description || input.command || '';
  if (name === 'AskUserQuestion') return input.questions?.[0]?.question || 'has a question';
  if (input.pattern) return input.pattern;
  if (input.url) return String(input.url).replace(/^https?:\/\//, '');
  if (input.query) return input.query;
  if (input.description) return input.description;
  if (input.path) return base(input.path);
  return '';
}

class Session {
  constructor(file, id, parentId, projectDir, seenAt, order) {
    Object.assign(this, { file, id, parentId, projectDir, seenAt, order });
    this.offset = -1;
    this.size = -1;
    this.partial = Buffer.alloc(0);
    this.open = new Map();
    this.last = 'idle';
    this.doneAt = 0;
    this.lastGrowAt = 0;
    this.title = '';
    this.cwd = '';
    const head = readHead(file);
    this.startCwd = head.cwd;
    this.continues = head.sessionId && head.sessionId !== id ? head.sessionId : '';
    this.prompt = '';
    this.failStreak = 0;
    this.files = new Map();
    this.agentDescs = new Map();
    // Phase 2: tokens, running time, loop detection.
    this.model = '';
    this.ctx = 0;
    this.maxCtx = 0;
    this.outTokens = 0;
    this.msgId = '';
    this.msgOut = 0;
    this.firstTs = 0;
    this.loopSig = '';
    this.loopName = '';
    this.loopInput = null;
    this.loopCount = 0;
    this.loopFails = 0;
  }

  usage(msg) {
    const u = msg.usage;
    if (!u || msg.model === '<synthetic>') return;
    const ctx = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    if (ctx > 0) {
      this.ctx = ctx;
      this.maxCtx = Math.max(this.maxCtx, ctx);
      if (msg.model) this.model = msg.model;
    }
    // One message is split over several lines that repeat the same usage: count it once.
    const out = u.output_tokens || 0;
    if (msg.id && msg.id === this.msgId) this.outTokens += out - this.msgOut;
    else this.outTokens += out;
    this.msgId = msg.id || '';
    this.msgOut = out;
  }

  track(name, input) {
    const sig = callSig(name, input);
    if (sig === this.loopSig) this.loopCount++;
    else Object.assign(this, { loopSig: sig, loopName: name, loopInput: input, loopCount: 1, loopFails: 0 });
  }

  resetLoop() {
    this.loopSig = '';
    this.loopCount = 0;
    this.loopFails = 0;
  }

  update(st) {
    if (st.size === this.size) return false;
    this.lastGrowAt = st.mtimeMs;
    let skipFirst = false;
    if (this.offset < 0 || st.size < this.offset) {
      this.offset = Math.max(0, st.size - FIRST_READ);
      this.partial = Buffer.alloc(0);
      skipFirst = this.offset > 0;
    }
    const len = st.size - this.offset;
    this.size = st.size;
    if (len <= 0) return false;
    const buf = Buffer.alloc(len);
    let fd;
    try {
      fd = fs.openSync(this.file, 'r');
      fs.readSync(fd, buf, 0, len, this.offset);
    } catch {
      return false;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
    this.offset = st.size;
    const data = this.partial.length ? Buffer.concat([this.partial, buf]) : buf;
    const nl = data.lastIndexOf(10);
    if (nl < 0) {
      this.partial = data;
      return true;
    }
    this.partial = Buffer.from(data.subarray(nl + 1));
    const lines = data.subarray(0, nl).toString('utf8').split('\n');
    if (skipFirst) lines.shift();
    for (const line of lines) {
      if (!line) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      this.ingest(e);
    }
    return true;
  }

  ingest(e) {
    if (e.cwd) this.cwd = e.cwd;
    if (e.type === 'ai-title' && e.aiTitle) this.title = e.aiTitle;
    else if (e.type === 'custom-title' && e.customTitle) this.customTitle = e.customTitle;
    else if (e.type === 'summary' && e.summary && !this.title) this.title = e.summary;
    const parsed = e.timestamp && Date.parse(e.timestamp);
    if (parsed && (!this.firstTs || parsed < this.firstTs)) this.firstTs = parsed;
    const ts = parsed || Date.now();
    if (e.type === 'assistant' && e.message) {
      this.usage(e.message);
      const content = Array.isArray(e.message.content) ? e.message.content : [];
      for (const c of content) {
        if (c?.type !== 'tool_use') continue;
        this.open.set(c.id, { name: c.name, input: c.input || {}, at: ts });
        this.track(c.name, c.input || {});
        const fp = c.input?.file_path || c.input?.notebook_path;
        if (EDIT_TOOLS.has(c.name) && fp) this.files.set(fp, ts);
        if ((c.name === 'Agent' || c.name === 'Task') && c.input?.prompt) {
          this.agentDescs.set(String(c.input.prompt).slice(0, 200), c.input.description || c.input.subagent_type || 'helper');
        }
      }
      if (e.message.stop_reason === 'end_turn') {
        this.last = 'done';
        this.doneAt = ts;
        this.open.clear();
        this.resetLoop();
      } else {
        this.last = 'thinking';
      }
    } else if (e.type === 'user' && e.message && !e.isMeta) {
      const content = e.message.content;
      if (typeof content === 'string') return this.onPrompt(content);
      if (!Array.isArray(content)) return;
      let sawResult = false;
      for (const c of content) {
        if (c?.type !== 'tool_result') continue;
        sawResult = true;
        const call = this.open.get(c.tool_use_id);
        this.open.delete(c.tool_use_id);
        const text = textOf(c.content);
        // Only Claude Code's own interrupt/reject messages, which start the result; a file
        // or command output that merely contains these words is a normal result.
        if (/^\s*(\[Request interrupted by user|The user doesn't want to proceed)/i.test(text)) {
          this.last = 'idle';
          this.resetLoop();
          continue;
        }
        if (c.is_error && call && callSig(call.name, call.input) === this.loopSig) this.loopFails++;
        this.failStreak = c.is_error ? this.failStreak + 1 : 0;
        // A subagent's last act is handing its report back: it is finished, not thinking.
        if (call?.name === 'SubagentHandback') {
          this.last = 'done';
          this.doneAt = ts;
          continue;
        }
        this.last = 'thinking';
      }
      if (!sawResult) {
        const t = content.find((c) => c?.type === 'text');
        if (t) this.onPrompt(t.text || '');
      }
    }
  }

  onPrompt(text) {
    if (!this.prompt) this.prompt = text;
    this.open.clear();
    this.resetLoop();
    if (/^\[Request interrupted/.test(text) || text.startsWith('<local-command-stdout>')) {
      if (this.last !== 'done') this.last = 'idle';
      return;
    }
    this.last = 'thinking';
  }
}

// Claude Code writes agent-<id>.meta.json next to a subagent transcript, with its task description.
function subagentMeta(s) {
  if (s.meta === undefined) {
    try {
      s.meta = JSON.parse(fs.readFileSync(s.file.replace(/\.jsonl$/, '.meta.json'), 'utf8')) || {};
    } catch {
      s.meta = null;
    }
  }
  return s.meta || {};
}

export class Tracker {
  constructor(cfg) {
    this.cfg = cfg;
    this.sessions = new Map();
    this.lastFull = 0;
    this.order = 0;
    this.evOffset = -1;
    this.evPartial = Buffer.alloc(0);
    this.hook = new Map();
    this.changed = new Map();
    this.history = new Map();
  }

  poll(now = Date.now()) {
    if (now - this.lastFull >= this.cfg.scanMs) {
      this.fullScan(now);
      this.lastFull = now;
    } else {
      for (const s of this.sessions.values()) {
        const st = stat(s.file);
        if (st) s.update(st);
      }
    }
    this.readEvents();
    return this.derive(now);
  }

  fullScan(now) {
    const leave = this.cfg.leaveAfterMin * 60000;
    const seen = new Set();
    const fresh = [];
    const track = (file, id, parentId, proj, st) => {
      seen.add(file);
      let s = this.sessions.get(file);
      if (!s) {
        s = new Session(file, id, parentId, proj, now, 0);
        this.sessions.set(file, s);
        fresh.push([s, st.mtimeMs]);
      }
      s.update(st);
    };
    for (const proj of readdir(this.cfg.dir)) {
      const pdir = path.join(this.cfg.dir, proj);
      for (const f of readdir(pdir)) {
        if (!f.endsWith('.jsonl')) continue;
        const file = path.join(pdir, f);
        const st = stat(file);
        if (!st || now - st.mtimeMs > leave) continue;
        const id = f.slice(0, -6);
        track(file, id, null, proj, st);
        if (!this.cfg.includeSubagents) continue;
        const sdir = path.join(pdir, id, 'subagents');
        for (const g of readdir(sdir)) {
          if (!g.endsWith('.jsonl')) continue;
          const sf = path.join(sdir, g);
          const sst = stat(sf);
          if (sst && now - sst.mtimeMs <= leave) track(sf, g.slice(0, -6), id, proj, sst);
        }
      }
    }
    // Keep a stable seating order: sessions found together sit oldest first.
    fresh.sort((a, b) => a[1] - b[1]).forEach(([s]) => { s.order = ++this.order; });
    for (const k of this.sessions.keys()) if (!seen.has(k)) this.sessions.delete(k);
  }

  readEvents() {
    const st = stat(EVENTS_PATH);
    if (!st) return;
    if (this.evOffset < 0 || st.size < this.evOffset) {
      this.evOffset = Math.max(0, st.size - 65536);
      this.evPartial = Buffer.alloc(0);
    }
    const len = st.size - this.evOffset;
    if (len <= 0) return;
    const buf = Buffer.alloc(len);
    let fd;
    try {
      fd = fs.openSync(EVENTS_PATH, 'r');
      fs.readSync(fd, buf, 0, len, this.evOffset);
    } catch {
      return;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
    this.evOffset = st.size;
    const data = this.evPartial.length ? Buffer.concat([this.evPartial, buf]) : buf;
    const nl = data.lastIndexOf(10);
    if (nl < 0) { this.evPartial = data; return; }
    this.evPartial = Buffer.from(data.subarray(nl + 1));
    for (const line of data.subarray(0, nl).toString('utf8').split('\n')) {
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (!ev?.session || !ev.event) continue;
      const h = this.hook.get(ev.session) || {};
      h[ev.event] = ev.ts;
      if (ev.event === 'approval') h.message = ev.message;
      this.hook.set(ev.session, h);
    }
  }

  stateOf(s, parent, now) {
    const cfg = this.cfg;
    const idle = now - s.lastGrowAt;
    const hook = this.hook.get(s.id) || {};
    let state;
    let detail = '';
    if (s.open.size) {
      const tool = [...s.open.values()].reduce((a, b) => (b.at >= a.at ? b : a));
      state = TOOL_STATE[tool.name] || 'running';
      detail = toolDetail(tool.name, tool.input);
      const exempt = cfg.approvalExemptTools.includes(tool.name);
      const hooked = hook.approval && hook.approval > s.lastGrowAt;
      if (state !== 'asking' && (hooked || (!exempt && idle > cfg.approvalWaitSec * 1000))) {
        state = 'approval';
        detail = detail ? `${tool.name}: ${detail}` : tool.name;
      }
    } else if (s.last === 'done') {
      state = 'done';
    } else if (s.last === 'thinking') {
      state = 'thinking';
    } else {
      state = 'idle';
    }
    if (!s.open.size && idle > cfg.sleepAfterMin * 60000) state = 'sleeping';
    // A finished subagent leaves after a short linger. One that is still thinking can go
    // minutes without writing, so it stays until it falls asleep (or finishes).
    if (s.parentId && (state === 'done' || state === 'idle') && idle > cfg.subagentLingerSec * 1000) return null;
    if (s.parentId && state === 'sleeping') return null;

    const name = s.parentId
      ? subagentMeta(s).description || parent.agentDescs.get(String(s.prompt).slice(0, 200)) || 'helper'
      : s.customTitle || s.title || base(s.cwd) || s.projectDir;
    // The folder the session started in: stable, unlike cwd, which follows every `cd`.
    const home = parent || s;
    const projectKey = home.startCwd || home.cwd || home.projectDir;
    const window = cfg.conflictWindowMin * 60000;
    const files = [...s.files].filter(([, t]) => now - t < window).map(([f]) => f);
    const looping = this.isLooping(s);
    let mood = null;
    if (looping || s.failStreak >= cfg.moodDizzyAfter) mood = 'dizzy';
    else if (s.failStreak >= cfg.moodSweatAfter) mood = 'sweat';
    const ctxLimit = contextLimit(s.model, s.maxCtx, cfg);
    return {
      key: s.file,
      id: s.id,
      parentKey: parent ? parent.file : null,
      continues: (parent || s).continues || '',
      isSub: !!s.parentId,
      name,
      project: (parent || s).cwd || '',
      projectKey,
      repo: repoRoot(projectKey) || projectKey,
      state,
      detail,
      mood,
      files,
      failStreak: s.failStreak,
      lastActivity: s.lastGrowAt,
      doneAt: s.doneAt,
      order: s.order,
      seed: hash(s.file) % 97,
      needsYou: NEEDS_YOU.has(state),
      conflicts: [],
      hooked: !!this.hook.get(s.id),
      looping,
      loopCount: looping ? s.loopCount : 0,
      loopWhat: looping ? clipStr(`${s.loopName}: ${toolDetail(s.loopName, s.loopInput) || ''}`.replace(/: $/, ''), 80) : '',
      model: s.model,
      ctxUsed: s.ctx,
      ctxLimit,
      ctxPct: s.ctx ? Math.min(100, Math.round((s.ctx / ctxLimit) * 100)) : null,
      outTokens: s.outTokens,
      startedAt: s.firstTs || 0,
      runMs: s.firstTs ? Math.max(0, now - s.firstTs) : 0,
    };
  }

  isLooping(s) {
    const cfg = this.cfg;
    if (!s.loopCount || (cfg.loopExemptTools || []).includes(s.loopName)) return false;
    if (s.loopCount >= cfg.loopRepeatAfter) return true;
    return s.loopName === 'Bash' && s.loopFails >= cfg.loopFailRepeatAfter;
  }

  // Keeps the recent state changes of a session for the history strip.
  record(v, now) {
    const span = this.cfg.historyMinutes * 60000;
    let h = this.history.get(v.key);
    if (!h) this.history.set(v.key, (h = [{ state: v.state, at: this.changed.get(v.key).at }]));
    else if (h[h.length - 1].state !== v.state) h.push({ state: v.state, at: now });
    // Drop entries that ended before the window, keeping the one that spans its start.
    while (h.length > 1 && h[1].at <= now - span) h.shift();
    if (h.length > this.cfg.historyMax) h.splice(0, h.length - this.cfg.historyMax);
    return h.slice();
  }

  derive(now = Date.now()) {
    const mains = new Map();
    for (const s of this.sessions.values()) if (!s.parentId) mains.set(s.id, s);
    // A session that was continued in a newer file is the same conversation: show it once.
    const continued = new Set([...mains.values()].map((s) => s.continues).filter(Boolean));
    const views = [];
    for (const s of this.sessions.values()) {
      if (!s.parentId && continued.has(s.id)) continue;
      const parent = s.parentId ? mains.get(s.parentId) : null;
      if (s.parentId && !parent) continue;
      const v = this.stateOf(s, parent, now);
      if (v) views.push(v);
    }
    // Time in state.
    for (const v of views) {
      const c = this.changed.get(v.key);
      if (!c || c.state !== v.state) {
        const at = c ? now : v.state === 'done' ? v.doneAt || v.lastActivity : v.lastActivity;
        this.changed.set(v.key, { state: v.state, at });
      }
      v.since = Math.max(0, now - this.changed.get(v.key).at);
      v.history = this.record(v, now);
    }
    const live = new Set(views.map((v) => v.key));
    for (const k of this.history.keys()) if (!live.has(k)) { this.history.delete(k); this.changed.delete(k); }
    return arrange(views);
  }
}

// Orders sessions by seat (subagents right after their parent) and flags shared files.
export function arrange(views) {
  const mains = views.filter((v) => !v.isSub).sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));
  const byParent = new Map();
  for (const v of views) if (v.isSub) (byParent.get(v.parentKey) || byParent.set(v.parentKey, []).get(v.parentKey)).push(v);
  // twin: 0 for the first agent of a project, 1, 2... for the next ones, so agents that
  // share a project do not all look alike. Subagents share their parent's id and twin.
  const seen = new Map();
  for (const m of mains) {
    m.twin = seen.get(m.projectKey) || 0;
    seen.set(m.projectKey, m.twin + 1);
    for (const sub of byParent.get(m.key) || []) {
      sub.parentId = m.id;
      sub.twin = m.twin;
    }
  }
  // Files edited by a session or its subagents count for the session.
  const owners = new Map();
  for (const m of mains) {
    const files = new Set([...m.files, ...(byParent.get(m.key) || []).flatMap((s) => s.files)]);
    for (const f of files) (owners.get(f) || owners.set(f, []).get(f)).push(m);
  }
  for (const [file, ms] of owners) {
    if (ms.length < 2) continue;
    for (const m of ms) for (const o of ms) if (o !== m) m.conflicts.push({ file, with: o.name });
  }
  const out = [];
  for (const m of mains) {
    out.push(m);
    out.push(...(byParent.get(m.key) || []).sort((a, b) => a.order - b.order));
  }
  return out;
}
