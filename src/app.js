// The interactive room: polling, drawing, keys, alerts and the dress-up screen.

import { loadConfig, saveRaw } from './config.js';
import { Tracker, NEEDS_YOU, ACTIVE } from './sessions.js';
import { Demo, DEMO_LOOKS } from './demo.js';
import { Screen, drawRoom, drawList, drawDressUp, drawRecap, layoutRoom } from './render.js';
import { SLOTS, resolveLook, subagentLook, defaultLook, isUnlocked, lockedAt, encodeLook, decodeLook, findCode, lockedItems } from './looks.js';
import { copyText, pasteText } from './share.js';
import { alert } from './notify.js';
import { hooksInstalled } from './hooks.js';
import { computeStats, cachedTotalTurns } from './stats.js';
import { jumpTo } from './jump.js';
import { getTheme, nextTheme } from './themes.js';
import { PetPark, parsePets } from './pets.js';
import { openEditor, editorKey, editedValues, applyEdits, readRawStrict, sanitize, configFrom, openInBackground, playSound, watchConfig } from './settings.js';
import { drawSettings } from './settings-view.js';

export function makeLookFor(cfg, demo) {
  const looks = demo ? { ...DEMO_LOOKS, ...cfg.looks } : cfg.looks;
  const c = { ...cfg, looks };
  return (a) => {
    const look = resolveLook(c, a.projectKey);
    return a.isSub ? subagentLook(look) : look;
  };
}

export function renderFrame(cols, rows, agents, ui, lookFor) {
  const scr = new Screen(cols, rows);
  if (ui.mode === 'dress') drawDressUp(scr, ui.dress, ui);
  else {
    if (ui.view === 'list' || cols < 28) drawList(scr, agents, ui, lookFor);
    else drawRoom(scr, agents, ui, lookFor);
    if (ui.mode === 'recap') drawRecap(scr, ui.stats, ui);
    if (ui.mode === 'settings' && ui.settings) drawSettings(scr, ui.settings, ui);
  }
  return scr.lines();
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
  };
  // Demo shows off a whole pet family unless the config names its own pets.
  const petKinds = parsePets(opts.demo && raw.pets === undefined && !opts.overrides?.pets ? cfg.demoPets : cfg.pets, cfg.petsMax);
  ui.pets = petKinds.length ? new PetPark(petKinds, 7) : null;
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

  const loadStats = () => {
    if (ui.statsLoading) return;
    ui.statsLoading = true;
    computeStats(cfg).then((s) => { ui.stats = s; }).catch(() => {}).finally(() => { ui.statsLoading = false; });
  };

  const openDress = () => {
    const a = agents[ui.sel];
    if (!a) return flash('No agent selected');
    const look = lookFor({ ...a, isSub: false });
    ui.dress = { key: a.projectKey, name: a.name, look, slot: 0, turns: ui.stats?.totals.turns ?? cachedTotalTurns() };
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
    raw.looks = { ...(raw.looks || {}), [d.key]: d.look };
    saveRaw(raw);
    ({ cfg } = loadConfig(opts.overrides));
    ui.cfg = cfg;
    lookFor = makeLookFor(cfg, opts.demo);
    ui.mode = 'room';
    flash(`Saved look for ${d.name}`);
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
    if (ui.view === 'list' || dir === 'left' || dir === 'right') {
      const d = dir === 'left' || dir === 'up' ? -1 : 1;
      ui.sel = (ui.sel + d + agents.length) % agents.length;
      return;
    }
    const rows = layoutRoom(agents, out.columns || 100);
    const r = rows.findIndex((row) => row.some((it) => it.i === ui.sel));
    const cur = rows[r]?.find((it) => it.i === ui.sel);
    const target = rows[r + (dir === 'up' ? -1 : 1)];
    if (!cur || !target) return;
    const best = target.reduce((b, it) => (Math.abs(it.x - cur.x) < Math.abs(b.x - cur.x) ? it : b));
    ui.sel = best.i;
  };

  // Live config: swap in a new cfg everywhere it is used.
  const applyCfg = (next) => {
    const old = cfg;
    cfg = next;
    ui.cfg = cfg;
    source.cfg = cfg;
    lookFor = makeLookFor(cfg, opts.demo);
    if (JSON.stringify(old.notify) !== JSON.stringify(cfg.notify)) ui.notify = cfg.notify.needsYou || cfg.notify.done || cfg.notify.loop;
    if (old.showHistory !== cfg.showHistory) ui.history = cfg.showHistory;
    if (old.view !== cfg.view) { ui.view = cfg.view; ui.scroll = 0; }
    if (old.pollMs !== cfg.pollMs || old.fps !== cfg.fps) startTimers();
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
    else if (k === 'v') { ui.view = ui.view === 'room' ? 'list' : 'room'; ui.scroll = 0; }
    else if (k === 'd') openDress();
    else if (k === '\r' || k === '\n') jump();
    else if (k === 'c') { ui.settings = openEditor(raw, opts.overrides); ui.mode = 'settings'; }
    else if (k === 'r') { ui.mode = 'recap'; loadStats(); }
    else if (k === 'n') { ui.notify = !ui.notify; flash(`Notifications ${ui.notify ? 'on' : 'off'}`); }
    else if (k === 't') { ui.history = !ui.history; flash(`History strip ${ui.history ? 'on' : 'off'}`); }
    else if (k === 'T') { ui.themeTouched = true; cycleTheme(); }
  };

  let pollTimer, drawTimer, watcher;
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
    flash('Demo · T cycles room themes · pets wander the floor');
  }
  draw();
}
