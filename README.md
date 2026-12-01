# PixelOps

Cute pixel characters for every Claude Code session, right in your terminal. See which agent needs you at a glance.

![PixelOps characters in every state](docs/sprites.png)

PixelOps watches the transcripts Claude Code already writes and gives each session its own little character at a desk. They type while editing, read while searching, wave when they need your approval, and fall asleep when idle. Sessions from the same repo share a room, and `v` opens a top-down map of the whole office where the characters walk between their desks, the meeting table, the lounge and the front door. Put it in a tmux pane, a terminal split or a spare monitor.

## Install

You need Node.js 18 or newer, Claude Code, and a truecolor terminal (iTerm2, Ghostty, WezTerm, Kitty, Alacritty, VS Code or Cursor with GPU acceleration on, Windows Terminal, recent macOS Terminal). PixelOps has no dependencies.

```sh
npx pixelops                  # try it without installing
npx pixelops --demo           # see every state without any sessions

npm i -g pixelops             # install the `pixelops` command
pixelops                      # open the room
pixelops install-statusline   # optional: a pet in Claude Code's own status line
pixelops install-hooks        # optional: exact "needs approval" and "done" states
```

To run the latest code from GitHub instead of the npm release:

```sh
npm i -g github:Manasvi-247/PixelOps
# or
git clone https://github.com/Manasvi-247/PixelOps.git && cd PixelOps && node bin/pixelops.js
```

PixelOps shows the Claude Code sessions on the machine it runs on (it reads `~/.claude/projects`). Pets, looks and settings are per machine, in `~/.config/pixelops/`.

## Agent states

Each state has its own animation, so you can read the room without reading text.

| State | Detected when | Animation | Needs you |
| --- | --- | --- | --- |
| typing | Edit / Write / MultiEdit / NotebookEdit running | hands tap the keys, laptop glows green | no |
| reading | Read / Grep / Glob / LS / WebFetch / WebSearch running | holds a book, pages flip | no |
| running | Bash running | laptop glows orange | no |
| thinking | the model is generating, no tool open | thought bubble with animated dots, eyes look up | no |
| delegating | an Agent / Task subagent is running | arrow bubble, subagent desk beside it | no |
| **has a question** | AskUserQuestion / ExitPlanMode is waiting | waves, bouncing blue `?` bubble | **yes** |
| **needs approval** | a tool call made no progress for `approvalWaitSec`, or a permission hook event arrived | waves, bouncing yellow `!` bubble | **yes** |
| **stuck in a loop** | the same tool call repeated `loopRepeatAfter` (5) times, or the same Bash command failed `loopFailRepeatAfter` (3) times in a row | hands on its head, rocking, dizzy eyes and a wailing mouth, circling stars, orange `↻ looping` label | **yes** (its own alert and sound) |
| done | the turn ended | happy eyes, stretch, heart bubble | no (separate "done" notification) |
| idle | the turn was interrupted | sits quietly | no |
| asleep | no activity for `sleepAfterMin` | head down, eyes closed, floating Zz, laptop off | no |

**Needs you** means approvals and questions only. You get a desktop notification and a chime. Finished turns get their own softer notification, and each kind can be turned off on its own.

On top of the state, characters can show:

- **Sweating / dizzy:** `moodSweatAfter` (3) failed tool calls in a row make the character sweat, and `moodDizzyAfter` (5) make it dizzy, with stars circling its head.
- **Looping:** the same tool call with the same input `loopRepeatAfter` (5) times in a row, or the same Bash command failing `loopFailRepeatAfter` (3) times in a row, marks the agent as stuck. It puts its hands on its head and rocks, goes dizzy, gets an orange `↻ looping` label, and you get one notification when it starts.
- **Shared files:** if two sessions edit the same file within `conflictWindowMin` (15) minutes, both get a red `! shared` label and a warning line.
- **Subagents** sit at small desks beside their parent.

### Context, tokens and running time

Every tile has a small context meter, `ctx ▰▰▰▱▱ 62%`, that turns yellow at `contextWarnPct` (60) and red at `contextHighPct` (85). Context used is the input, cache-creation and cache-read tokens of the latest model response. The window is 200k by default, or 1M when the model id contains `[1m]` or usage has gone past 200k. You can set the limit per model with `contextLimits`.

The list view, `pixelops who` and the MCP server also show output tokens and running time.

These numbers are approximate. On first sight PixelOps only reads the last 256 KB of each transcript, so output tokens count from there and running time starts at the earliest timestamp it saw. A 1M-context session that is still under 200k shows its percentage of 200k, because transcripts do not always say which window the model has.

### History strip

Next to the meter, each agent has a tiny strip of the last `historyMinutes` (10) minutes. Each cell is a slice of time, coloured by the state the agent spent most of that slice in, so you can see at a glance who has been waiting on you, who has been running tests, and who just woke up. `·` means no data yet. History is kept in memory while PixelOps runs. Press `t` to hide it, which shows output tokens in its place.

## Dress them up

Press `d` on a character to open the dress-up screen. You can change hair style and colour, skin tone, eye colour, outfit and its colour, accessory, and desk buddy. Looks are saved per project folder, so the same project is always the same character. Projects you haven't dressed get a random but stable look, and `r` in the dress-up screen rolls a new random one.

### Wardrobe

| Slot | Options |
| --- | --- |
| Hair style | bob, long, pigtails, spiky, bun, buzz, ponytail, afro, curly |
| Hair colour | brown, black, blonde, ginger, pink, lavender, mint, sky, white |
| Skin tone | porcelain, light, tan, brown, deep |
| Eye colour | brown, blue, green, violet |
| Outfit | hoodie, tee, overalls, sweater, suit, spacesuit, santa, pumpkin, raincoat |
| Outfit colour | red, orange, yellow, mint, teal, sky, navy, purple, pink, grey |
| Accessory | none, glasses, headphones, catears, bow, beanie, flower, crown, wizard, santahat, antlers, witchhat, bunnyears, partyhat, sunglasses, halo |
| Desk buddy | none, cat, plant, mug, duck, ghost, bunny, frog, cactus |

The santa, pumpkin and raincoat outfits have their own colours, so they ignore the outfit colour. Antlers come with a red nose.

Some items unlock as your agents finish turns: crown (10), frog buddy (25), wizard hat (50), space suit (100), ghost buddy (250), halo (500). Press `r` for today's recap and unlock progress.

### Seasonal hats

Characters you haven't dressed put on a seasonal accessory at the right time of year: a santa hat or antlers in December, a party hat on New Year's Eve and New Year's Day, a witch hat in the last week of October, and bunny ears in spring (20 March to 20 April). Saved looks are never changed. Set `"seasonal": false` to turn this off, or change the dates and hats with `seasons`:

```json
{
  "seasonal": true,
  "seasons": [
    { "from": "12-31", "to": "01-01", "accessories": ["partyhat"] },
    { "from": "12-01", "to": "12-30", "accessories": ["santahat", "antlers"] },
    { "from": "10-24", "to": "10-31", "accessories": ["witchhat"] },
    { "from": "03-20", "to": "04-20", "accessories": ["bunnyears"] }
  ]
}
```

Dates are `MM-DD` and inclusive. The first season that matches wins, and a range can wrap past the new year. Each project always gets the same pick from the list.

### Share a look

Every look has a short code like `px1-54034502j`. In the dress-up screen the current code is shown under the options:

- `c` copies the code to the clipboard (pbcopy on macOS, wl-copy, xclip or xsel on Linux). If none of them is installed, the code is just shown.
- `p` pastes a code from the clipboard into the preview. Press `s` to keep it. The code can be inside other text, like a chat message.

From the command line:

```sh
pixelops look px1-54034502j                        # preview it in a few states
pixelops look px1-54034502j --apply ~/code/api     # save it for that project
pixelops look --export ~/code/api                  # print the code of a project's current look
```

Locked items in a code can be previewed but not saved until you unlock them. Codes are versioned (`px1-`), so codes made today keep working when new items are added.

## Rooms, the office map and sizes

`v` cycles three views: **room** → **map** → **list**. Start in one with `--view room|map|list` or the `view` setting.

### Rooms

In the room view, sessions are grouped into rooms by project: sessions in the same git repo (or the same folder, outside a repo) share a room, and subagents always sit with their parent. Each room is a framed panel with a wall strip on top, a name plate with the folder name (`terminal`, `bounty`...) and the desks inside. Rooms flow left to right and wrap to fill the screen, the last row of rooms stretches to the bottom so the pet has a floor to walk on, and scrolling keeps the selected agent in view. Decorations and the pet stay inside the rooms and never cover text.

- `"roomsBy": "none"` goes back to a single grid of desks.
- `"roomNames"` renames rooms, by full path or folder name: `{ "terminal": "PixelOps HQ", "/Users/you/code/api": "API" }`.

### The office map

The map is a top-down floor plan, like a tiny pixel office. It is sized to your agents (a desk for each session plus one spare, a sofa seat for everyone who is done, a bed for everyone asleep) and centred on screen, so a couple of sessions get a cosy little office rather than a big empty one. Each room has a quiet label on its wall:

| Room | What it means |
| --- | --- |
| **Work** | typing, reading, running, thinking and idle agents, at their desks. Desks are grouped by project (the same grouping as the room view) and each group has a sign with the project name, like `terminal` or `bounty` |
| **Meeting** | an agent that is delegating, with its subagents sitting around the table |
| **Lounge · done & asleep** | finished agents on the sofas, sleeping agents in the beds |
| **Hall · needs you** | agents with a question or waiting for approval, on the yellow mat by the door. New sessions arrive and finished ones leave through the front door |

The work room has light desks with a monitor and a chair each, bookshelves, windows, a clock and plants; the meeting room a table and a whiteboard; the lounge a carpet, sofas, beds and pictures; the hall a soft checkered floor, a water cooler and the mat. Floors are kept quiet so the characters stand out.

Rename the labels with `mapRoomNames` (by room id: `work`, `meeting`, `lounge`, `hall`; missing ones keep the default) or hide them with `"mapRoomLabels": false`:

```json
{ "mapRoomNames": { "lounge": "Chill zone", "hall": "Front desk" } }
```

Walls have door openings between the rooms. Every session is a small top-down character built from its look (hair style and colour, skin, outfit colour, a hint of its accessory) with walk frames in four directions. Characters find their way through the doors with a path search and walk to a spot that matches their state:

| State | Where they go |
| --- | --- |
| typing / reading / running | sit at their desk in their project's group, the monitor glows in the state colour |
| thinking | pace beside their desk with a thought bubble |
| idle | stand at their desk |
| delegating | sit at the meeting table; their subagents (smaller characters) sit around it |
| has a question / needs approval | walk to the mat by the door and wave, with a bouncing `?` or `!` |
| stuck in a loop | walk in small circles by their desk, hands on their head, stars spinning |
| done | sit on a lounge sofa with a heart (one seat each) |
| asleep | nap in a lounge bed with floating Zz |

New sessions come in through the front door and finished ones walk out of it. The pet wanders between the rooms, sits by the mat when someone needs you and naps in the lounge when everyone sleeps. Colours follow the theme (`T`).

On terminals at least 90 columns wide a roster on the right lists every agent with its face, name, state and context use; the selected one is highlighted. `←→↑↓` move through the roster, `enter` jumps to the session and `d` dresses it up, like in the other views. The selected character gets a ring under its feet and a name tag (above its head, or below when that would cover someone), and the line under the map shows what it is doing. When the office is bigger than the screen, the map follows the selected agent.

### Sizes and zoom

`+` and `-` (or `=`) change the size:

- in the room view, `-` switches to **small** characters: a compact sprite with the same wardrobe and two text rows (name, then state and a short context meter), so about twice as many agents fit. `+` goes back to normal. Setting: `"size": "small" | "normal"`, flag `--size small`. When the rooms would not fit on screen at normal size, the room view switches to small by itself, so no room is left looking empty below the fold (`"autoSize": false` turns that off).
- in the map, `+` doubles the pixels (zoomed in, following the selected agent) and `-` shows the whole office again. Setting: `"mapZoom": 1 | 2`.

Both are saved to your config when you change them, unless `"saveSize": false`.

## Room themes and pets

![The PixelOps pets: puppy, cat and bunny, full size (room and map) on top and petite (status line) below](docs/pets.png)

Full size in the room and map (top), petite in the Claude Code status line (bottom).

Press `T` (shift-t) to cycle the room theme, or start with `--theme <name>`:

| Theme | Look |
| --- | --- |
| `office` (default) | the classic room on your terminal's own background, with a window, plants, a clock and a bookshelf in free space |
| `cafe` | warm wooden walls and counters, a string of twinkling bulbs, hanging lamps, a chalkboard menu, a coffee machine and cake |
| `space` | a twinkling starfield, metallic consoles with blinking lights, a ringed planet, a moon and a rocket |
| `night` | a dark blue room, a moon in the window, glowing desk lamps and a floor lamp |

Decorations only go where they fit between the desks, so they never cover an agent or its text. Themes with a background fill the whole room and recolour the text so it stays readable. The theme you pick with `T` is saved to your config (turn that off with `"saveTheme": false`), and `"themeDecor": false` hides the decorations.

One pet lives in the office. In the room view it wanders the floor of the rooms (or in front of the desks when a room is full): it walks, sits, hops and naps, trots over to sit beside an agent that needs you, and curls up to sleep when every agent is asleep. It never walks over text. In the map it walks between the rooms. Choose it with `pet` (also in the `c` settings box):

```json
{ "pet": "dog" }
```

Kinds are `cat` (default), `dog` and `bunny`, or `none`. `--pet dog` overrides it for one run. Older configs with a `pets` list keep working: the first kind in the list becomes the pet. The demo switches themes every `demoThemeCycleSec` (30) seconds until you press `T`.

## Keys

`←→↑↓` select · `enter` jump to its terminal · `d` dress up · `v` room / map / list view · `+` / `-` bigger / smaller (map: zoom) · `c` settings · `T` next room theme · `r` recap · `n` notifications on/off · `t` history strip on/off · `R` restart · `q` quit

In the dress-up screen: `↑↓` choose a slot · `←→` change it · `r` random · `c` copy look code · `p` paste look code · `s` save · `esc` cancel

### Update banner

When PixelOps' own files change while it is running (you pulled or edited the code), the header shows **PixelOps was updated · R to restart**, and `R` restarts it in place with the same options. Once a day it also asks npm for the latest release and, when a newer one is out, shows **PixelOps 0.x.y is out · npm i -g pixelops**. Set `"updateCheck": false` to skip the npm check.

## Jump to an agent

Select a character and press `enter` to switch to the terminal that session runs in, so you can approve or answer right away. From a shell:

```sh
pixelops jump api-server         # by name (or part of it)
pixelops jump 3f2a               # by session id prefix
pixelops jump                    # list which terminal every session runs in
pixelops jump api --dry-run      # show where it runs without switching
```

PixelOps finds the running `claude` process for the session. Claude Code's own `~/.claude/sessions/<pid>.json` files give the exact session id; without them it matches the working folder and picks the newest process, and tells you when that was a guess. Then it looks at the process's terminal:

| Where the session runs | What happens |
| --- | --- |
| tmux | selects the window and pane, and switches your tmux client to it |
| iTerm2 | selects the window, tab and pane by tty, and brings iTerm2 to the front |
| Terminal.app | selects the tab by tty, and brings its window to the front |
| Ghostty, VS Code, Cursor, WezTerm, kitty, others | brings the app to the front and tells you the tty, since there is no API to pick a tab |
| Claude desktop app, IDE or SDK sessions | brings the app to the front if it can, with a message |

macOS may ask once whether your terminal can control iTerm2 or Terminal. On Linux, tmux works and other terminals get a message. Subagents jump to their parent session.


## Status line for tmux and shell prompts

```sh
pixelops --line            # ◉ 3 working · ! 1 needs you · ♥ 2 done
pixelops --line --plain    # no colours (also when NO_COLOR is set)
pixelops --line --tmux     # tmux #[fg=...] colours
```

`pixelops line` works too. It does a single quick poll and exits. A `↻ n looping` part appears only when an agent is stuck.

In `~/.tmux.conf`:

```tmux
set -g status-interval 5
set -g status-right-length 80
set -g status-right '#(pixelops --line --tmux) '
```

If you run PixelOps through npx, use the full path from `which pixelops` after `npm i -g pixelops`, since npx is too slow for a status bar. In a zsh prompt, use plain output so zsh can measure it: `RPROMPT='$(pixelops --line --plain)'` with `setopt prompt_subst`.

## A pet in Claude Code's status line

PixelOps can put a little pixel pet at the bottom of Claude Code itself, next to a summary of your agents:

![The status line puppy: running sideways, facing you, licking, and running back](docs/statusline-pet.png)

The puppy runs sideways across the track, stops and looks at you, licks twice, then turns and runs back the other way.

```sh
npm i -g pixelops              # once
pixelops install-statusline    # shows the change, asks, backs up, writes it
pixelops uninstall-statusline  # removes it again
```

`install-statusline` sets `statusLine` in `~/.claude/settings.json` (a backup is saved as `settings.json.pixelops-backup`). If you already have a status line, it shows it and asks before replacing it. Install PixelOps globally first: the status line runs on every refresh, and `npx` would be too slow and its cache can be cleared.

The installer sets `refreshInterval: 1`, so Claude Code reruns the status line every second and the pet keeps moving even when the session is quiet. Without it, Claude Code only refreshes on events (new messages, tool calls), so the pet would only move while Claude works. When an agent needs you it runs to the end of the track and sits facing you, and it naps when every agent is asleep. It shows your `pet` (cat, dog or bunny) as a petite 4-row sprite: it runs sideways across the track, stops to look at you and lick, then turns and runs back.

To set it up by hand instead, add this to `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "pixelops statusline", "refreshInterval": 1 }
```

Options go under `statusline` in the config: `style` (`"pixel"`, the default, four rows tall, or `"emoji"`, one line), `width` (track length in cells), `stride` (columns per step, default 3), `stepMs` (minimum time between steps, default 700) and `showPet` (`false` shows only the summary). The pet itself is the same `pet` setting as the room.

## Exact states with hooks (optional)

By default, "needs approval" is a guess: a tool call that makes no progress for 6 seconds. For exact signals, install the hooks:

```sh
npx pixelops install-hooks     # shows the change and asks first
npx pixelops uninstall-hooks
```

This adds a `Notification` and a `Stop` hook to `~/.claude/settings.json` (with a backup). The hook only appends one line to `~/.pixelops/events.jsonl`. It never blocks or changes what Claude does.

## Let agents see each other

When you run several agents in parallel, they can check what the others are doing before they edit:

```sh
pixelops who                  # every session: state, current file, recent edits, context, loops
pixelops who --json
pixelops who --file src/auth.ts   # is anyone else editing this?
```

`who --json` and the MCP tool `list_agents` include `looping`, `loop`, `model`, `context` (`used`, `limit`, `percent`), `outputTokens` and `runningSeconds` for each session.

Or give agents the MCP server, which has the tools `list_agents` and `check_file`:

```sh
claude mcp add pixelops -- npx pixelops mcp
```

## Settings

Press `c` in the room or list view to open the settings box. Settings are grouped (Alerts, Agents, Moods & loops, Context, Display, Timing), and the selected one's help text and the config file path are shown at the bottom.

| Key | Does |
| --- | --- |
| `↑↓` | select a setting |
| `←→` | change it: numbers step within their range, on/off toggles, choices cycle |
| `enter` | toggle an on/off setting |
| `x` | back to the default |
| `s` | save to `config.json` |
| `e` | open `config.json` in your editor |
| `esc` / `c` | close (asks once if there are unsaved changes) |

Changing a chime plays it as a preview on macOS. Lists and per-model limits (`approvalExemptTools`, `loopExemptTools`, `contextLimits`) are edited in the file. Saving writes only values that differ from the defaults and keeps everything else in the file, including your saved looks. `e` launches GUI editors (Cursor, VS Code, `open`); if `$EDITOR` is a terminal editor like vim, run `pixelops config --edit` in another terminal.

From the command line:

```sh
pixelops config                        # every setting, changed ones marked: approvalWaitSec  10  (default 6)
pixelops config --json                 # the effective config as JSON
pixelops config get sound.done
pixelops config set approvalWaitSec 10 # numbers, true/false/on/off, lists as a,b or JSON
pixelops config set soundNames.done Hero
pixelops config reset approvalWaitSec  # remove it from the file so the default applies
pixelops config --edit                 # open the file in $VISUAL / $EDITOR (or cursor, code, open, xdg-open)
```

Values are checked against their allowed range or choices, and unknown keys get a "did you mean" hint.

**Live reload:** the running app watches `config.json`. Save it from any editor (or `pixelops config set` in another terminal) and the room picks up the change right away with a "Settings reloaded" note. If the file has a JSON error, PixelOps keeps the previous settings and shows the error instead. Values outside their allowed range fall back to the default.

## Configuration

Settings live in `~/.config/pixelops/config.json` (or `$PIXELOPS_CONFIG_DIR/config.json`). Every key is optional:

```json
{
  "approvalWaitSec": 6,
  "approvalExemptTools": ["Bash", "BashOutput", "Agent", "Task"],
  "sleepAfterMin": 10,
  "leaveAfterMin": 60,
  "subagentLingerSec": 10,
  "conflictWindowMin": 15,
  "moodSweatAfter": 3,
  "moodDizzyAfter": 5,
  "contextLimit": 200000,
  "contextLimitLarge": 1000000,
  "contextLimits": { "claude-some-model": 500000 },
  "contextWarnPct": 60,
  "contextHighPct": 85,
  "loopRepeatAfter": 5,
  "loopFailRepeatAfter": 3,
  "loopExemptTools": ["BashOutput"],
  "showHistory": true,
  "historyMinutes": 10,
  "historyMax": 200,
  "pollMs": 500,
  "scanMs": 5000,
  "fps": 8,
  "includeSubagents": true,
  "view": "room",
  "theme": "office",
  "saveTheme": true,
  "themeDecor": true,
  "roomsBy": "project",
  "roomNames": { "terminal": "PixelOps HQ" },
  "size": "normal",
  "autoSize": true,
  "updateCheck": true,
  "mapZoom": 1,
  "mapRoomLabels": true,
  "mapRoomNames": { "lounge": "Chill zone" },
  "saveSize": true,
  "pet": "cat",
  "demoThemeCycleSec": 30,
  "notify": { "needsYou": true, "done": true, "loop": true },
  "sound": { "needsYou": true, "done": false, "loop": true },
  "soundNames": { "needsYou": "Ping", "done": "Glass", "loop": "Basso" },
  "jump": { "enabled": true, "terminals": ["tmux", "iterm", "terminal"], "activateFallback": true, "timeoutMs": 3000 },
  "seasonal": true,
  "clipboardTimeoutMs": 1000,
  "looks": {
    "/Users/you/code/api": { "hair": "pigtails", "hairColor": "pink", "outfit": "hoodie", "outfitColor": "mint", "accessory": "headphones", "buddy": "cat" }
  }
}
```

`contextLimits` maps part of a model id to its window size and wins over the other two limits. `loopExemptTools` are tools that are expected to repeat (polling a background shell). `historyMax` caps how many state changes are kept per agent. `jump.terminals` lists where `enter` may switch tabs (drop one to skip it), `jump.activateFallback` brings other apps to the front, and `jump.timeoutMs` limits each lookup command.
`contextLimits` maps part of a model id to its window size and wins over the other two limits. `loopExemptTools` are tools that are expected to repeat (polling a background shell). `historyMax` caps how many state changes are kept per agent. `seasonal` and `seasons` are described in [Seasonal hats](#seasonal-hats). `clipboardTimeoutMs` is how long copy and paste wait for the clipboard tool.

Flags override some of these for one run: `--approval <sec>`, `--window <min>`, `--no-notify`, `--dir <path>`, `--list`, `--view <room|map|list>`, `--size <normal|small>`, `--theme <name>`, `--pet <kind>`.

## How it works

PixelOps reads `~/.claude/projects/**/*.jsonl` (plus `subagents/`), and only reads the bytes added since the last check. It tracks which tool calls have started and not yet returned, and the newest open call sets the state. It is read-only and never touches your sessions. Stats for the recap are cached in `~/.pixelops/`.

## License

MIT
