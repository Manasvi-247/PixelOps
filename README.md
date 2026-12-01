# PixelOps

Cute pixel characters for every Claude Code session, right in your terminal. See which agent needs you at a glance.

![PixelOps characters in every state](docs/sprites.png)

PixelOps watches the transcripts Claude Code already writes and gives each session its own little character at a desk. They type while editing, read while searching, wave when they need your approval, and fall asleep when idle. Put it in a tmux pane, a terminal split or a spare monitor.

```sh
npx pixelops          # open the room
npx pixelops --demo   # see every state without any sessions
```

Requires Node.js 18+ and a truecolor terminal (iTerm2, Ghostty, WezTerm, Kitty, Alacritty, VS Code, Windows Terminal, recent macOS Terminal). No dependencies.

## What it shows

| State | When | Character |
| --- | --- | --- |
| typing | Edit / Write running | hands on the keyboard |
| reading | Read / Grep / Glob / Web running | reading a book |
| running | Bash running | laptop glows orange |
| thinking | the model is generating | thought bubble |
| delegating | a subagent is running | arrow bubble, subagent desk next to it |
| **needs approval** | a tool call stalled (likely a permission prompt) | waves, yellow `!` bubble |
| **has a question** | AskUserQuestion is waiting | waves, blue `?` bubble |
| done | the turn ended | happy stretch, heart bubble |
| asleep | idle for 10 minutes | head down, Zz |

**Needs you** means approvals and questions only. You get a desktop notification and a chime. Finished turns get their own softer notification, and each kind can be turned off on its own.

Characters also show:

- **Subagents** at small desks beside their parent.
- **Error moods:** 3 failed tool calls in a row make the character sweat, and 5 make it dizzy.
- **Shared files:** if two sessions edit the same file within 15 minutes, both get a red `!` and a warning line.

## Dress them up

Press `d` on a character to open the dress-up screen. You can change hair style and colour, skin tone, eye colour, outfit and its colour, accessory, and desk buddy. Looks are saved per project folder, so the same project is always the same character. Projects you haven't dressed get a random but stable look.

Some items unlock as your agents finish turns: crown (10), wizard hat (50), space suit (100), ghost buddy (250). Press `r` for today's recap and unlock progress.

## Keys

`←→↑↓` select · `d` dress up · `v` room / list view · `r` recap · `n` notifications on/off · `q` quit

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
pixelops who                  # every session: state, current file, recent edits
pixelops who --json
pixelops who --file src/auth.ts   # is anyone else editing this?
```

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
  "pollMs": 500,
  "fps": 8,
  "includeSubagents": true,
  "view": "room",
  "notify": { "needsYou": true, "done": true },
  "sound": { "needsYou": true, "done": false },
  "soundNames": { "needsYou": "Ping", "done": "Glass" },
  "looks": {
    "/Users/you/code/api": { "hair": "pigtails", "hairColor": "pink", "outfit": "hoodie", "outfitColor": "mint", "accessory": "headphones", "buddy": "cat" }
  }
}
```

Flags override some of these for one run: `--approval <sec>`, `--window <min>`, `--no-notify`, `--dir <path>`, `--list`.

## How it works

PixelOps reads `~/.claude/projects/**/*.jsonl` (plus `subagents/`), and only reads the bytes added since the last check. It tracks which tool calls have started and not yet returned, and the newest open call sets the state. It is read-only and never touches your sessions. Stats for the recap are cached in `~/.pixelops/`.

## License

MIT
