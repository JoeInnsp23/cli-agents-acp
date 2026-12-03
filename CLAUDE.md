# CLAUDE.md — acp

> Orientation for whoever changes this repository, person or agent.
> Each folder with a guide of its own says so in the Folder Index.

## Scope

- Governs: the `acp` mod, which makes a Claude Code session a client of ACP coding agents (Antigravity, Kimi, OpenCode, Claude Code, Codex): one pane beside the chat with a tab per agent session, a roundtable tab where several answer one question and then each other, a files tab that lists what changed in the folder or browses all of it, and shows a file or its diff, the tool Claude messages a session with, and the local bridge process that holds the agents' connections.

## Folder Index

```
acp/
  .claude-plugin/plugin.json        plugin manifest, with the roundtable's limits as its settings
  .claude-plugin/marketplace.json   makes this repository a marketplace of one plugin, so it installs with one line
  .github/workflows/ci.yml          on a push: the layout checked, and the bridge's tests run
  .gitignore                        the packages and the types the engine lays
  .prettierrc.json                  the code's layout: a hundred columns, no semicolons, single quotes
  .prettierignore                   what Prettier leaves alone: the packages, the engine's laid types, the lock files, Markdown
  LICENSE                           MIT
  README.md                         what the plugin is, what it needs, how it is installed and used
  package.json                      what is run to check a change: the layout, the types, the bridge's tests
  package-lock.json                 pins those tools
  tsconfig.json                     type-checks the mod against the types the engine lays under .claude-plugin/types
  hooks/                            the hooks module and the pane's decisions, with what the engine makes of a pane — own CLAUDE.md
  bridge/                           the bridge process and the agents behind it — own CLAUDE.md
  tests/                            the mod's tests and the stand-in world they run in — own CLAUDE.md
  types/index.d.ts                  the $.state contract: the tabs and what each draws, which a hot reload keeps; the inputs of the mod's own tools
```

## Local Contracts

- Entry points: `/acp <agent> [prompt]` starts a new session in a tab of its own, named for the agent and numbered from the second (`agy`, `agy 2`); `/acp table <agent> <agent> … [question]` seats a roundtable in one tab; `/acp files` shows the files tab, which needs no agent and starts no bridge, and opened from an agent's tab looks at that agent's folder; `/acp sessions` lists the tabs journalled for this folder, each under a name a small model gave it, and reopens one by its number; `/acp` alone shows the next tab, `/acp close` ends the one on show, `/acp on` and `/acp off` say whether Claude has its tools in every session, and `/acp allow on` and `/acp allow off` whether an agent's requests are allowed without asking unless they delete. A name the bridge does not list is refused with the ones it does. Everything else is typed in the pane's one box, for the tab on show: a message, one of the agent's own slash commands, or one of the pane's, which a slash lists over the box for Up, Down and Enter or a click; a tab is clicked to show it, and `full screen` beside the tabs seats the pane over the whole window; a setting's command or `/tab` with nothing after it lists its choices. A roundtable's first message is its question, which every seat answers alone; each is then shown what the others say as it lands and replies or passes, tagging a seat with `@name`, until the table goes quiet. Claude's hold on the pane is six tools, `mcp__acp__send`, `start`, `table`, `read`, `run` and `verdict`: a message to a tab, a fresh session in the folder and mode it names, a roundtable, what a tab said, one of the pane's own commands on a tab, and the conclusion that closes a roundtable. A turn Claude starts answers at once, runs in its tab under Claude's name, and when it ends what the agent said is submitted to the main session as a prompt, as a failed turn or a closed session is. The tools are registered by `/acp`, or at the start of every session a person sits at once `/acp on` is in the store; the bridge is started by the first use of either, so the mod is inert in a session with neither.
- Data contracts: what the mod and the bridge say to each other, the agents the bridge can start and the mode their sessions open in are the bridge's, in `bridge/CLAUDE.md`. The model and effort last picked for an agent are kept in the mod's store, which sessions share, and each new session of it is set to them where it still offers them; a mode is never kept. An agent's slash command goes to it as a prompt that begins with the command, as ACP carries one.
- Domain invariants: the bridge is a child of the hooks module, so the engine kills it, and every agent session with it, when the module unloads. The bridge and its session ids, by tab, are therefore module variables and only what the pane draws is in `$.state`: a reload keeps what was said, and the next prompt asks the agent for the session it had, by the agent's own name for it, as a tab reopened from its journal does; one that no longer has it starts afresh, and its tab says so. Only a turn Claude started is told to the main session: what the person types in a tab, and the agent's answer to it, stay there. A roundtable is the exception: whoever asked, what was said is submitted to the main session when the table goes quiet. A table that goes quiet waits on Claude, its chair, who reopens it on a point, twice at most, or puts a conclusion to the seats' vote: a majority of the seats settles it, one voted down may be revised once, and a second is a split the person decides. A vote with dissent tells Claude to check the objection itself and report to the table first, and a seat's answer to that report opens a settled table again once. Those counts, with the four messages a seat a discussion runs to, are the usual ones: each is a setting of the plugin, `userConfig` in its manifest, which Claude Code shows in `/config`, and a table keeps the limits it was seated with. A seat is a session like any other, in a tab the strip, the keys and `/tab` leave out, and it is held to its agent's read-only mode, else its plan mode, since a table is a discussion and several agents would otherwise write in one folder; an agent with neither, or that answers the change without making it, is not seated. A permission request an agent raises, in either's turn, is answered by the person in Claude Code's own question dialog, and a dialog dismissed or a turn cancelled answers it as cancelled, never as allowed.

## Related Directories

- Depends on: the `agy`, `kimi` and `opencode` CLIs on `PATH`, each started as `<cli> acp`; the `claude-agent-acp` and `codex-acp` packages in the bridge's `node_modules`, which serve the `claude` and `codex` on `PATH` on the logins those already have; `node` and `npm`, which run the bridge and install its packages.

## Gotchas

- An agent's writes and commands are its own: they pass none of Claude Code's hooks or permission rules. What it asks leave for is decided by the agent's mode and its own settings, so one agent asks before a write and another, set to allow edits, does not.
- A seat that fails leaves its table, so a discussion neither waits on it nor asks it again, and a table stops at four messages a seat, since two seats can answer each other without end. A seat's name is one word (`agy-2`), so a tag can name it.
- What Claude opens takes the show unless the person is typing in the pane, when it opens behind the tab on show: the pane is where an agent Claude started is watched and redirected. A mode Claude names that the agent has not stops the start before anything is sent.
- A tool once registered is not withdrawn, so `/acp off` holds from the next session; a reload registers again where the session had the tools, so they are the new code's.
- The pane closed by its mark is hidden, its sessions alive and their agents still working; `/acp` brings it back, and `/close` in the box and `/acp close` are what end a session.
- An agent's own default over ACP can be a model with no login behind it, as OpenCode's is while its config names no `model`: its turns fail on authentication until a model is picked for it once.
- Whether an agent honours a command it advertises is the agent's: Antigravity loads a skill named this way and answers its own `/compact` as plain text.
- A setting's choice is picked by any part of its name or id, and an agent can list dozens of models whose names hold one another, so one named in full wins over the longer names that hold it.

## Verification

- Focused test/check command: `npm test --prefix bridge` for the bridge; `claude plugin test .` and `claude plugin validate .` for the mod; `npm run check` must read no errors: it type-checks against the types the engine lays when the mod is first loaded, and checks the layout. `validate` warns that this file is not shipped as the plugin's context; it is here for whoever edits the folder.
- Manual smoke checks: in a scratch folder's session, `/acp agy Create a file named hello.txt` raises a question dialog naming the write, and Allow puts the file on disk and the reply in the pane; `/mode plan` in the pane's box makes the same request come back refused. Typing `/` there lists the commands over the box, and Down and Enter on `/mode` list its choices. After a long reply PageUp shows its start, and `/full` fills the window until Esc. `/acp table agy codex claude` with a question shows each answer under its seat, then their replies to one another, and what was said arrives in the main session; Claude's verdict then shows each seat's vote and `settled 3–0` under the tabs. `/acp files` in a repository with edits lists them, and a click on one shows its diff, numbered and banded as Claude Code's own; typing part of a name finds a file, and the side arrows step to the next; `tree` there browses the folder, a click opens a folder or reads a file, and an image opens in the machine's viewer. Asked to start agy in plan mode and read its tab, Claude opens the tab `agy 2` in the pane and quotes what it said.
