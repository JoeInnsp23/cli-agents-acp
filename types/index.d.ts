/** A line of a tab: what the person typed, what Claude sent with the tool, what the agent said, a
 * tool it called, or the pane's own note. At a roundtable `from` is the seat that said it and `to`
 * the seats it tagged. */
export type Entry = {
  kind: 'you' | 'claude' | 'agent' | 'tool' | 'note'
  text: string
  from?: string
  to?: string[]
}
export type Choice = { current: string; options: { value: string; name: string }[] }
export type Setting = 'mode' | 'model' | 'effort'
export type Settings = Record<Setting, Choice | null>
/** A slash command the agent advertises: a skill or a built-in of its own. */
export type Command = { name: string; description: string; hint?: string }
/** A roundtable on its tab: its seats, each a tab the strip does not show, those mid-answer, how
 * far each has been shown what was said, the messages since the last question, and whether it was
 * called off. Then its close: the reopenings, the conclusions put, a vote being taken, the ruling. */
/** How far a roundtable may go before it waits on the person: messages a seat in one discussion,
 * reopenings by its chair, conclusions put to a vote, and reopenings of a settled vote. */
export type Limits = { cap: number; reopenings: number; conclusions: number; revisits: number }
export type Table = {
  seats: string[]
  busy: string[]
  seen: Record<string, number>
  turns: number
  isOpening: boolean
  isOff: boolean
  reopened: number
  tries: number
  /** How often an answer to a report reopened it once settled; and its limits, where not the usual. */
  revisited?: number
  limits?: Limits
  votes?: Record<string, boolean | null>
  end?: { how: 'settled' | 'split' | 'voted down'; yes: number; no: number }
  /** How a table Claude is reporting to was ruled, to stand again if no seat answers the report. */
  was?: { how: 'settled' | 'split' | 'voted down'; yes: number; no: number }
}
/** One session's tab; no settings while unconnected. `isForClaude` says whose the running turn is.
 * A roundtable's tab holds `table` and no session; a seat's names its table in `seatOf`. `own` is
 * the agent's name for its session; `id` names the journal, which holds `dropped` entries more. */
export type View = {
  agent: string
  entries: Entry[]
  reply: string
  isRunning: boolean
  isForClaude: boolean
  settings: Settings | null
  commands: Command[]
  table?: Table
  seatOf?: string
  cwd?: string
  own?: string
  after?: { id: string; total: number }
  id?: string
  startedAt?: number
  dropped?: number
}
/** What the box is picking from once a command has asked: one of the session's settings, the tabs,
 * or the folder the files tab looks at. */
export type Asking = Setting | 'tab' | 'folder'
/** A file git says differs from the last commit: how, and the lines added and taken away where git
 * counts them. */
export type Change = {
  path: string
  how: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
  added?: number
  removed?: number
}
/** One row the files tab holds of a file or its diff: a line added, taken away or unchanged, the
 * gap between two hunks, or a note in a file's place. A diff's line carries the old and the new
 * line number it stands at. */
export type Line = {
  kind: 'add' | 'del' | 'hunk' | 'meta' | 'same'
  text: string
  at?: [number, number]
}
/** A file or folder as its folder lists it. */
export type Item = { name: string; isDir: boolean; size: number }
/** The files tab: the session's folder and the one it looks at, which is that or an agent's; what
 * changed there, or its tree, with the row highlighted and the folders listed and open; the file
 * open (null on the list), as its diff or itself, from which line; and what git would not say. */
export type Files = {
  home: string
  root: string
  /** The tab it was opened from, which Escape on its list returns to. */
  back: string
  mode: 'changes' | 'tree'
  changes: Change[]
  /** What the box holds to narrow the list by, the row highlighted among what is left, and the
   * first row its window shows. */
  filter: string
  picked: number
  from: number
  dirs: Record<string, Item[]>
  expanded: string[]
  open: string | null
  as: 'diff' | 'file'
  lines: Line[]
  top: number
  note: string
  /** Whether the machine has an opener that takes a file as text and runs nothing, which only macOS
   * has. */
  hasEditor: boolean
}
/** The pane: every session's tab by the name it carries, in the order opened, the one on show (''
 * with none), the one box's text, picker and highlighted row, the rows scrolled back from the
 * latest, and the files tab, on show while `shown` is `files`. */
export type Tabs = {
  shown: string
  draft: string
  picked: number
  asking: Asking | null
  back: number
  views: Record<string, View>
  files: Files
}

declare module 'claude-code' {
  interface PluginState {
    acp: { tabs: Shaped<Tabs> }
  }
  interface McpToolInputs {
    /** The tools the mod registers once /acp has been typed, or in every session after /acp on:
     * Claude's own hold on the pane. */
    mcp__acp__send: { agent: string; message: string }
    mcp__acp__start: { agent: string; message?: string; mode?: string; cwd?: string }
    mcp__acp__table: { agents: string[]; question: string }
    mcp__acp__read: { tab: string; from?: number }
    mcp__acp__run: { tab: string; command: string }
    mcp__acp__verdict: { tab: string; conclusion: string }
  }
}
