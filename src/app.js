// The interactive room: polling, drawing, keys, alerts and the dress-up screen.

import { loadConfig, saveRaw } from './config.js';
import { Tracker, NEEDS_YOU, ACTIVE } from './sessions.js';
import { Demo, DEMO_LOOKS } from './demo.js';
import { Screen, drawRoom, drawList, drawDressUp, drawRecap, roomItems, NEXT_VIEW } from './render.js';
import { SLOTS, resolveLook, subagentLook, defaultLook, agentLookKey, isUnlocked, lockedAt, encodeLook, decodeLook, findCode, lockedItems } from './looks.js';
import { copyText, pasteText } from './share.js';
import { alert } from './notify.js';
import { hooksInstalled } from './hooks.js';
import { computeStats, cachedTotalTurns } from './stats.js';
import { jumpTo } from './jump.js';
import { getTheme, nextTheme } from './themes.js';
import { PetPark } from './pets.js';
import { PET_KINDS } from './config.js';
import { openEditor, editorKey, editedValues, applyEdits, readRawStrict, sanitize, configFrom, openInBackground, playSound, watchConfig } from './settings.js';
import { drawSettings } from './settings-view.js';
import { drawMap } from './map.js';
import { codeStamp, npmUpdate } from './update.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const pkgVersion = () => JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// Arrow up / down in the room view: the nearest tile in the row above or below.
export function nextInRoom(items, sel, dir) {
  const cur = items.find((it) => it.i === sel);
  if (!cur) return sel;
  const rows = [...new Set(items.map((it) => it.top))].sort((a, b) => a - b);
  const r = rows.indexOf(cur.top) + (dir === 'up' ? -1 : 1);
  if (r < 0 || r >= rows.length) return sel;
  const target = items.filter((it) => it.top === rows[r]);
  return target.reduce((b, it) => (Math.abs(it.x - cur.x) < Math.abs(b.x - cur.x) ? it : b)).i;
}

export function makeLookFor(cfg, demo) {
  const looks = demo ? { ...DEMO_LOOKS, ...cfg.looks } : cfg.looks;
  const c = { ...cfg, looks };
  return (a) => {
    // A look saved for this agent wins; then one for its whole project (or the folder it
    // was in when it was dressed); otherwise a default, varied for a project's 2nd+ agent.
    // An agent continued in a new transcript file keeps the look saved for the old one.
    const own = looks?.[agentLookKey(a.isSub ? a.parentId : a.id)] || (a.continues && looks?.[agentLookKey(a.continues)]);
    let look;
    if (own) look = { ...defaultLook(a.projectKey), ...own };
    else {
      const key = looks?.[a.projectKey] || !looks?.[a.project] ? a.projectKey : a.project;
      look = resolveLook(c, !looks?.[key] && a.twin ? `${key}#${a.twin}` : key);
    }
    return a.isSub ? subagentLook(look) : look;
  };
}

// Draws one frame into a fresh Screen (the views, then any modal on top).
export function frameScreen(cols, rows, agents, ui, lookFor) {
  const scr = new Screen(cols, rows);
  if (ui.mode === 'dress') drawDressUp(scr, ui.dress, ui);
  else {
    if (ui.view === 'list' || cols < 28) drawList(scr, agents, ui, lookFor);
    else if (ui.view === 'map') drawMap(scr, agents, ui, lookFor);
    else drawRoom(scr, agents, ui, lookFor);
    if (ui.mode === 'recap') drawRecap(scr, ui.stats, ui);
    if (ui.mode === 'settings' && ui.settings) drawSettings(scr, ui.settings, ui);
  }
  return scr;
}

export function renderFrame(cols, rows, agents, ui, lookFor) {
  return frameScreen(cols, rows, agents, ui, lookFor).lines();
}

// One pet everywhere: the configured kind, or none.
export function makePet(kind) {
  return PET_KINDS.includes(kind) ? new PetPark([kind], 7) : null;
}

// Applies a changed config to the running ui. Pure apart from mutating ui; returns
// { timers } when the poll / draw intervals must restart.
export function applyConfig(ui, old, cfg) {
  ui.cfg = cfg;
  if (JSON.stringify(old.notify) !== JSON.stringify(cfg.notify)) ui.notify = cfg.notify.needsYou || cfg.notify.done || cfg.notify.loop;
  if (old.showHistory !== cfg.showHistory) ui.history = cfg.showHistory;
  if (old.view !== cfg.view) { ui.view = cfg.view; ui.scroll = 0; }
  if (old.theme !== cfg.theme) { ui.theme = getTheme(cfg.theme).name; ui.themeTouched = true; }
  if (old.themeDecor !== cfg.themeDecor) ui.decor = cfg.themeDecor !== false;
  if (old.pet !== cfg.pet) { ui.pets = makePet(cfg.pet); if (ui.office) ui.office.pets = []; }
  if (old.size !== cfg.size) { ui.size = cfg.size; ui.scroll = 0; }
  if (old.mapZoom !== cfg.mapZoom) ui.mapZoom = cfg.mapZoom;
  if (old.roomsBy !== cfg.roomsBy) ui.scroll = 0;
  return { timers: old.pollMs !== cfg.pollMs || old.fps !== cfg.fps };
}

// + / - : the room view switches between normal and small characters, the map between
// 1x and 2x pixels. Returns { key, value, label } for what changed, or null.
export function zoom(ui, dir) {
  if (ui.view === 'map') {
    const z = dir > 0 ? 2 : 1;
    if (ui.mapZoom === z) return null;
    ui.mapZoom = z;
    return { key: 'mapZoom', value: z, label: z === 2 ? 'Map zoom: large' : 'Map zoom: whole office' };
  }
  if (ui.view === 'list') return null;
  const size = dir > 0 ? 'normal' : 'small';
  if ((ui.size || 'normal') === size) return null;
  ui.size = size;
  ui.scroll = 0;
  return { key: 'size', value: size, label: `Size: ${size}` };
}

export async function runApp(opts) {
  let { cfg, raw } = loadConfig(opts.overrides);
  cfg = sanitize(cfg);
  const source = opts.demo ? new Demo(cfg) : new Tracker(cfg);
  let lookFor = makeLookFor(cfg, opts.demo);
  const ui = {
    view: opts.list ? 'list' : cfg.view, mode: 'room', sel: 0, scroll: 0, frame: 0,
    notify: cfg.notify.needsYou || cfg.notify.done || cfg.notify.loop, demo: !!opts.demo, hooks: !opts.demo && hooksInstalled(),
    stats: null, dress: null, flash: '', flashUntil: 0, cfg, history: cfg.showHistory,
    theme: getTheme(cfg.theme).name, decor: cfg.themeDecor !== false,
    size: cfg.size, mapZoom: cfg.mapZoom,
  };
  ui.pets = makePet(cfg.pet);
  let agents = source.poll();
  const prevStates = new Map();
  const prevLoop = new Map();
  const armedAt = Date.now() + 3000;

  if (opts.snapshot) {
    ui.frame = 5;
    const cols = opts.cols || process.stdout.columns || 100;
    const rows = opts.rows || process.stdout.rows || 40;
    process.stdout.write(renderFrame(cols, rows, agents, ui, lookFor).join('\n') + '\n');
    return;
  }

  const out = process.stdout;
  let prev = [];
  const flash = (msg) => { ui.flash = msg; ui.flashUntil = Date.now() + 2500; };

  const checkAlerts = () => {
    const now = Date.now();
    const alertCfg = { ...cfg, notify: ui.notify ? cfg.notify : {}, sound: ui.notify ? cfg.sound : {} };
    for (const a of agents) {
      const wasLooping = prevLoop.get(a.key);
      prevLoop.set(a.key, !!a.looping);
      if (a.looping && wasLooping === false && now >= armedAt) {
        alert(alertCfg, 'loop', `${a.name} looks stuck in a loop`, a.loopWhat ? `${a.loopWhat} ×${a.loopCount}` : 'Repeating the same tool call');
      }
      if (a.isSub) continue;
      const before = prevStates.get(a.key);
      prevStates.set(a.key, a.state);
      if (now < armedAt || before === undefined || before === a.state) continue;
      if (NEEDS_YOU.has(a.state) && !NEEDS_YOU.has(before)) {
        alert(alertCfg, 'needsYou', a.state === 'approval' ? `${a.name} needs approval` : `${a.name} has a question`, a.detail || 'Waiting for you');
      } else if (a.state === 'done' && (ACTIVE.has(before) || NEEDS_YOU.has(before))) {
        alert(alertCfg, 'done', `${a.name} is done`, 'Finished its turn');
      }
    }
  };

  const draw = () => {
    if (ui.flash && Date.now() > ui.flashUntil) ui.flash = '';
    const cols = out.columns || 100;
    const rows = out.rows || 40;
    if (ui.sel >= agents.length) ui.sel = Math.max(0, agents.length - 1);
    const lines = renderFrame(cols, rows, agents, ui, lookFor);
    let s = '';
    for (let i = 0; i < lines.length; i++) if (lines[i] !== prev[i]) s += `\x1b[${i + 1};1H${lines[i]}`;
    prev = lines;
    if (s) out.write(s);
  };

  // T cycles the room theme; the choice is saved to the config when saveTheme is on.
  const cycleTheme = (save = true) => {
    ui.theme = nextTheme(ui.theme);
    flash(`Theme: ${getTheme(ui.theme).label}`);
    if (!save || !cfg.saveTheme) return;
    try {
      raw = { ...loadConfig().raw, theme: ui.theme };
      saveRaw(raw);
    } catch {}
  };

  // + / -: saved like the theme when saveSize is on.
  const zoomBy = (dir) => {
    const r = zoom(ui, dir);
    if (!r) return flash(ui.view === 'list' ? 'Zoom works in the room and map views' : dir > 0 ? 'Already at the largest size' : 'Already at the smallest size');
    flash(r.label);
    if (!cfg.saveSize) return;
    try {
      raw = applyEdits(loadConfig().raw, { [r.key]: r.value });
      saveRaw(raw);
      watcher?.sync();
      cfg = { ...cfg, [r.key]: r.value };
      ui.cfg = cfg;
    } catch {}
  };

  const loadStats = () => {
    if (ui.statsLoading) return;
    ui.statsLoading = true;
    computeStats(cfg).then((s) => { ui.stats = s; }).catch(() => {}).finally(() => { ui.statsLoading = false; });
  };

  const openDress = () => {
    const a = agents[ui.sel];
    if (!a) return flash('No agent selected');
    const owner = a.isSub ? agents.find((p) => p.key === a.parentKey) || a : a;
    const look = lookFor({ ...owner, isSub: false });
    // scope 'agent' dresses only this agent; `a` switches to the whole project.
    ui.dress = { key: owner.projectKey, id: owner.id, scope: 'agent', name: owner.name, look, slot: 0, turns: ui.stats?.totals.turns ?? cachedTotalTurns() };
    ui.mode = 'dress';
  };

  const saveDress = () => {
    const d = ui.dress;
    for (const slot of SLOTS) {
      if (!isUnlocked(slot.key, d.look[slot.key], d.turns)) {
        return flash(`${d.look[slot.key]} unlocks after ${lockedAt(slot.key, d.look[slot.key])} finished turns`);
      }
    }
    raw = { ...loadConfig().raw };
    const saved = { ...(raw.looks || {}) };
    if (d.scope === 'agent') saved[agentLookKey(d.id)] = d.look;
    else {
      saved[d.key] = d.look;
      delete saved[agentLookKey(d.id)];
    }
    raw.looks = saved;
    saveRaw(raw);
    ({ cfg } = loadConfig(opts.overrides));
    ui.cfg = cfg;
    lookFor = makeLookFor(cfg, opts.demo);
    ui.mode = 'room';
    flash(d.scope === 'agent' ? `Saved look for ${d.name}` : `Saved look for every agent in ${d.key.split('/').pop()}`);
  };

  // Async: flashes "Jumping…" now and the result when the lookup ends.
  const jump = () => {
    const a = agents[ui.sel];
    if (!a) return flash('No agent selected');
    if (opts.demo) return flash(`${a.name} is a demo agent, there is no terminal to jump to`);
    if (cfg.jump?.enabled === false) return flash('Jump is off (jump.enabled in config)');
    if (ui.jumping) return;
    const target = a.isSub ? agents.find((p) => p.key === a.parentKey) || a : a;
    ui.jumping = true;
    flash(`Jumping to ${target.name}…`);
    jumpTo(target, cfg).then((r) => { flash(r.message); ui.flashUntil += 2500; })
      .finally(() => { ui.jumping = false; draw(); });
  };

  // c: show the look code and copy it; p: preview a code from the clipboard.
  const copyCode = () => {
    const code = encodeLook(ui.dress.look);
    flash(copyText(code, cfg.clipboardTimeoutMs) ? `Copied ${code} to the clipboard` : `Look code: ${code}`);
  };

  const pasteCode = () => {
    const d = ui.dress;
    const text = pasteText(cfg.clipboardTimeoutMs);
    if (text == null) return flash('Could not read the clipboard');
    try {
      d.look = decodeLook(findCode(text) || text);
    } catch (e) {
      return flash(e.message);
    }
    const code = encodeLook(d.look);
    const locked = lockedItems(d.look, d.turns);
    flash(locked.length ? `Imported ${code} · ${locked.map((l) => l.value).join(', ')} locked, preview only` : `Imported ${code} · s to save`);
  };

  const moveSel = (dir) => {
    if (!agents.length) return;
    if (ui.view !== 'room' || dir === 'left' || dir === 'right') {
      const d = dir === 'left' || dir === 'up' ? -1 : 1;
      ui.sel = (ui.sel + d + agents.length) % agents.length;
      return;
    }
    ui.sel = nextInRoom(roomItems(agents, out.columns || 100, out.rows || 40, ui), ui.sel, dir);
  };

  // Live config: swap in a new cfg everywhere it is used.
  const applyCfg = (next) => {
    const old = cfg;
    cfg = next;
    ui.cfg = cfg;
    source.cfg = cfg;
    lookFor = makeLookFor(cfg, opts.demo);
    if (applyConfig(ui, old, cfg).timers) startTimers();
  };
  const reloadFrom = (rawNow) => {
    raw = rawNow;
    applyCfg(configFrom(raw, opts.overrides));
    if (ui.mode === 'settings' && !ui.settings.dirty.size) ui.settings = { ...openEditor(raw, opts.overrides), sel: ui.settings.sel, scroll: ui.settings.scroll };
  };

  const saveSettings = () => {
    const ed = ui.settings;
    let onDisk;
    try { onDisk = readRawStrict(); } catch (e) { return flash(`config.json has an error: ${e.message}`); }
    try { saveRaw(applyEdits(onDisk, editedValues(ed))); } catch (e) { return flash(`Could not save: ${e.message}`); }
    watcher?.sync();
    reloadFrom(readRawStrict());
    ui.settings = { ...openEditor(raw, opts.overrides), sel: ed.sel, scroll: ed.scroll };
    flash('Settings saved');
  };

  const settingsKey = (k) => {
    const r = editorKey(ui.settings, k);
    if (r === 'quit') quit();
    else if (r === 'close') { ui.mode = 'room'; ui.settings = null; }
    else if (r === 'save') saveSettings();
    else if (r === 'edit') flash(openInBackground());
    else if (r?.preview) playSound(r.preview);
    else if (r?.flash) flash(r.flash);
  };

  const onKey = (k) => {
    if (ui.mode === 'settings') return settingsKey(k);
    if (k === '\x03' || (k === 'q' && ui.mode !== 'dress')) return quit();
    if (ui.mode === 'dress') {
      const d = ui.dress;
      const slot = SLOTS[d.slot];
      const cycle = (n) => {
        const opts2 = slot.options;
        d.look[slot.key] = opts2[(opts2.indexOf(d.look[slot.key]) + n + opts2.length) % opts2.length];
      };
      if (k === '\x1b[A' || k === 'k') d.slot = (d.slot + SLOTS.length - 1) % SLOTS.length;
      else if (k === '\x1b[B' || k === 'j') d.slot = (d.slot + 1) % SLOTS.length;
      else if (k === '\x1b[D' || k === 'h') cycle(-1);
      else if (k === '\x1b[C' || k === 'l') cycle(1);
      else if (k === 'r') d.look = defaultLook(`${d.key}:${Date.now()}`, true);
      else if (k === 'a') d.scope = d.scope === 'agent' ? 'project' : 'agent';
      else if (k === 'c') copyCode();
      else if (k === 'p') pasteCode();
      else if (k === 's' || k === '\r') saveDress();
      else if (k === '\x1b' || k === 'q') ui.mode = 'room';
      return;
    }
    if (ui.mode === 'recap') {
      if (k === 'r' || k === '\x1b') ui.mode = 'room';
      return;
    }
    if (k === '\x1b[D' || k === 'h') moveSel('left');
    else if (k === '\x1b[C' || k === 'l') moveSel('right');
    else if (k === '\x1b[A' || k === 'k') moveSel('up');
    else if (k === '\x1b[B' || k === 'j') moveSel('down');
    else if (k === 'v') { ui.view = NEXT_VIEW[ui.view] || 'room'; ui.scroll = 0; }
    else if (k === '+' || k === '=') zoomBy(1);
    else if (k === '-' || k === '_') zoomBy(-1);
    else if (k === 'd') openDress();
    else if (k === '\r' || k === '\n') jump();
    else if (k === 'c') { ui.settings = openEditor(raw, opts.overrides); ui.mode = 'settings'; }
    else if (k === 'r') { ui.mode = 'recap'; loadStats(); }
    else if (k === 'n') { ui.notify = !ui.notify; flash(`Notifications ${ui.notify ? 'on' : 'off'}`); }
    else if (k === 't') { ui.history = !ui.history; flash(`History strip ${ui.history ? 'on' : 'off'}`); }
    else if (k === 'T') { ui.themeTouched = true; cycleTheme(); }
    else if (k === 'R') restart();
  };

  let pollTimer, drawTimer, watcher, updateTimer;
  // R: start a fresh PixelOps with the same arguments (picks up updated code).
  const restart = () => {
    clearInterval(pollTimer);
    clearInterval(drawTimer);
    clearInterval(updateTimer);
    watcher?.close();
    out.write('\x1b[0m\x1b[?25h\x1b[?1049l');
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.removeAllListeners('data');
    process.stdin.pause();
    const child = spawn(process.execPath, process.argv.slice(1), { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code ?? 0));
  };
  const quit = () => {
    clearInterval(pollTimer);
    clearInterval(drawTimer);
    watcher?.close();
    out.write('\x1b[0m\x1b[?25h\x1b[?1049l');
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.exit(0);
  };

  out.write('\x1b[?1049h\x1b[?25l\x1b[2J');
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data) => {
    const keys = data.match(/\x1b\[[A-D]|\x1b|[\s\S]/g) || [];
    for (const k of keys) onKey(k);
    draw();
  });
  out.on('resize', () => { prev = []; out.write('\x1b[2J'); draw(); });
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);
  process.on('uncaughtException', (e) => {
    out.write('\x1b[0m\x1b[?25h\x1b[?1049l');
    console.error(e);
    process.exit(1);
  });

  checkAlerts();
  const startTimers = () => {
    clearInterval(pollTimer);
    clearInterval(drawTimer);
    pollTimer = setInterval(() => {
      try {
        agents = source.poll();
        checkAlerts();
      } catch {}
    }, cfg.pollMs);
    drawTimer = setInterval(() => { ui.frame++; draw(); }, Math.round(1000 / cfg.fps));
  };
  startTimers();
  // Update banner: our own code changed on disk, or npm has a newer release.
  const stamp = codeStamp();
  updateTimer = setInterval(() => { if (!ui.update && codeStamp() > stamp) ui.update = 'local'; }, 3000);
  if (cfg.updateCheck !== false && !opts.snapshot) npmUpdate(pkgVersion()).then((v) => { ui.npmLatest = v; }).catch(() => {});
  watcher = watchConfig(({ raw: next, error }) => {
    if (error) return flash(`config.json has an error: ${error}`);
    if (JSON.stringify(next) === JSON.stringify(raw)) return; // our own save
    reloadFrom(next);
    flash('Settings reloaded');
  });
  try { readRawStrict(); } catch (e) { flash(`config.json has an error: ${e.message}`); }
  setTimeout(loadStats, 1500);
  // Demo: cycle the themes now and then until someone presses T.
  if (opts.demo && cfg.demoThemeCycleSec > 0) {
    setInterval(() => { if (!ui.themeTouched && ui.mode === 'room') cycleTheme(false); }, cfg.demoThemeCycleSec * 1000);
    flash('Demo · v switches room / office map / list · T cycles themes · +/- zoom');
  }
  draw();
}
