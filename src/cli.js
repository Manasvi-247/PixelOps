// Command-line entry: parses flags and dispatches to the room, who, mcp, hooks or recap.

import fs from 'node:fs';
import { loadConfig, CONFIG_PATH, legacyPet } from './config.js';
import { THEME_NAMES, isTheme } from './themes.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `PixelOps ${pkg.version} - cute pixel characters for every Claude Code session.

Usage
  pixelops                    open the room (all sessions as pixel characters)
  pixelops --list             open in compact list view
  pixelops --view map         open the top-down office map
  pixelops --demo             fake agents cycling through every state
  pixelops --line             one status line for tmux / shell prompts, then exit
                              (also: pixelops line; add --plain or --tmux)
  pixelops who [--json]       print what every session is doing
  pixelops who --file <path>  is anyone else editing this file?
  pixelops recap              print today's recap and unlock progress
  pixelops jump <name|id>     switch to that session's terminal (tmux, iTerm2, Terminal)
  pixelops jump               list which terminal every session runs in
  pixelops install-hooks      exact approval/done states via Claude Code hooks
  pixelops uninstall-hooks    remove those hooks
  pixelops install-statusline a walking pet + agent summary in Claude Code's status line
  pixelops uninstall-statusline
                              remove that status line
  pixelops mcp                run the MCP server (list_agents, check_file)
  pixelops look <code>        preview a shared look code (like px1-54034502j)
  pixelops look <code> --apply <project-path>
                              save that look for a project folder
  pixelops look --export <project-path>
                              print the look code of a project's character
  pixelops config             show every setting (--json, get, set, reset, --edit)

Options
  --window <min>    minutes an idle session stays in the room (default 60)
  --approval <sec>  seconds without progress before "needs approval" (default 6)
  --no-notify       never send desktop notifications
  --dir <path>      transcripts folder (default ~/.claude/projects)
  --yes             skip the confirmation in install-hooks
  --plain           --line without colours
  --tmux            --line with tmux #[fg=...] colours
  --dry-run         jump: show where the session runs without switching
  --theme <name>    room theme: ${THEME_NAMES.join(', ')} (default office)
  --pet <kind>      the pet: cat, dog, bunny or none (default cat)
  --view <name>     start in the room, map or list view
  --size <size>     character size in the room view: normal or small

Keys:  arrows select · enter jump · d dress up · v room/map/list · +/- zoom · c settings · T theme · r recap · n notifications · t history · q quit
Dress up: c copy look code · p paste a look code · s save · esc cancel
Config: ${CONFIG_PATH}`;

function parse(argv) {
  const o = { cmd: null, flags: {}, args: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (!a.startsWith('-') && !o.cmd) o.cmd = a;
    else if (!a.startsWith('-') && o.cmd === 'jump' && !o.arg) o.arg = a;
    else if (a === '--dry-run') o.flags.dryRun = true;
    else if (a === '--demo') o.flags.demo = true;
    else if (a === '--list') o.flags.list = true;
    else if (a === '--line') o.flags.line = true;
    else if (a === '--plain') o.flags.plain = true;
    else if (a === '--tmux') o.flags.tmux = true;
    else if (a === '--snapshot') o.flags.snapshot = true;
    else if (a === '--json') o.flags.json = true;
    else if (a === '--yes' || a === '-y') o.flags.yes = true;
    else if (a === '--no-notify') o.flags.noNotify = true;
    else if (a === '--window') o.flags.window = Number(val());
    else if (a === '--approval') o.flags.approval = Number(val());
    else if (a === '--dir') o.flags.dir = val();
    else if (a === '--file') o.flags.file = val();
    else if (a === '--cols') o.flags.cols = Number(val());
    else if (a === '--rows') o.flags.rows = Number(val());
    else if (a === '--apply') o.flags.apply = val();
    else if (a === '--export') o.flags.export = val();
    else if (a === '--theme') o.flags.theme = val();
    else if (a === '--pet' || a === '--pets') o.flags.pet = val();
    else if (a === '--view') o.flags.view = val();
    else if (a === '--size') o.flags.size = val();
    else if (a === '-h' || a === '--help') o.cmd = 'help';
    else if (a === '-v' || a === '--version') o.cmd = 'version';
    else if (!a.startsWith('-') && o.cmd === 'look') o.args.push(a);
    else { o.cmd = 'help'; o.bad = a; }
  }
  return o;
}

export async function main(argv) {
  if (argv[0] === 'config') {
    const { runConfig } = await import('./settings.js');
    process.exitCode = runConfig(argv.slice(1));
    return;
  }
  const { cmd, flags, bad, arg, args } = parse(argv);
  const overrides = {};
  if (flags.window > 0) overrides.leaveAfterMin = flags.window;
  if (flags.approval > 0) overrides.approvalWaitSec = flags.approval;
  if (flags.dir) overrides.dir = flags.dir;
  if (flags.noNotify) overrides.notify = { needsYou: false, done: false, loop: false };
  if (flags.theme !== undefined) {
    if (!isTheme(flags.theme)) {
      console.error(`Unknown theme: ${flags.theme}. Try one of: ${THEME_NAMES.join(', ')}`);
      process.exit(1);
    }
    overrides.theme = flags.theme.toLowerCase();
  }
  if (flags.pet !== undefined) overrides.pet = legacyPet(flags.pet || 'none');
  for (const [flag, options] of [['view', ['room', 'map', 'list']], ['size', ['normal', 'small']]]) {
    if (flags[flag] === undefined) continue;
    const v = String(flags[flag]).toLowerCase();
    if (!options.includes(v)) {
      console.error(`Unknown ${flag}: ${flags[flag]}. Try one of: ${options.join(', ')}`);
      process.exit(1);
    }
    overrides[flag] = v;
  }

  switch (flags.line && !cmd ? 'line' : cmd) {
    case 'line': {
      const { runLine } = await import('./line.js');
      return runLine(loadConfig(overrides).cfg, { plain: flags.plain, tmux: flags.tmux });
    }
    case 'statusline': {
      const { runStatusline } = await import('./statusline.js');
      return runStatusline(loadConfig(overrides).cfg, { plain: flags.plain });
    }
    case 'install-statusline': {
      const { installStatusline } = await import('./statusline.js');
      return installStatusline({ yes: flags.yes });
    }
    case 'uninstall-statusline': {
      const { uninstallStatusline } = await import('./statusline.js');
      return uninstallStatusline();
    }
    case 'hook': {
      const { runHook } = await import('./hooks.js');
      return runHook();
    }
    case 'who': {
      const { runWho } = await import('./who.js');
      return runWho(loadConfig(overrides).cfg, { json: flags.json, file: flags.file });
    }
    case 'mcp': {
      const { runMcp } = await import('./who.js');
      return runMcp(loadConfig(overrides).cfg, pkg.version);
    }
    case 'jump': {
      const { runJump } = await import('./jump.js');
      return runJump(loadConfig(overrides).cfg, arg, { dryRun: flags.dryRun });
    }
    case 'install-hooks': {
      const { installHooks } = await import('./hooks.js');
      return installHooks({ yes: flags.yes });
    }
    case 'uninstall-hooks': {
      const { uninstallHooks } = await import('./hooks.js');
      return uninstallHooks();
    }
    case 'recap': {
      const { computeStats } = await import('./stats.js');
      const s = await computeStats(loadConfig(overrides).cfg);
      console.log(`Today: ${s.today.turns} turns finished · ${s.today.minutes} active minutes · ${s.today.files} files edited`);
      console.log(`All time: ${s.totals.turns} turns · ${s.totals.days} active days · ${s.streak} day streak`);
      for (const u of s.unlocks) console.log(`  ${s.totals.turns >= u.turns ? '★ unlocked' : `· ${s.totals.turns}/${u.turns}`}  ${u.label}`);
      return;
    }
    case 'look': {
      const { runLook } = await import('./share.js');
      return runLook(args, flags);
    }
    case 'version':
      return console.log(pkg.version);
    case 'help':
      if (bad) console.error(`Unknown option: ${bad}\n`);
      return console.log(HELP);
    case null: {
      if (!process.stdout.isTTY && !flags.snapshot) {
        console.error('PixelOps needs an interactive terminal. Try `pixelops who` for plain output.');
        process.exit(1);
      }
      const { runApp } = await import('./app.js');
      return runApp({ overrides, demo: flags.demo, list: flags.list, snapshot: flags.snapshot, cols: flags.cols, rows: flags.rows });
    }
    default:
      console.error(`Unknown command: ${cmd}\n`);
      console.log(HELP);
      process.exit(1);
  }
}
