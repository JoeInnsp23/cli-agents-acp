# CLAUDE.md — bridge

> Scoped orientation for `bridge/**`.
> Read with the files of this folder.

## Scope

- Governs: the acp mod's bridge, a Node process that holds one ACP connection over stdio for each agent session and serves them to the mod as HTTP on a Unix socket.
- Does not govern: what the mod makes of a session, in `hooks/CLAUDE.md`; the commands and tools a person or Claude meets, in `CLAUDE.md`.

## Folder Index

```
bridge/
  bridge.mjs          the server: its socket in a folder of its own, the routes, and its stopping
  sessions.mjs        a session once open: its events, a turn, a permission request and its answer, its settings, its close
  opening.mjs         how an agent becomes a session: the agents it can start, the deadline, the process, the ACP handshake, an earlier session taken up
  stub-agent.mjs      a scripted ACP agent the bridge's test talks to
  bridge.test.mjs     the real bridge over its socket against the stub agent
  package.json        the bridge's packages at exact versions: the ACP SDK and the Claude and Codex adapters; its test script
  package-lock.json   pins them for npm ci, and is what the mod installs them by
  .npmrc              leaves the adapters' own copies of their agents out of the install
```

## Local Contracts

- Data contracts: the mod and the bridge share the HTTP surface in `bridge.mjs`'s `route`: list the agents, open a session or take up one by the agent's own name for it, start a turn, read its events from a cursor, answer a permission request, set the mode, the model or the effort, which answers with what the session is then set to, cancel, close. A session's events are read by one loop from its opening to its close, since the agent's settings and commands arrive between turns as well as in them; it polls, since one mod request ends at ten minutes and a turn can run longer; the bridge holds an empty poll for less time than a mod request waits by default, and the two figures move together. The agents the bridge can start are its `AGENTS` table, the one place an agent is added; the mod names none of them. The mode an agent's sessions open in is its own default unless the session's environment names one in `ACP_BRIDGE_MODES`, as `{"agy":"auto"}`; none is built in, since it loosens what an agent may do unasked, and a seat is never opened in one. What a session can be set to is read from the agent's own config options by category, and a mode from its session modes where it files none, so a pane offers only the settings its agent has.
- Domain invariants: the three `.mjs` files are what the mod copies to its data folder and runs; a file added here that the bridge imports is added to that list in `hooks/bridge.ts`.

## Gotchas

- The bridge's packages are not in git. The mod installs them itself, into its data folder, when its bridge first starts and whenever the lock file changes, and runs the bridge from there, since the plugin's own folder is replaced by each version; `npm ci --prefix bridge` serves only the bridge's own tests.
- A Unix socket's path is capped near a hundred characters, which a path under a deep folder can pass, and whoever can reach the socket can answer a permission request: the bridge makes a folder for its user alone in its own temp folder and prints where its socket is. A bridge killed outright leaves that folder behind.
- An agent has twenty-five seconds to become a session, its opening mode included, inside the thirty a mod's request waits. One that does not, that leaves, or that cannot be run is stopped and refused with the last line it wrote; a session's id is never one an earlier bridge gave. A session that closes still answers for its unread events for a minute, so what an agent said on leaving is read, and every agent process is tracked from the moment it is started, so that none outlives the bridge.
- A mod can write to a child's stdin once, at its start, which is why the ACP connection is the bridge's and not the mod's own.
- Claude Code and Codex have no ACP server of their own, so each is reached through its official adapter, started from the bridge's `node_modules` and never fetched at run time. An adapter's package lists its own copy of the agent as optional, some hundreds of megabytes, which `.npmrc` leaves out: the bridge hands the adapter the path of the `claude` or `codex` on the machine, in the variable it reads. The agent in a tab is therefore the one installed, which an adapter pinned long before it may not drive, and with none installed the session is refused by name.

## Verification

- Focused test/check command: `npm test --prefix bridge`, after `npm ci --prefix bridge`.
