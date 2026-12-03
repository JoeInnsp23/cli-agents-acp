import { expect, tier } from 'claude-code/testing'
import {
  controlsOf,
  drawnOf,
  entriesOf,
  linesOf,
  mount,
  shows,
  start,
  statusOf,
  tabsOf,
  test,
  type,
  use,
} from './kit'
import { world } from './world'
import type { Mounted } from './kit'

tier('user')
/** The source and form of what the files tab hands the engine's code drawing. */
const codeOf = async (ui: Mounted) =>
  (await drawnOf(ui)).find(node => node.type === 'Code')?.props as
    { source?: string; path?: string; startLine?: number; format?: string } | undefined

const GIT = (args: string[]) => {
  if (args[0] === 'rev-parse') return '\n'
  if (args[0] === 'status') return ' M src/parser.ts\0?? notes.txt\0'
  if (args.includes('--numstat')) return '2\t1\tsrc/parser.ts\n'
  if (args.includes('--no-index'))
    return 'diff --git a/notes.txt b/notes.txt\n@@ -0,0 +1 @@\n+remember the tests\n'
  return 'diff --git a/src/parser.ts b/src/parser.ts\n@@ -1,2 +1,3 @@\n const a = 1\n-const b = 2\n+const b = 3\n+const c = 4\n'
}

test('/acp files shows what changed in the folder, a click opens a file’s diff, and back returns to the list', async ($, on) => {
  const w = world(on, { git: GIT })
  await start($)
  expect(await type($, 'files')).toMatchObject({ text: 'The files tab is in the ACP pane.' })
  const ui = await mount($)

  expect(w.ran[0]).toEqual(['git', 'status', '--porcelain=v1', '-z', '-uall', '--', '.', '/repo'])
  expect(await statusOf(ui)).toBe('repo · 2 changed')
  expect(await linesOf(ui, 'files')).toEqual([
    'M',
    'src/parser.ts',
    '+2',
    '−1',
    '?',
    'notes.txt',
    'new',
  ])
  expect(w.spawned).toEqual([])
  await ui.press({ key: 'file:src/parser.ts' })
  expect(w.ran.at(-1)).toEqual(['git', 'diff', 'HEAD', '--', 'src/parser.ts', '/repo'])
  expect(await statusOf(ui)).toBe('src/parser.ts · modified · +2 −1')
  // Its diff is the engine's own drawing of one: numbered, marked and banded, with none of git's
  // preamble.
  expect(await codeOf(ui)).toMatchObject({
    format: 'diff',
    path: 'src/parser.ts',
    source: '@@ -1,2 +1,3 @@\n const a = 1\n-const b = 2\n+const b = 3\n+const c = 4',
  })
  // From an open file the next one is a press away, with no trip back to the list.
  await ui.press({ key: 'next' })
  expect(await statusOf(ui)).toBe('notes.txt · untracked · new')
  await ui.press({ key: 'back' })
  expect(await statusOf(ui)).toBe('repo · 2 changed')
  // What is typed in the box finds a file, and Enter opens it: one git does not track is shown
  // whole, as added.
  await ui.input({ key: 'prompt', text: 'note', kind: 'change' })
  expect(await linesOf(ui, 'files')).toEqual(['?', 'notes.txt', 'new'])
  await ui.input({ key: 'prompt', text: 'note' })
  expect((await codeOf(ui))?.source).toBe('@@ -0,0 +1,1 @@\n+remember the tests')
  await ui.input({ key: 'prompt', text: '/close' })
  expect(w.closed).toEqual(['acp'])
})

test('the files tab sits beside a session’s tab, and a folder that is no repository says so', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)
  await ui.press({ key: 'files' })
  expect(await statusOf(ui)).toBe('repo · not a git repository')
  expect(await tabsOf(ui)).toEqual(['stub'])
  await ui.press({ key: 'tab:stub' })
  expect(await tabsOf(ui)).toEqual(['[stub]'])
  expect(w.closed).toEqual([])
})

test('the files tab’s tree lists the folder, opens a folder on a click, and shows a file as itself, coloured as its kind of code', async ($, on) => {
  const w = world(on, { git: GIT })
  await start($)
  await type($, 'files')
  const ui = await mount($)
  await ui.press({ key: 'mode:tree' })
  expect(w.looked).toEqual(['list /repo'])
  expect(await linesOf(ui, 'files')).toEqual(['•', '▸ src/', '', 'logo.png', '', 'README.md'])
  await ui.press({ key: 'dir:src' })
  expect(w.looked.at(-1)).toBe('list /repo/src')
  expect(await linesOf(ui, 'files')).toEqual([
    '•',
    '▾ src/',
    'M',
    'parser.ts',
    '',
    'logo.png',
    '',
    'README.md',
  ])
  await ui.press({ key: 'file:src/parser.ts' })
  expect(w.looked.at(-1)).toBe('read /repo/src/parser.ts')
  expect(await codeOf(ui)).toMatchObject({
    source: 'const a = 1\nconst b = 3',
    path: 'src/parser.ts',
    startLine: 1,
  })
  // Its own program opens it too, as text: nothing a file names is run.
  await ui.press({ key: 'outside' })
  expect(w.ran.at(-1)).toEqual(['open', '-t', '/repo/src/parser.ts', ''])
  // A changed file read from the tree can be turned to its diff, and back.
  await ui.press({ key: 'as' })
  expect((await codeOf(ui))?.format).toBe('diff')
  await ui.press({ key: 'back' })
  // A picture is opened by the program the machine shows pictures with, and never read here.
  await ui.press({ key: 'file:logo.png' })
  expect(w.ran.at(-1)).toEqual(['open', '/repo/logo.png', ''])
  // The notice says what was done, which is to hand the file over: what the other program makes of
  // it is not known here.
  expect(w.toasts).toEqual([
    'Sent src/parser.ts to your text editor.',
    'Sent logo.png to the program that opens it.',
  ])
  expect(w.looked.filter(one => one.startsWith('read')).at(-1)).toBe('read /repo/src/parser.ts')
  await ui.press({ key: 'file:README.md' })
  expect((await drawnOf(ui)).find(node => node.type === 'Markdown')?.props.text).toBe(
    '# Title\n\nSome text.',
  )
})

test('the files tab opened from an agent’s tab looks at that agent’s folder, asks git again as the agent works, and turns to another folder when told', async ($, on) => {
  const w = world(on, { git: GIT, stored: { on: true } })
  await start($)
  await use($, 'start', { agent: 'stub', cwd: '/repo/.worktrees/parser' })
  const ui = await mount($)
  const asked = () => w.ran.filter(run => run[1] === 'status').map(run => run.at(-1))
  await ui.press({ key: 'files' })
  expect(asked()).toEqual(['/repo/.worktrees/parser'])
  expect(await statusOf(ui)).toBe('parser · 2 changed')
  // The agent edits a file: the list is asked for again, unprompted.
  w.push([{ type: 'tool', title: 'Edit src/parser.ts' }])
  await shows(ui, /parser · 2 changed/)
  expect(asked()).toEqual(['/repo/.worktrees/parser', '/repo/.worktrees/parser'])
  await ui.input({ key: 'prompt', text: '/folder this' })
  expect(asked().at(-1)).toBe('/repo')
  expect(await statusOf(ui)).toBe('repo · 2 changed')
})

test('the files tab hands another program only a real file of its own folder, reads no file past its size, and treats a script-bearing picture as text', async ($, on) => {
  const w = world(on, {
    git: args =>
      args[0] === 'rev-parse'
        ? '\n'
        : args[0] === 'status'
          ? '?? link.pdf\0 M big.ts\0?? icon.svg\0'
          : args.includes('--numstat')
            ? '9\t0\tbig.ts\n'
            : '@@ -0,0 +1 @@\n+<svg/>\n',
  })
  await start($)
  await type($, 'files')
  const ui = await mount($)
  // A link named for a picture leads anywhere: it is not followed.
  await ui.press({ key: 'file:link.pdf' })
  expect(w.toasts).toEqual(['link.pdf is a link, which the pane does not follow.'])
  expect(w.ran.filter(run => run[0] === 'open')).toEqual([])
  // Turned from its diff to the file itself, one too big is said to be and not read.
  await ui.press({ key: 'file:big.ts' })
  await ui.press({ key: 'as' })
  expect(await linesOf(ui, 'files')).toEqual(['big.ts is 2.9 MB, more than the pane reads.'])
  // The same button turns it back to its diff: what it said was of the file, not the diff.
  await ui.press({ key: 'as' })
  expect((await codeOf(ui))?.format).toBe('diff')
  await ui.press({ key: 'as' })
  expect(w.looked.filter(one => one.startsWith('read'))).toEqual([])
  await ui.press({ key: 'back' })
  await ui.press({ key: 'file:icon.svg' })
  expect((await codeOf(ui))?.format).toBe('diff')
  expect(w.ran.filter(run => run[0] === 'open')).toEqual([])
})

test('in a subfolder of a repository the files tab lists and opens what is under it, and where git cannot run it says so', async ($, on) => {
  const w = world(on, {
    uname: 'Linux',
    git: args =>
      args[0] === 'rev-parse'
        ? 'pkg/app/\n'
        : args[0] === 'status'
          ? ' M pkg/app/src/parser.ts\0'
          : args.includes('--numstat')
            ? '2\t1\tpkg/app/src/parser.ts\n'
            : '@@ -1 +1 @@\n-a\n+b\n',
  })
  await start($)
  await type($, 'files')
  const ui = await mount($)
  expect(w.ran.slice(0, 3)).toEqual([
    ['git', 'status', '--porcelain=v1', '-z', '-uall', '--', '.', '/repo'],
    ['git', 'rev-parse', '--show-prefix', '/repo'],
    ['git', 'diff', '--numstat', 'HEAD', '--', '.', '/repo'],
  ])
  expect(await linesOf(ui, 'files')).toEqual(['M', 'src/parser.ts', '+2', '−1'])
  await ui.press({ key: 'file:src/parser.ts' })
  expect(w.ran.at(-1)).toEqual(['git', 'diff', 'HEAD', '--', 'src/parser.ts', '/repo'])
  // Off macOS there is no opener that takes a file as text and runs nothing, so none is offered.
  expect(await controlsOf(ui)).not.toContain('outside')
})

test('a files tab git cannot serve says so, from the command and from inside the tab', async ($, on) => {
  const w = world(on, { gitFails: true })
  await start($)
  expect(await type($, 'files')).toMatchObject({
    text: expect.stringMatching(/^The files tab could not ask git: .*spawn git ENOENT$/),
  })
  const ui = await mount($)
  await ui.input({ key: 'prompt', text: '/refresh' })
  expect(w.toasts).toEqual([
    expect.stringMatching(/^The files tab could not do that: .*spawn git ENOENT$/),
  ])
})

test('the files tab says git’s failure whichever way it was opened: typed in an agent’s tab, or clicked', async ($, on) => {
  const w = world(on, { gitFails: true })
  await start($)
  await type($, 'stub')
  const ui = await mount($)
  await ui.input({ key: 'prompt', text: '/files' })
  expect(w.toasts).toEqual([
    expect.stringMatching(/^The files tab could not do that: .*spawn git ENOENT$/),
  ])
  expect(await entriesOf(ui)).toEqual([])
  // The reason stays in the tab once the toast has gone, where it would otherwise say nothing
  // differs.
  expect(await statusOf(ui)).toMatch(/^repo · git could not run: .*spawn git ENOENT$/)
  await ui.press({ key: 'mode:tree' })
  await ui.press({ key: 'mode:changes' })
  await ui.input({ key: 'prompt', text: '/refresh' })
  expect(w.toasts).toHaveLength(2)
})
