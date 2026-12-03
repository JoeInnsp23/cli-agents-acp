import type { Change, Files, Item, Line } from '../../types'

// The files tab's decisions, free of the engine and of the agents: what git said, read into rows,
// and how the tab moves over them.
export const NO_FILES: Files = {
  home: '',
  root: '',
  back: '',
  mode: 'changes',
  changes: [],
  filter: '',
  picked: 0,
  from: 0,
  dirs: {},
  expanded: [],
  open: null,
  as: 'diff',
  lines: [],
  top: 0,
  note: '',
  hasEditor: false,
}
/** A row of the tree: a file or folder by its path from the root, how deep it sits, and how it
 * changed; a folder that holds a change says so. */
export type Row = {
  path: string
  name: string
  depth: number
  isDir: boolean
  isOpen: boolean
  how?: Change['how'] | 'holds'
}
// What the pane does not read: a file past this size, and those whose names say they are not text.
const MOST = 1024 * 1024
const LINES = 4000
const BINARY =
  /\.(png|jpe?g|gif|webp|ico|icns|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|wasm|node|so|dylib|dll|exe|bin|o|a|class|woff2?|ttf|otf|eot|mp[34]|mov|avi|mkv|wav|flac|ogg|sqlite3?|db)$/i

const HOWS = { '?': 'untracked', D: 'deleted', A: 'added', R: 'renamed' } as const

/** The changed files, from `git status --porcelain=v1 -z` and `git diff --numstat HEAD`: one a row,
 * with the lines git counted for it. */
export function changesOf(status: string, numstat: string, prefix = '', isCut = false): Change[] {
  // git names a file from the top of its repository: `prefix` is the folder's place under it, and
  // each path is given from the folder.
  const under = (path: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : undefined)
  const counted = new Map(
    numstat.split('\n').flatMap(row => {
      const [added, removed, path] = row.split('\t')
      const local = path && under(path)
      return local && added !== '-'
        ? [[local, { added: Number(added), removed: Number(removed) }] as const]
        : []
    }),
  )
  const changes: Change[] = []
  // A listing cut at its size limit ends in part of a row, which is no file's name.
  const rows = status.split('\0').slice(0, isCut ? -1 : undefined)
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at] ?? ''
    if (row.length < 4) continue
    const code = ([...'?DAR'].find(one => row.slice(0, 2).includes(one)) ?? 'M') as
      keyof typeof HOWS | 'M'
    const path = under(row.slice(3))
    if (path)
      changes.push({ path, how: code === 'M' ? 'modified' : HOWS[code], ...counted.get(path) })
    // A rename's old name follows as a row of its own.
    if (code === 'R') at++
  }
  return changes
}

/** A diff as git prints it, read as its lines alone: each with the old and new line number it
 * stands at, a gap where two hunks part, and none of git's preamble. */
export function linesOf(diff: string): Line[] {
  const lines: Line[] = []
  let at: [number, number] | undefined
  for (const text of diff.replace(/\n$/, '').split('\n')) {
    const heading = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (heading) {
      if (lines.some(line => line.at)) lines.push({ kind: 'hunk', text: '' })
      at = [Number(heading[1]), Number(heading[2])]
    } else if (!at) {
      // Of what leads a diff only this is news: there are no lines to show.
      if (text.startsWith('Binary files ')) lines.push({ kind: 'meta', text })
    } else if (!text.startsWith('\\')) {
      const kind = text.startsWith('+') ? 'add' : text.startsWith('-') ? 'del' : 'same'
      lines.push({ kind, text, at })
      at = [at[0] + Number(kind !== 'add'), at[1] + Number(kind !== 'del')]
    }
  }
  return lines
}

/** A window of a diff's lines as hunks the engine's own diff drawing reads: each run of lines under
 * a heading counted from what it holds, wherever the window cut. */
export function sourceOf(lines: Line[]): string {
  const runs: Line[][] = []
  for (const line of lines) {
    if (!line.at) runs.push([])
    else if (runs.length) runs.at(-1)?.push(line)
    else runs.push([line])
  }
  return runs
    .flatMap(run => {
      const first = run[0]?.at
      if (!first) return []
      const [old, now] = [
        run.filter(line => line.kind !== 'add').length,
        run.filter(line => line.kind !== 'del').length,
      ]
      // A side with no lines names the line it follows.
      return [
        `@@ -${old ? first[0] : Math.max(0, first[0] - 1)},${old} +${now ? first[1] : Math.max(0, first[1] - 1)},${now} @@`,
        ...run.map(line => line.text),
      ]
    })
    .join('\n')
}

/** Whether a path leads to the folder or to somewhere under it, both as they really are, their
 * links followed. */
export const withinOf = (root: string, real: string) =>
  real === root || real.startsWith(`${root.replace(/\/$/, '')}/`)

/** Whether a file is one a viewer on the machine shows, by its name: a picture, a PDF, sound or
 * film. Nothing that would run, so no SVG, which is text a browser runs script from. */
export const viewableOf = (name: string) =>
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|ico|icns|pdf|mp[34]|m4a|wav|flac|ogg|mov|avi|mkv|webm)$/i.test(
    name,
  )

/** The list as it stands: the changed files or the tree's rows, narrowed to the paths that hold
 * what the box was given. */
export function entriesOf(files: Files): { path: string; row?: Row; change?: Change }[] {
  const all =
    files.mode === 'tree'
      ? rowsOf(files).map(row => ({ path: row.path, row }))
      : files.changes.map(change => ({ path: change.path, change }))
  const wanted = files.filter.trim().toLowerCase()
  return wanted ? all.filter(one => one.path.toLowerCase().includes(wanted)) : all
}

/** The tab moved `by` rows: on the list the highlight, kept on a row, with the window moved only as
 * far as keeps it in sight; in an open file the window, kept on its lines. */
export function stepped(files: Files, by: number, room: number): Files {
  const within = (value: number, most: number) => Math.max(0, Math.min(most, value))
  if (files.open !== null)
    return { ...files, top: within(files.top + by, files.lines.length - room) }
  const picked = within(files.picked + by, entriesOf(files).length - 1)
  return {
    ...files,
    picked,
    from:
      picked < files.from ? picked : picked >= files.from + room ? picked - room + 1 : files.from,
  }
}

/** The list narrowed to what was typed, the highlight on its first row. */
export const filtered = (files: Files, typed: string): Files => ({
  ...files,
  filter: typed,
  picked: 0,
  from: 0,
})

/** The highlight put on a path, where the list has it. */
export function selected(files: Files, path: string): Files {
  const at = entriesOf(files).findIndex(one => one.path === path)
  return at < 0 ? files : { ...files, picked: at }
}

/** The tab told again what changed: the highlight stays on the file it was on, wherever that now
 * sorts. */
export function refreshed(files: Files, changes: Change[], note: string): Files {
  const on = entriesOf(files)[files.picked]?.path
  const next = { ...files, changes, note }
  const rows = entriesOf(next)
  const at = rows.findIndex(one => one.path === on)
  return { ...next, picked: at < 0 ? Math.max(0, Math.min(files.picked, rows.length - 1)) : at }
}

/** The file `by` places from the open one in the list, folders passed over; none past either end.
 * */
export function neighbourOf(files: Files, by: number): string | undefined {
  const paths = entriesOf(files).flatMap(one => (one.row?.isDir ? [] : [one.path]))
  const at = paths.indexOf(files.open ?? '')
  return at < 0 ? undefined : paths[at + by]
}

/** Where the tab stands: an open file's place in the list and the lines its window shows, or the
 * rows a long list shows. '' where all of it is in sight. */
export function placeOf(files: Files, room: number): string {
  const span = (from: number, count: number) =>
    `${from + 1}–${Math.min(from + room, count)} of ${count}`
  if (files.open === null)
    return entriesOf(files).length > room
      ? span(Math.min(files.from, entriesOf(files).length - 1), entriesOf(files).length)
      : ''
  const paths = entriesOf(files).flatMap(one => (one.row?.isDir ? [] : [one.path]))
  const at = paths.indexOf(files.open)
  return [
    at < 0 ? '' : `${at + 1} of ${paths.length}`,
    files.lines.length > room ? `lines ${span(files.top, files.lines.length)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A path cut to `width` so that its file's name is kept: the folders before it give way first. */
export function clipped(path: string, width: number): string {
  if (path.length <= width) return path
  const name = path.slice(path.lastIndexOf('/') + 1)
  const head = width - name.length - 2
  return head < 3 || name === path
    ? `…${path.slice(-(width - 1))}`
    : `${path.slice(0, head)}…/${name}`
}

/** The tab with a file open at its top, as lines the pane draws plainly: its diff, or why it is not
 * shown. */
export const opened = (files: Files, path: string, lines: Line[]): Files => ({
  ...files,
  open: path,
  as: 'diff',
  lines,
  top: 0,
})

/** Why a file of that name and size is not read, or '' for one that is. */
export function unreadableOf(name: string, size: number): string {
  const said =
    size < 1024
      ? `${size} bytes`
      : size < MOST
        ? `${Math.round(size / 1024)} KB`
        : `${(size / MOST).toFixed(1)} MB`
  if (BINARY.test(name)) return `${name} is a binary file of ${said}, which the pane does not show.`
  return size > MOST ? `${name} is ${said}, more than the pane reads.` : ''
}

/** The tab with a file open as itself, a line a row; one that turns out not to be text says so in
 * its place. */
export function read(files: Files, path: string, text: string): Files {
  if (text.includes('\0'))
    return opened(files, path, [
      { kind: 'meta', text: `${path} is a binary file, which the pane does not show.` },
    ])
  const all = text.replace(/\n$/, '').split('\n')
  const lines =
    all.length > LINES
      ? [...all.slice(0, LINES), `… ${all.length - LINES} more lines are not shown`]
      : all
  return {
    ...files,
    open: path,
    as: 'file',
    lines: lines.map(line => ({ kind: 'same', text: line })),
    top: 0,
  }
}

/** The tab turned to look at `root`: at another folder it starts over, keeping which list it shows;
 * at its own it stays as it is. */
export const rooted = (files: Files, root: string): Files =>
  root === files.root ? files : { ...NO_FILES, home: files.home, mode: files.mode, root }

/** The tab with a folder's rows as its listing gave them. */
export const listed = (files: Files, path: string, items: Item[]): Files => ({
  ...files,
  dirs: { ...files.dirs, [path]: items },
})
/** The tab with a folder opened, or shut if it was open. */
export const toggled = (files: Files, path: string): Files => ({
  ...files,
  expanded: files.expanded.includes(path)
    ? files.expanded.filter(one => one !== path)
    : [...files.expanded, path],
})

/** The tree's rows as they stand: folders before files, by name, each open folder's own under it;
 * git's own folder is left out. */
export function rowsOf(files: Files, under = '', depth = 0): Row[] {
  const byName = (a: Item, b: Item) =>
    Number(b.isDir) - Number(a.isDir) || a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  return (files.dirs[under] ?? [])
    .filter(item => item.name !== '.git')
    .toSorted(byName)
    .flatMap(item => {
      const path = under ? `${under}/${item.name}` : item.name
      const isOpen = item.isDir && files.expanded.includes(path)
      const how = item.isDir
        ? files.changes.some(change => change.path.startsWith(`${path}/`))
          ? ('holds' as const)
          : undefined
        : files.changes.find(change => change.path === path)?.how
      return [
        { path, name: item.name, depth, isDir: item.isDir, isOpen, ...(how ? { how } : {}) },
        ...(isOpen ? rowsOf(files, path, depth + 1) : []),
      ]
    })
}
/** The tab back on its list, the highlight where it was. */
export const shut = (files: Files): Files => ({ ...files, open: null, lines: [], top: 0 })

/** The rows of the list on show in a window `room` tall, the highlighted one marked. */
export function windowOf(files: Files, room: number) {
  const rows = entriesOf(files)
  const from = Math.max(0, Math.min(files.from, rows.length - 1))
  return rows
    .slice(from, from + room)
    .map((one, at) => ({ ...one, isPicked: from + at === files.picked }))
}

/** What git counted for a change: the lines added and taken away, or that the file is new to it. */
export const countOf = (change: Change) =>
  change.added === undefined
    ? change.how === 'untracked'
      ? 'new'
      : ''
    : `+${change.added} −${change.removed}`

/** The line under the tabs: the folder and how much changed there, or the open file and how it
 * changed. */
export function summaryOf(files: Files): string {
  const folder = files.root.split('/').filter(Boolean).at(-1) ?? files.root
  const change = files.changes.find(one => one.path === files.open)
  if (change) return [change.path, change.how, countOf(change)].filter(Boolean).join(' · ')
  if (files.open !== null) return files.open
  // A note beside a count is of a listing that is not whole; alone, it is why there is none.
  return `${folder} · ${files.changes.length ? `${files.changes.length} changed${files.note ? ` · ${files.note}` : ''}` : files.note || 'nothing changed'}`
}

/** The line over the box while the files tab is on show. A pane filling the window is sent no keys
 * of its own. */
export function fileHintOf(files: Files, isFull: boolean): string {
  if (files.open !== null)
    return isFull
      ? 'wheel scrolls · click ‹ › for the file before or after · Esc leaves full screen'
      : 'wheel or PgUp PgDn scrolls · ←→ the file before or after · Esc the list'
  if (isFull) return 'type to find a file · click one to open it · Esc leaves full screen'
  return `type to find a file · ↑↓ or click · ⏎ opens it${files.back ? ` · Esc back to ${files.back}` : ''}`
}
