# PixelOps

Cute pixel characters for every Claude Code session, right in your terminal. See which agent needs you at a glance.

![PixelOps characters in every state](docs/sprites.png)

PixelOps watches the transcripts Claude Code already writes and gives each session its own little character at a desk. They type while editing, read while searching, wave when they need your approval, and fall asleep when idle. Put it in a tmux pane, a terminal split or a spare monitor.

```sh
npx pixelops          # open the room
npx pixelops --demo   # see every state without any sessions
```

Requires Node.js 18+ and a truecolor terminal (iTerm2, Ghostty, WezTerm, Kitty, Alacritty, VS Code, Windows Terminal, recent macOS Terminal). No dependencies.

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

Press `d` on a character to open the dress-up screen. You can change hair style and colour, skin tone, eye colour, outfit and its colour, accessory, and desk buddy. Looks are saved per project folder, so the same project is always the same character. Projects you haven't dressed get a random but stable look.

Some items unlock as your agents finish turns: crown (10), wizard hat (50), space suit (100), ghost buddy (250). Press `r` for today's recap and unlock progress.

## Keys

`←→↑↓` select · `d` dress up · `v` room / list view · `r` recap · `n` notifications on/off · `t` history strip on/off · `q` quit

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

## Configuration

Settings live in `~/.config/pixelops/config.json`. Every key is optional:

```json
{
  "approvalWaitSec": 6,
  "approvalExemptTools": ["Bash", "BashOutput", "Agent", "Task"],
  "sleepAfterMin": 10,
  "leaveAfterMin": 60,
  "subagentLingerSec": 90,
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
  "notify": { "needsYou": true, "done": true, "loop": true },
  "sound": { "needsYou": true, "done": false, "loop": true },
  "soundNames": { "needsYou": "Ping", "done": "Glass", "loop": "Basso" },
  "looks": {
    "/Users/you/code/api": { "hair": "pigtails", "hairColor": "pink", "outfit": "hoodie", "outfitColor": "mint", "accessory": "headphones", "buddy": "cat" }
  }
}
```

`contextLimits` maps part of a model id to its window size and wins over the other two limits. `loopExemptTools` are tools that are expected to repeat (polling a background shell). `historyMax` caps how many state changes are kept per agent.

Flags override some of these for one run: `--approval <sec>`, `--window <min>`, `--no-notify`, `--dir <path>`, `--list`.

## How it works

PixelOps reads `~/.claude/projects/**/*.jsonl` (plus `subagents/`), and only reads the bytes added since the last check. It tracks which tool calls have started and not yet returned, and the newest open call sets the state. It is read-only and never touches your sessions. Stats for the recap are cached in `~/.pixelops/`.

## License

MIT
