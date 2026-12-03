# CLAUDE.md — hooks

> Scoped orientation for `hooks/**`.
> Read with the files of this folder.

## Scope

- Governs: the acp mod's hooks module and the decisions it draws from: what the pane shows, what its box and Claude's tools do, and how a roundtable moves.
- Does not govern: the bridge and the agents behind it, the commands and tools as a caller meets them, and the tests, all in `CLAUDE.md`.

## Folder Index

```
hooks/
  hooks.json     names the hooks module
  register.tsx   the module the engine loads: the session's start, /acp and each of its subcommands, and the wiring of the tools and the pane
  bridge.ts      the bridge process, its packages installed in the mod's data folder, and the requests made of it
  state.ts       the pane's state, the one place it is read and changed, and the pane raised and the main session told
  sessions.ts    every session: opening, its reader, a turn, a permission answered, a table's dealing, a tab's closing
  opening.ts     a tab opened: new, a roundtable seated with the limits the plugin's settings give, or one reopened from its journal
  acts.ts        what a command or a click does to a tab, and where its failure is said
  tools.ts       Claude's tools: what each is registered as and how it is answered
  pane.tsx       the pane's hooks: its keys, wheel and focus, and the frame its drawing is made from
  drawn.tsx      the parts the pane is drawn from: the box, the rows, the files window, what was said, the tabs
  view.ts        a tab's decisions, free of the engine: tabs, events, what was said and how it is read, the scroll, what Claude is told
  table.ts       a roundtable's discussion: seats, a word put, who is dealt a turn, how its vote stands
  vote.ts        a roundtable's vote: a conclusion put, a ballot read, the tally and what Claude is told of it
  box.ts         the pane's box: what it offers as it is typed, and what Enter, a key or a click does
  allow.ts       which of an agent's requests are allowed without asking
  files/         the files tab: its decisions and its engine side — own CLAUDE.md
  archive.ts     a journal's decisions, free of the engine: what goes in which file, what is kept beside it, the list of journals, a tab drawn again
  journal.ts     the journals' files: written as the pane's state changes, listed for a folder, read back
```

## Local Contracts

- Domain invariants: `view.ts`, `table.ts`, `vote.ts`, `box.ts`, `allow.ts`, `archive.ts` and `files/files.ts` take and return plain values and name nothing of the engine, so every decision is tested by calling it; the other files hold the engine calls and decide nothing a test could not reach through those. The pane's state is read and changed only in `state.ts`, through `allOf` and `alter`. `$` is handed on as an argument and never kept in an object, which the engine refuses, so a part of the pane's drawing takes `$` beside its frame. A change of state that deals turns is one `update`, with the turns started after it, so two seats finishing together cannot both be dealt the same one.

## Gotchas

- The engine reads what a mod does from its source, and outside the module it loads it follows only what it can name: a function another file hands `$` to is a declaration, never an arrow bound to a name, and an atom is read and written only in the file that makes it. Either mistake stops the whole module loading, which `claude plugin validate` says and `tsc` does not.
- A pane's focus ring keeps its place by position, not by key: a control that appears ahead of the box in the tree takes the keyboard from it and empties it. The pane is therefore drawn foot first, under a `column-reverse` root, so the box is the first control and every tab, row and switch a click presses comes after it; a `ui.focus` hook lands any move of the ring, a Tab's or a click's, back on the box.
- A text field keeps its cursor where it was when a hook draws it another text, so letters typed after a fill land inside it. The box's text is therefore the engine's alone: it empties itself on Enter, nothing writes into it, and a half-typed command stands for its first match. A row clicked is not an Enter, so it is followed by a new box under another key, which the ring's place gives the keyboard.
- The engine keeps a focused field in view, so it scrolls nothing in a pane whose box holds the keys, and rows drawn under the box fall off a pane taller than its window. What was said is therefore drawn in a box of fixed height, cut at its edge and held to its foot; the list and the hint sit over the box.
- A hook is not told what its tree measured, and Markdown sets a text on more rows than it has lines, so the window is not moved by rows: scrolling back leaves the latest lines out of what is drawn, which is exact at both ends. Rows are counted from the text only to size a step and to start a short history at the top.
- In a field PageUp and PageDown are bound to the chat's scroll, not the pane's, and the pane's own scroll actions are refused there: the key hook takes them, and the arrows where no list is up. The wheel arrives as `ui.scroll`.
- The engine draws the pane on a grey beside the chat and on the terminal's own ground over the whole window, and each open sets the ground anew. Every open therefore goes through `raise` in `state.ts`, which names that grey, so the two seats look alike and neither is taken for Claude Code's own screen. The grey is the dark themes'.
- A pane seated over the whole window is sent no keys of its own, but its presses and its wheel still arrive: there a tab and a row are clicked, Enter takes the list's first row, and the hint says so. A press on a tab while the prompt holds the keys shows the tab without them, so it asks for them with an open.
- With `/acp allow on`, kept in the store and off unless the person turns it on, a request is allowed once without a question unless `isAllowable` leaves it to them: a change of mode, a deletion by the agent's own kind or by a command's own words (`isDeletion`), and from a seat anything but a read or a run. No list of deleting commands is complete, which is why it is the person's switch and not the default. What was allowed is noted in the agent's own tab, not at its table, where dozens would bury the talk.
- What an agent said is handed on, to Claude and to a seat, inside a fence longer than any run of backticks in it, under one line saying what a fence is: a reply can hold a heading or an order without either passing for another speaker's or the mod's own. `quoted` and `fenced` are where that is done, for a seat's turn, a table's report, a vote's ballots, a turn's reply and what `read` returns.
- A vote is read from the first line of a reply that begins AGREE or DISAGREE, since a seat may say what it will check first. One cut short, by `/cancel`, a reload or a seat leaving, is called off, its try given back. A settled table takes no second ballot, and what Claude reports to it afterwards reopens it only if a seat answers, when the conclusions put before no longer count against the next; it is opened so only as often as its limits allow, and past that the dissent goes to the person. A vote that did not settle stands whatever is said of the report on it, and a ballot shows its seat what it has not yet seen. Any dissent tells Claude to check the objection itself and report to the table before acting on the vote.
- What reaches Claude of a long table or tab is cut between messages, never inside one, the oldest first, and says so; `read` with `from` pages back through them, and gives one message whole however long it is. A seat's place at its table is a count of entries, so `kept` moves each place by what it trims.
- A permission question is drawn in Claude Code's own dialog, where it reads as Claude's, so it names the agent, the table a seat sits at, and that it is not Claude's, and gives the agent's title for the request on one line as the agent's own words, with its kind, the paths it would touch and a short line of its input. A seat's tab is out of sight, so what it asked and was told is noted at its table, and so reaches the chair.
- A question dialog takes the keys from the pane and does not give them back, so a permission answered while the person was typing in the pane is followed by an open that asks for them.
- The dock is as wide as the engine lets it, under half the window, and its resize keys are not bound while a field holds the keys: the person drags its edge, which the engine keeps for later sessions and holds to over any width a mod asks for, so the pane offers no resize of its own, only the switch to the whole window.
- The engine raises a pane on `$.ui.open` only while the prompt holds the keys over an empty box, a key hook's call included, so nothing done in a pane can show another one. Every session is therefore a tab of one pane, drawn by the mod, and a key turns them.
- Every tab that is not a seat is journalled as it changes, from `alter`, the one way the pane's state is changed: a folder a tab, under one for the working folder and named by the moment it began, since a listing gives a folder no time to order by. Its entries go a hundred a segment, and a segment's JSON across as many files as keep each under the engine's 4 MiB, each written whole since a mod cannot append. The write is not waited on and never fails the change it follows. A tab reopened by `/acp sessions` is journalled in a copy of its own, since another session may hold the first open; its agent is asked for the session it had, a table's seats at once and before any word or ballot is built for them, and a seat without one is dealt the discussion again. A table's vote is journalled as `ruled` has it, as it would stand had the table gone quiet then, and the table comes back called off, as a reload leaves one: nothing is dealt until a word starts it. `read` reads the journal with the tab, so a message has one number.
- A session has one reader and one ending, settled there: its own close, the bridge's exit and its tab's closing each mark it done, and the reader, wherever it is waiting, a permission dialog included, draws nothing more and tells Claude once. A tab's name outlives its session, so the reader holds the session it was started for and never looks it up by name; and a closed tab's name is kept until its sessions have ended, so nothing begun for it finds another tab by that name. `sessionOf` refuses whoever waited on a tab closed meanwhile, and a tab's closing ends every session held under its name, a seat that had left its table included. An answer given to a dialog after its session ended is sent nowhere.
- A prompt submitted from inside a tool's own hook does not arrive, and a reader holds the hook that started it. So a reply is submitted by the session's reader, with `wait: false` so it can enter a turn Claude is still in; a tab closed mid-turn leaves what Claude is told with a reader; and `tell`, the one place a notice is sent, tries again each second while a tool of Claude's still holds the turn, as the table tool does until its seats have opened. A tab closed goes at once and each session is ended as soon as it has an id, none waiting on another.
- A turn is claimed in one change of state, as Claude's or the person's, before the agent is asked: two that ask at once cannot both have it, the one refused touches nothing, and an agent that fails at once has its error read before the request that started the turn answers.
- Anything a reader throws is taken for its session's end, so an answer the bridge will not take, as one to a request a cancel already answered, is noted in the tab and the session read on.
