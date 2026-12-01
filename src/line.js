// `pixelops --line`: one status line for tmux status bars and shell prompts.

import { Tracker, counts } from './sessions.js';
import { STATE_COLORS, hexToRgb } from './palette.js';

const GREY = '#8b90a0';
const YELLOW = '#ffd23f';
const PINK = '#ff8fc0';
const ORANGE = '#ff9a4d';

// mode: 'ansi' (truecolor escapes), 'plain' or 'tmux' (#[fg=...] markup).
export function formatLine(agents, mode = 'ansi') {
  const c = counts(agents);
  const paint = (text, color, bold = false) => {
    if (mode === 'plain') return text;
    if (mode === 'tmux') return `#[fg=${color}${bold ? ',bold' : ''}]${text}#[default]`;
    return `${bold ? '\x1b[1m' : ''}\x1b[38;2;${hexToRgb(color).join(';')}m${text}\x1b[0m`;
  };
  const parts = [
    paint(`◉ ${c.working} working`, c.working ? STATE_COLORS.typing : GREY),
    paint(`! ${c.needs} need${c.needs === 1 ? 's' : ''} you`, c.needs ? YELLOW : GREY, c.needs > 0),
  ];
  if (c.looping) parts.push(paint(`↻ ${c.looping} looping`, ORANGE, true));
  parts.push(paint(`♥ ${c.done} done`, c.done ? PINK : GREY));
  return parts.join(mode === 'plain' ? ' · ' : paint(' · ', GREY));
}

// A single poll: no stats scan, no timers.
export function runLine(cfg, { plain = false, tmux = false } = {}) {
  const agents = new Tracker(cfg).poll();
  const mode = tmux ? 'tmux' : plain || process.env.NO_COLOR ? 'plain' : 'ansi';
  process.stdout.write(formatLine(agents, mode) + '\n');
}
