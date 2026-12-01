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

function readdir(p) {
  try { return fs.readdirSync(p); } catch { return []; }
}
function stat(p) {
  try { return fs.statSync(p); } catch { return null; }
}
const base = (p) => (p ? path.basename(p) : '');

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
    this.prompt = '';
    this.failStreak = 0;
    this.files = new Map();
    this.agentDescs = new Map();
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
    const ts = (e.timestamp && Date.parse(e.timestamp)) || Date.now();
    if (e.type === 'assistant' && e.message) {
      const content = Array.isArray(e.message.content) ? e.message.content : [];
      for (const c of content) {
        if (c?.type !== 'tool_use') continue;
        this.open.set(c.id, { name: c.name, input: c.input || {}, at: ts });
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
        this.open.delete(c.tool_use_id);
        const text = textOf(c.content);
        if (/interrupted by user|doesn't want to proceed/i.test(text)) {
          this.last = 'idle';
          continue;
        }
        this.failStreak = c.is_error ? this.failStreak + 1 : 0;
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
    if (/^\[Request interrupted/.test(text) || text.startsWith('<local-command-stdout>')) {
      if (this.last !== 'done') this.last = 'idle';
      return;
    }
    this.last = 'thinking';
  }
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
    if (s.parentId && !s.open.size && state !== 'thinking' && idle > cfg.subagentLingerSec * 1000) return null;
    if (s.parentId && state === 'sleeping') return null;

    const name = s.parentId
      ? parent.agentDescs.get(String(s.prompt).slice(0, 200)) || 'helper'
      : s.customTitle || s.title || base(s.cwd) || s.projectDir;
    const projectKey = (parent || s).cwd || (parent || s).projectDir;
    const window = cfg.conflictWindowMin * 60000;
    const files = [...s.files].filter(([, t]) => now - t < window).map(([f]) => f);
    let mood = null;
    if (s.failStreak >= cfg.moodDizzyAfter) mood = 'dizzy';
    else if (s.failStreak >= cfg.moodSweatAfter) mood = 'sweat';
    return {
      key: s.file,
      id: s.id,
      parentKey: parent ? parent.file : null,
      isSub: !!s.parentId,
      name,
      project: (parent || s).cwd || '',
      projectKey,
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
    };
  }

  derive(now = Date.now()) {
    const mains = new Map();
    for (const s of this.sessions.values()) if (!s.parentId) mains.set(s.id, s);
    const views = [];
    for (const s of this.sessions.values()) {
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
    }
    return arrange(views);
  }
}

// Orders sessions by seat (subagents right after their parent) and flags shared files.
export function arrange(views) {
  const mains = views.filter((v) => !v.isSub).sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));
  const byParent = new Map();
  for (const v of views) if (v.isSub) (byParent.get(v.parentKey) || byParent.set(v.parentKey, []).get(v.parentKey)).push(v);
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
