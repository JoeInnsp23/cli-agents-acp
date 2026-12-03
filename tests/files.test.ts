import { expect, test } from 'claude-code/testing'

import {
  changesOf,
  clipped,
  withinOf,
  entriesOf,
  fileHintOf,
  filtered,
  linesOf,
  listed,
  neighbourOf,
  placeOf,
  refreshed,
  selected,
  NO_FILES,
  opened,
  read,
  rooted,
  rowsOf,
  shut,
  sourceOf,
  stepped,
  summaryOf,
  toggled,
  unreadableOf,
  viewableOf,
  windowOf,
} from '../hooks/files/files'
import type { Files } from '../types'

const STATUS = [
  ' M hooks/view.ts',
  'A  hooks/files.ts',
  ' D old.ts',
  'R  new name.ts',
  'was.ts',
  '?? notes.txt',
  '',
].join('\0')
const NUMSTAT = '12\t3\thooks/view.ts\n80\t0\thooks/files.ts\n0\t9\told.ts\n-\t-\tlogo.png\n'
const CHANGES = changesOf(STATUS, NUMSTAT)
const FILES: Files = { ...NO_FILES, root: '/repo/app', changes: CHANGES }

test('what git says changed is read as a file a row: how it changed, and the lines added and taken away', () => {
  expect(CHANGES).toEqual([
    { path: 'hooks/view.ts', how: 'modified', added: 12, removed: 3 },
    { path: 'hooks/files.ts', how: 'added', added: 80, removed: 0 },
    { path: 'old.ts', how: 'deleted', added: 0, removed: 9 },
    { path: 'new name.ts', how: 'renamed' },
    { path: 'notes.txt', how: 'untracked' },
  ])
  expect(changesOf('', '')).toEqual([])
  expect(summaryOf(FILES)).toBe('app · 5 changed')
  expect(summaryOf({ ...NO_FILES, root: '/repo/app' })).toBe('app · nothing changed')
  expect(summaryOf({ ...NO_FILES, root: '/tmp/x', note: 'not a git repository' })).toBe(
    'x · not a git repository',
  )
})

test('a diff is read as its lines alone, each with the line numbers it stands at; git’s preamble is left out and a gap marks where two hunks part', () => {
  const diff =
    'diff --git a/x.ts b/x.ts\nindex 1..2 100644\n--- a/x.ts\n+++ b/x.ts\n@@ -10,2 +10,2 @@ function x() {\n const a = 1\n-const b = 2\n+const b = 3\n\\ No newline at end of file\n@@ -40,1 +40,2 @@\n z\n+y\n'
  expect(linesOf(diff)).toEqual([
    { kind: 'same', text: ' const a = 1', at: [10, 10] },
    { kind: 'del', text: '-const b = 2', at: [11, 11] },
    { kind: 'add', text: '+const b = 3', at: [12, 11] },
    { kind: 'hunk', text: '' },
    { kind: 'same', text: ' z', at: [40, 40] },
    { kind: 'add', text: '+y', at: [41, 41] },
  ])
  expect(
    linesOf('diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n'),
  ).toEqual([{ kind: 'meta', text: 'Binary files a/logo.png and b/logo.png differ' }])
  expect(linesOf('')).toEqual([])
})

test('a window of a diff is handed to the engine’s own diff drawing as hunks it can read, wherever the window starts', () => {
  const lines = linesOf(
    '@@ -10,2 +10,2 @@\n const a = 1\n-const b = 2\n+const b = 3\n@@ -40,1 +40,2 @@\n z\n+y\n',
  )
  expect(sourceOf(lines)).toBe(
    '@@ -10,2 +10,2 @@\n const a = 1\n-const b = 2\n+const b = 3\n@@ -40,1 +40,2 @@\n z\n+y',
  )
  // Cut inside a hunk, and at a gap: each run of lines gets a heading of its own, counted from what
  // it holds.
  expect(sourceOf(lines.slice(2, 4))).toBe('@@ -11,0 +11,1 @@\n+const b = 3')
  expect(sourceOf(lines.slice(3))).toBe('@@ -40,1 +40,2 @@\n z\n+y')
  expect(sourceOf([{ kind: 'meta', text: 'Binary files differ' }])).toBe('')
})

test('Up and Down walk the changed files, a file opened starts at its top and scrolls by lines, and shutting it returns to the list', () => {
  expect(stepped(FILES, 1, 10).picked).toBe(1)
  expect(stepped(FILES, -1, 10).picked).toBe(0)
  expect(stepped({ ...FILES, picked: 4 }, 3, 10).picked).toBe(4)
  // The list's window moves only when the highlight would leave it, so walking up does not shift
  // every row.
  const low = stepped(stepped(FILES, 4, 3), -1, 3)
  expect([low.picked, low.from]).toEqual([3, 2])
  expect(windowOf(low, 3).map(row => [row.path, row.isPicked])).toEqual([
    ['old.ts', false],
    ['new name.ts', true],
    ['notes.txt', false],
  ])
  expect(stepped(low, -3, 3)).toMatchObject({ picked: 0, from: 0 })
  const lines = linesOf(
    `@@ -1,30 +1,30 @@\n${Array.from({ length: 30 }, (_, n) => ` line ${n}`).join('\n')}`,
  )
  const open = opened({ ...FILES, picked: 2 }, 'old.ts', lines)
  expect(open).toMatchObject({ open: 'old.ts', top: 0, picked: 2 })
  expect(summaryOf(open)).toBe('old.ts · deleted · +0 −9')
  expect([
    stepped(open, 8, 10).top,
    stepped(open, 100, 10).top,
    stepped({ ...open, top: 5 }, -100, 10).top,
  ]).toEqual([8, 20, 0])
  expect(shut(stepped(open, 8, 10))).toMatchObject({ open: null, lines: [], top: 0, picked: 2 })
})

test('the line over the box says what works in the files tab', () => {
  expect(fileHintOf({ ...FILES, back: 'agy' }, false)).toBe(
    'type to find a file · ↑↓ or click · ⏎ opens it · Esc back to agy',
  )
  expect(fileHintOf(FILES, false)).toBe('type to find a file · ↑↓ or click · ⏎ opens it')
  expect(fileHintOf(opened(FILES, 'old.ts', []), false)).toBe(
    'wheel or PgUp PgDn scrolls · ←→ the file before or after · Esc the list',
  )
  expect(fileHintOf(opened(FILES, 'old.ts', []), true)).toBe(
    'wheel scrolls · click ‹ › for the file before or after · Esc leaves full screen',
  )
})

// The folder as listed so far: its own rows, and those of the one folder open.
const TREE: Files = listed(
  listed({ ...FILES, mode: 'tree', expanded: ['hooks'] }, '', [
    { name: 'notes.txt', isDir: false, size: 19 },
    { name: 'hooks', isDir: true, size: 0 },
    { name: '.git', isDir: true, size: 0 },
    { name: 'README.md', isDir: false, size: 900 },
    { name: 'assets', isDir: true, size: 0 },
  ]),
  'hooks',
  [
    { name: 'view.ts', isDir: false, size: 4000 },
    { name: 'files.ts', isDir: false, size: 2000 },
    { name: 'lanes', isDir: true, size: 0 },
  ],
)

test('the tree lists folders before files, each open folder’s rows under it, and marks what changed and the folders that hold a change', () => {
  expect(
    rowsOf(TREE).map(row => [
      row.depth,
      row.path,
      row.isDir ? (row.isOpen ? 'open' : 'shut') : 'file',
      row.how ?? '',
    ]),
  ).toEqual([
    [0, 'assets', 'shut', ''],
    [0, 'hooks', 'open', 'holds'],
    [1, 'hooks/lanes', 'shut', ''],
    [1, 'hooks/files.ts', 'file', 'added'],
    [1, 'hooks/view.ts', 'file', 'modified'],
    [0, 'notes.txt', 'file', 'untracked'],
    [0, 'README.md', 'file', ''],
  ])
  expect(rowsOf(toggled(TREE, 'hooks')).map(row => row.path)).toEqual([
    'assets',
    'hooks',
    'notes.txt',
    'README.md',
  ])
  expect(toggled(toggled(TREE, 'hooks'), 'hooks').expanded).toEqual(['hooks'])
  expect(summaryOf(TREE)).toBe('app · 5 changed')
})

test('the tree’s keys walk its rows, and a file read from it is shown as itself, a line a row', () => {
  expect([stepped(TREE, 5, 10).picked, stepped(TREE, 50, 10).picked]).toEqual([5, 6])
  expect(windowOf(stepped(TREE, 6, 2), 2).map(row => [row.path, row.isPicked])).toEqual([
    ['notes.txt', false],
    ['README.md', true],
  ])
  const file = read(TREE, 'README.md', '# Title\n\nSome text.\n')
  expect(file).toMatchObject({
    open: 'README.md',
    as: 'file',
    top: 0,
    lines: [
      { kind: 'same', text: '# Title' },
      { kind: 'same', text: '' },
      { kind: 'same', text: 'Some text.' },
    ],
  })
  expect(summaryOf(file)).toBe('README.md')
  expect(summaryOf(read(TREE, 'hooks/view.ts', 'x'))).toBe('hooks/view.ts · modified · +12 −3')
  expect(opened(TREE, 'hooks/view.ts', [])).toMatchObject({ as: 'diff' })
})

test('a file that is not text, or is too long to draw, is named for what it is and not read', () => {
  expect(unreadableOf('app.zip', 12_000)).toBe(
    'app.zip is a binary file of 12 KB, which the pane does not show.',
  )
  // What a viewer on the machine shows is opened there, and nothing that would run.
  // An SVG is text a browser would run script from, so it is read here and handed to nothing.
  expect(
    [
      'logo.png',
      'shot.JPG',
      'spec.pdf',
      'clip.mp4',
      'app.zip',
      'run.command',
      'tool.exe',
      'view.ts',
      'icon.svg',
    ].filter(viewableOf),
  ).toEqual(['logo.png', 'shot.JPG', 'spec.pdf', 'clip.mp4'])
  expect(unreadableOf('data.json', 3_000_000)).toBe(
    'data.json is 2.9 MB, more than the pane reads.',
  )
  expect(unreadableOf('view.ts', 4000)).toBe('')
  expect(unreadableOf('dot.ico', 18)).toBe(
    'dot.ico is a binary file of 18 bytes, which the pane does not show.',
  )
  expect(read(TREE, 'blob', 'ab\0cd')).toMatchObject({
    as: 'diff',
    lines: [{ kind: 'meta', text: 'blob is a binary file, which the pane does not show.' }],
  })
})

test('turned to another folder the tab starts over there, keeping which list it shows; turned to the one it has, it keeps its place', () => {
  const there = rooted({ ...TREE, picked: 3, open: 'README.md' }, '/repo/.worktrees/parser')
  expect(there).toEqual({
    ...NO_FILES,
    home: TREE.home,
    mode: 'tree',
    root: '/repo/.worktrees/parser',
  })
  expect(rooted({ ...TREE, picked: 3 }, '/repo/app').picked).toBe(3)
})

test('what is typed in the box narrows the list to the paths that hold it, and the highlight and Enter work on what is left', () => {
  const found = filtered(FILES, 'HOOKS')
  expect(entriesOf(found).map(one => one.path)).toEqual(['hooks/view.ts', 'hooks/files.ts'])
  expect([found.picked, stepped(found, 5, 10).picked]).toEqual([0, 1])
  expect(entriesOf(filtered(TREE, 'view')).map(one => one.path)).toEqual(['hooks/view.ts'])
  expect(entriesOf(filtered(FILES, 'zzz'))).toEqual([])
  // Cleared, the highlight is on the file that was opened from it.
  expect(selected(filtered(found, ''), 'hooks/files.ts')).toMatchObject({ picked: 1, filter: '' })
})

test('asking git again keeps the highlight on the same file, wherever it now sorts', () => {
  const on = { ...FILES, picked: 2 }
  const next = refreshed(on, [{ path: 'a-new.ts', how: 'untracked' as const }, ...CHANGES], '')
  expect([entriesOf(next)[next.picked]?.path, next.picked]).toEqual(['old.ts', 3])
  expect(refreshed(on, [], '').picked).toBe(0)
})

test('an open file names the one before and after it in the list, and where its window stands', () => {
  const open = opened(
    { ...FILES, picked: 1 },
    'hooks/files.ts',
    linesOf(`@@ -1,90 +1,90 @@\n${Array.from({ length: 90 }, () => ' x').join('\n')}`),
  )
  expect([
    neighbourOf(open, -1),
    neighbourOf(open, 1),
    neighbourOf(opened(FILES, 'hooks/view.ts', []), -1),
  ]).toEqual(['hooks/view.ts', 'old.ts', undefined])
  // In the tree it steps over folders.
  expect(neighbourOf(read(TREE, 'hooks/view.ts', 'x'), 1)).toBe('notes.txt')
  expect([
    placeOf(open, 30),
    placeOf({ ...open, top: 60 }, 30),
    placeOf(opened(FILES, 'old.ts', []), 30),
  ]).toEqual(['2 of 5 · lines 1–30 of 90', '2 of 5 · lines 61–90 of 90', '3 of 5'])
  expect([placeOf(FILES, 3), placeOf(FILES, 30)]).toEqual(['1–3 of 5', ''])
})

test('a path too long for its column keeps its file’s name', () => {
  expect(clipped('hooks/view.ts', 20)).toBe('hooks/view.ts')
  expect(clipped('mods/acp/hooks/lanes/pane.tsx', 20)).toBe('mods/acp/h…/pane.tsx')
  expect(clipped('a-very-long-file-name-indeed.ts', 12)).toBe('…e-indeed.ts')
})

test('in a subfolder of its repository the changes are those under it, by their paths from it, and a listing git cut short keeps its whole rows', () => {
  const status = [
    ' M pkg/app/src/view.ts',
    '?? pkg/app/notes.txt',
    'R  pkg/app/new.ts',
    'pkg/app/was.ts',
    '',
  ].join('\0')
  expect(changesOf(status, '4\t1\tpkg/app/src/view.ts\n', 'pkg/app/')).toEqual([
    { path: 'src/view.ts', how: 'modified', added: 4, removed: 1 },
    { path: 'notes.txt', how: 'untracked' },
    { path: 'new.ts', how: 'renamed' },
  ])
  // Cut at its size limit, its last row is the start of a path and no file.
  expect(
    changesOf(' M a.ts\0?? b.ts\0?? src/half-a-na', '', '', true).map(change => change.path),
  ).toEqual(['a.ts', 'b.ts'])
  expect(summaryOf({ ...FILES, note: 'more than git could list at once' })).toBe(
    'app · 5 changed · more than git could list at once',
  )
})

test('a file is of the folder where it really is under it, whatever its path says', () => {
  expect([
    withinOf('/repo', '/repo/src/a.ts'),
    withinOf('/repo', '/repo'),
    withinOf('/repo', '/repo-other/a.ts'),
    withinOf('/repo', '/etc/passwd'),
  ]).toEqual([true, true, false, false])
})
