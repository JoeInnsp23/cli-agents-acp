# cli-agents-acp

Talk to other coding agents from inside Claude Code.

`acp` is a Claude Code plugin that puts a pane beside the chat with a tab for each agent session.
It speaks the [Agent Client Protocol](https://agentclientprotocol.com) to Antigravity, Kimi,
OpenCode, Claude Code and Codex, through a small local bridge it starts for itself.

## What you get

- **A tab per agent session.** Type to an agent, watch it work, and answer what it asks leave for in
  Claude Code's own question dialog. Each tab has the agent's model, effort and mode, and the
  agent's own slash commands.
- **Claude can drive it.** With the tools on, Claude starts an agent in a folder and a mode, hands
  it work, reads what it said, and runs the pane's commands, all where you can see it and step in.
- **Roundtables.** Seat two or more agents at one table and put a question to them. Each answers
  alone, then they discuss it among themselves, tagging one another with `@name`. Claude chairs:
  it puts a conclusion to their vote, checks any objection itself, and brings a split to you.
- **A files tab.** What changed in the folder, each file's diff, the tree, and a file as itself.
- **Nothing is lost.** Every tab is kept on disk as it goes. `/acp sessions` lists the earlier
  sessions for the folder, each under a short name, and reopens one with its agent taking up the
  conversation it had.

## Requirements

| You need | Why |
| --- | --- |
| Claude Code 2.1.335 or later, in a terminal, on macOS or Linux | The plugin is a hooks module, which older builds do not load. Check with `claude --version`. |
| Node.js 22 or later, with npm | The bridge runs on it, and the Claude and Codex adapters refuse an older Node. Check with `node --version`. |
| At least one agent, installed and signed in, on your `PATH` | Any of `agy` (Antigravity), `kimi`, `opencode`, `claude` and `codex`. The plugin brings no agent and no login of its own. |

## Set up

### 1. Install the plugin

At the prompt of a Claude Code session in a terminal:

```
/plugin install acp --marketplace JoeInnsp23/cli-agents-acp
```

Answer `y` to add the marketplace, then pick a scope. From a shell it is
`claude plugin install acp --marketplace JoeInnsp23/cli-agents-acp`.

### 2. Open your first tab

```
/acp agy Say hello
```

with any agent you have in place of `agy`. The first `/acp` installs the bridge's packages into
the plugin's data folder: about 80 MB, once for each version, with a notice while it does. The
pane then opens beside the chat with the agent's reply in its tab. `/acp` with nothing after it
lists the agents the plugin knows.

### If `/acp` is not recognised: switch function hooks on

A plugin like this one is code Claude Code runs, called a hooks module. Claude Code has been
turning hooks modules on for installed plugins gradually, so whether yours loads one can depend on
your version and your account. On a fresh install of 2.1.335 this plugin loaded with nothing set.
Where it does not, switch them on yourself.

Add one line to the `env` of your Claude Code settings, in `~/.claude/settings.json`:

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_FUNCTION_HOOKS": "1"
  }
}
```

If the file already has an `env` block, add the line to it. Or set it in your shell before
starting Claude Code, and in your shell's profile to keep it:

```
export CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1
```

Then start a new Claude Code session: a running one does not pick the change up. To see what
happened, `claude --debug` writes a line for each hooks module it loads, `acp` among them.

## Use

| Type at Claude Code's prompt        | What it does                                                      |
| ----------------------------------- | ----------------------------------------------------------------- |
| `/acp <agent> [prompt]`             | Opens a tab for a new session with that agent                     |
| `/acp table <agent> <agent> … [question]` | Seats a roundtable in one tab                               |
| `/acp files`                        | Shows the files tab                                               |
| `/acp sessions`                     | Lists the earlier sessions kept for this folder                   |
| `/acp sessions <number>`            | Reopens one                                                       |
| `/acp`                              | Shows the next tab, or brings a closed pane back                  |
| `/acp close`                        | Ends the session on show                                          |
| `/acp on` / `/acp off`              | Whether Claude has the tools in every session you sit at          |
| `/acp allow on` / `/acp allow off`  | Whether an agent's requests are allowed without asking            |

Everything else is typed in the pane's own box, for the tab on show: a message, one of the
agent's slash commands, or one of the pane's: `/model`, `/effort`, `/mode`, `/cancel`, `/close`,
`/tab`, `/files` and `/full`. Typing `/` lists them. Tabs, rows and buttons can be clicked, the
wheel scrolls, and `Ctrl+N` and `Ctrl+P` turn the tabs.

Claude's tools are `send`, `start`, `table`, `read`, `run` and `verdict`. They are offered in a
session where `/acp` was typed, or in every session once `/acp on` is set.

## Settings

A roundtable's limits are the plugin's settings. Type `/config` in Claude Code and search for
`Roundtable`; they are also asked for when the plugin is installed.

| Setting | Default | What it limits |
| --- | --- | --- |
| Messages per seat | 4 | How many messages each seat may add to one discussion before the table stops and waits for a word |
| Reopenings by Claude | 2 | How often Claude may reopen a quiet table on a point before it must put a conclusion to the vote |
| Votes on a conclusion | 2 | How many conclusions may be voted down before the table is a split for you to decide |
| Reopenings after a settled vote | 1 | How often a seat's answer to Claude's report on a dissent may reopen a settled table before the dissent comes to you |

A table keeps the limits it was seated with, so changing one does not move the rules under a
discussion already running.

**How a vote is counted.** Claude, as chair, puts a conclusion to the seats with its `verdict`
tool. A seat's vote is the first line of its reply that begins with AGREE or DISAGREE; a reply
with neither is no vote. A conclusion settles only when more than half of the seats agree, so a
seat that gives no vote counts against it. The counting is code; the opinions are the agents'.
Any disagreement, on a vote that passed too, has Claude check the objection itself and report to
the table before it acts.

## What to know before you rely on it

- **An agent's writes and commands are its own.** They pass none of Claude Code's hooks or
  permission rules. What an agent asks leave for is decided by the agent's mode and its own
  settings.
- **`/acp allow on` is your switch, and off by default.** It allows a request without asking
  unless it changes the agent's mode or looks like a deletion. No list of deleting commands is
  complete.
- **A roundtable only discusses.** Each seat is held to its agent's read-only or plan mode, and an
  agent with neither is not seated.
- **An agent opens in its own default mode.** To name another, set `ACP_BRIDGE_MODES` in your
  environment, as `{"agy":"auto"}`.
- **Transcripts** are kept in the plugin's data folder, under `transcripts`, and go with the
  plugin when it is uninstalled.

## If something does not work

| What you see | What it means | What to do |
| --- | --- | --- |
| `/acp` is not a command, or nothing happens when it is typed | The hooks module was not loaded | Check `claude --version` is 2.1.335 or later and that `/plugin` lists `acp` as installed, then [switch function hooks on](#if-acp-is-not-recognised-switch-function-hooks-on) and start a new session. |
| `the ACP bridge’s packages could not be installed: …` | npm could not install them; its own last line follows | Check `node --version` is 22 or later and that you are online, then type `/acp` again: it is tried again each time. |
| `the ACP bridge stopped: …` | The bridge process ended; what it last said follows | Usually Node is missing or too old. Type `/acp` again once it is fixed: the bridge is started by the next use. |
| `agy did not start: there is no agy command on this machine's PATH` | That agent's CLI is not installed, or not on the `PATH` Claude Code was started with | Install it, sign in to it in a terminal, and start Claude Code from a shell that can run it. |
| `claude works through the claude command, which is not installed on this machine` | Claude Code and Codex are reached through an adapter, which drives the CLI you already have | Install that CLI and sign in to it. |
| `… did not start: it had not answered after 25 seconds` | The agent started but never became a session | Run the agent once by itself in a terminal: it is often waiting for a login or a first-run question. |
| An agent's turns fail on authentication | Its default model over ACP is one you have no login for, as OpenCode's can be | Type `/model` in its tab and pick one you do. The choice is remembered for that agent. |
| An agent asks leave for every command | That is its default mode | Type `/mode` in its tab, or name a mode for it in `ACP_BRIDGE_MODES`, or use `/acp allow on`. |
| `… has no read-only or plan mode to hold it to a discussion` | A roundtable seats only agents it can hold to a mode that changes nothing | Seat another agent. |
| The pane does not appear | It was closed by its mark, or Claude opened a tab while the terminal was too narrow for a pane you did not ask for | Type `/acp`: a pane you ask for opens at any width. |

## Development

```
git clone https://github.com/JoeInnsp23/cli-agents-acp
cd cli-agents-acp
npm ci
npm ci --prefix bridge
claude --plugin-dir .
```

Loading the mod once lays the engine's types under `.claude-plugin/types`, which the type check
reads. Then:

| Command                  | What it checks                                         |
| ------------------------ | ------------------------------------------------------ |
| `claude plugin test .`   | The mod, against a stand-in world                      |
| `npm run test:bridge`    | The real bridge over its socket, against a stub agent  |
| `claude plugin validate .` | The manifest and the hooks module, as the engine reads them |
| `npm run check`          | The layout and the types                               |

`CLAUDE.md` in the root and in each folder says why the code is shaped as it is and what a change
must respect.

## Licence

MIT. See [LICENSE](LICENSE).
