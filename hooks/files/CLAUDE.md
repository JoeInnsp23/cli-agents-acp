# CLAUDE.md — files

> Scoped orientation for `hooks/files/**`.
> Read with the files of this folder.

## Scope

- Governs: the acp pane's files tab: what changed in a folder, its tree, and a file shown as its diff or as itself.
- Does not govern: how the tab is drawn and what its box offers, in `hooks/CLAUDE.md`.

## Folder Index

```
files/
  files.ts    the tab's decisions, free of the engine and of the agents: git's output and a folder's listing read into rows, and how the tab moves
  filing.ts   its engine side: git asked, a folder listed, a file checked for what it really is, read, or handed to another program
```

## Gotchas

- The files tab is no session: it is on show while `shown` is `files`, a name no agent's tab can carry, and it has no view, so what reads `views[shown]` meets none there. Closing it shows a session's tab again, or closes the pane with none. Its rows are a line each, cut at the pane's edge, so its window is counted in rows exactly, where the chat's cannot be; a Markdown file is the exception, set as it reads from the window's first line and cut at its foot.
- The files tab looks at the folder of the tab it was opened from: an agent's own where its tab names one, else the session's; `/folder` turns it to another, and a new folder starts the tab over. It asks git again at the end of every agent's turn, for the count on its chip, and while it is on show at every tool an agent uses, reading the open file again where it stood.
- The tree lists a folder when it is first opened and keeps what it was told, by the folder's path from the root; `/refresh` lists the open ones again. A file is read only once its name and size say it is text the pane can hold, so a binary is named and never read.
- A diff is drawn by the engine's own diff drawing, which reads whole hunks and nothing else: git's preamble is left out when the diff is read, each line keeps the old and new number it stands at, and a window cut anywhere is handed over under headings counted from the lines it holds. The drawing sets a row between two hunks, which the gap row kept in their place stands for.
- A picture, a PDF, sound or film is opened by the machine's own program and never read; any other file is opened outside only as text, so nothing a file names is run. An SVG, which a browser runs script from, is read here. Before a file is read as itself or handed on it is checked for what it really is: a file, no link, under the folder with every link followed. A changed file's diff is not checked so, since a deleted file has nothing to check. Only macOS has an opener that takes any file as text, so the editor button is offered there alone.
- In the files tab the box finds a file: what is typed, unless it is a command, narrows the list, and the highlight, Enter and the side arrows work on what is left. The box's text is the engine's, so the filter is cleared with it on Enter and the highlight is put back on the path that was opened.
- git names a file from the top of its repository, so in a subfolder of one both listings are scoped to the folder and the folder's place under the top is taken off each path. A listing cut at the size the engine reads is kept to its whole rows and said to be partial.
- The files tab has no view to note a failure in, so one is a toast, and `/acp files` answers with it.
- `git diff --no-index`, which shows a file git does not track, exits 1 when it finds a difference, as it always does there: its output is read whatever it exits with.
