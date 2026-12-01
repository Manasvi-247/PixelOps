// `pixelops who` and the MCP server: let agents see what other agents are doing.

import path from 'node:path';
import readline from 'node:readline';
import { Tracker } from './sessions.js';
import { STATE_LABELS } from './palette.js';
import { ago, clip, tokens, meterText } from './render.js';

export function snapshot(cfg) {
  const t = new Tracker(cfg);
  return t.poll();
}

function summary(a) {
  return {
    name: a.name,
    session: a.id,
    subagent: a.isSub,
    project: a.project,
    state: a.state,
    label: STATE_LABELS[a.state],
    doing: a.detail,
    forSeconds: Math.round(a.since / 1000),
    recentlyEdited: a.files,
    sharedFiles: a.conflicts.map((c) => ({ file: c.file, alsoEditedBy: c.with })),
    needsYou: a.needsYou,
    looping: !!a.looping,
    loop: a.looping ? { call: a.loopWhat, repeats: a.loopCount } : null,
    model: a.model || null,
    context: a.ctxUsed ? { used: a.ctxUsed, limit: a.ctxLimit, percent: a.ctxPct } : null,
    outputTokens: a.outTokens || 0,
    runningSeconds: Math.round((a.runMs || 0) / 1000),
  };
}

// "ctx ▰▰▰▱▱ 62% (124k/200k) · 12k out · up 1h 3m"
export function usageLine(a) {
  const parts = [];
  if (a.ctxUsed) parts.push(`${meterText(a.ctxPct)} (${tokens(a.ctxUsed)}/${tokens(a.ctxLimit)})`);
  if (a.outTokens) parts.push(`${tokens(a.outTokens)} out`);
  if (a.runMs) parts.push(`up ${ago(a.runMs)}`);
  return parts.join(' · ');
}

export function editorsOf(agents, file) {
  const abs = path.resolve(file);
  return agents.filter((a) => a.files.some((f) => f === abs || f.endsWith(path.sep + file)));
}

export function runWho(cfg, { json = false, file = null } = {}) {
  let agents = snapshot(cfg);
  if (file) agents = editorsOf(agents, file);
  if (json) {
    console.log(JSON.stringify(agents.map(summary), null, 2));
    return;
  }
  if (!agents.length) {
    console.log(file ? `Nobody has edited ${file} in the last ${cfg.conflictWindowMin} minutes.` : 'No active Claude Code sessions.');
    return;
  }
  const home = process.env.HOME || '';
  for (const a of agents) {
    const head = `${a.isSub ? '  ↳ ' : ''}${clip(a.name, 36)}`;
    console.log(`${head.padEnd(42)} ${STATE_LABELS[a.state].padEnd(15)} ${clip(a.detail, 40)}`);
    if (!a.isSub) console.log(`${''.padEnd(4)}${a.project.replace(home, '~')} · for ${ago(a.since)}`);
    const usage = usageLine(a);
    if (usage) console.log(`${''.padEnd(4)}${usage}`);
    if (a.looping) console.log(`${''.padEnd(4)}↻ looping: ${a.loopWhat} repeated ${a.loopCount}×`);
    if (a.files.length) console.log(`${''.padEnd(4)}edited: ${a.files.map((f) => path.basename(f)).join(', ')}`);
    for (const c of a.conflicts) console.log(`${''.padEnd(4)}! ${path.basename(c.file)} is also being edited by ${c.with}`);
  }
}

const TOOLS = [
  {
    name: 'list_agents',
    description: 'List every active Claude Code session on this machine: project, state (typing, running, needs approval, done...), what it is doing now, files it edited recently, context window use, output tokens, running time, and whether it looks stuck in a loop. Use before large edits to avoid clashing with parallel agents.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'check_file',
    description: 'Check whether any other Claude Code session has edited a file recently. Returns the sessions editing it, if any.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Absolute or relative file path' } }, required: ['path'] },
  },
];

export function runMcp(cfg, version) {
  const tracker = new Tracker(cfg);
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    const reply = (result) => send({ jsonrpc: '2.0', id: msg.id, result });
    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: msg.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'pixelops', version },
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        tracker.lastFull = 0;
        const agents = tracker.poll();
        const args = msg.params?.arguments || {};
        let data;
        if (msg.params?.name === 'list_agents') data = agents.map(summary);
        else if (msg.params?.name === 'check_file') {
          const editors = editorsOf(agents, String(args.path || ''));
          data = { path: args.path, editedBy: editors.map(summary), safe: editors.length === 0 };
        } else {
          return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `Unknown tool ${msg.params?.name}` } });
        }
        return reply({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
      }
      default:
        return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
    }
  });
}
