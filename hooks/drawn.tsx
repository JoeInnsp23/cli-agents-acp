import type { EngineInterface } from 'claude-code'

import type { Tabs, View } from '../types'

import { act, attempt, fill } from './acts'
import { actOf, hintOf, typed } from './box'
import type { Act, listOf } from './box'
import {
  clipped,
  countOf,
  entriesOf,
  neighbourOf,
  placeOf,
  shut,
  sourceOf,
  summaryOf,
  windowOf,
} from './files/files'
import { allOf, alter, raise } from './state'
import { blocksOf, cutOf, depthOf, FILES, fitted, hueOf, INDENT, shownOf, statusOf } from './view'

const LABELLED = 32
// Who a run of lines is headed by, on a solid chip of what colour; an agent's is headed by its
// tab's name.
const HEAD = {
  you: { name: 'You', color: '#7b3f6e' },
  claude: { name: 'Claude', color: '#8c2f39' },
  agent: { name: '', color: '' },
} as const
// The solid chip a changed file's row leads with, by how it changed.
const HOW = {
  holds: { mark: '•', color: '#4a4a4a' },
  modified: { mark: 'M', color: '#3d5a80' },
  added: { mark: 'A', color: '#2e6b3a' },
  untracked: { mark: '?', color: '#2e6b3a' },
  deleted: { mark: 'D', color: '#8c2f39' },
  renamed: { mark: 'R', color: '#7b3f6e' },
} as const
// The solid chips agents speak under, one an agent by `hueOf`, none near the person's plum or
// Claude's wine. In `hueOf`'s order kimi is first, then codex, agy, opencode and claude: agy's
// olive, codex's teal and opencode's blue are the ones their seats had.
const HUES = [
  '#2e6b3a',
  '#1f6f6b',
  '#5f6b1e',
  '#3d5a80',
  '#4b3f8c',
  '#4a5568',
  '#1d5c7a',
  '#3a6b5c',
]
const TAB = { color: '#ffffff', backgroundColor: '#4a4a4a' }

/** What every part of the pane is drawn from: the engine's elements, the pane's state, the tab on
 * show, and the window as it was measured for this drawing. A part that acts is handed `$` beside
 * it: the engine takes `$` in no object. */
export type Frame = {
  ui: ReturnType<EngineInterface['ui']['resolve']>
  all: Tabs
  name: string
  view: View
  list: ReturnType<typeof listOf>
  isFull: boolean
  isFocused: boolean
  columns: number
  room: number
  boxKey: string
  /** Runs a row that was clicked, which leaves the box's text behind. */
  pick: (asked: Act) => Promise<void>
}

const onFiles = (f: Frame) => f.name === FILES
const rule = (f: Frame) => '─'.repeat(f.columns)

/** The box. The text in it is the engine's alone: it empties itself on Enter, and a hook that
 * wrote there would fight the typing. */
export function Prompt($: EngineInterface, f: Frame) {
  const { Input } = f.ui
  const { all, list } = f
  const placeholder = all.asking
    ? `Type to narrow the ${all.asking}s`
    : onFiles(f)
      ? 'Type to find a file, or / for the commands'
      : f.view.table
        ? `Say to ${f.name}: every seat hears it`
        : `Message ${f.name}`
  const idle = list.rows.length ? 'run' : onFiles(f) ? 'open' : 'send'
  const submitLabel = all.asking === 'tab' ? 'show' : all.asking ? 'set' : idle
  return (
    <Input
      key={f.boxKey}
      placeholder={placeholder}
      submitLabel={submitLabel}
      autoFocus
      onInput={draft => alter($, held => typed(held, draft))}
      onSubmit={async draft => act($, actOf({ ...(await allOf($)), draft }), f.isFull)}
    />
  )
}

/** The line over the box that says what the keys do now. */
export function Hint(f: Frame) {
  const { Text } = f.ui
  return (
    <Text dimColor wrap="truncate-end">
      {hintOf(f.all, f.isFull)}
    </Text>
  )
}

/** The rows the box offers, over it: rows under it fall off a pane taller than its window. */
export function Rows(f: Frame) {
  const { Box, Button, Text } = f.ui
  const { all, list, columns } = f
  // A long name is cut, so what it does stays on the row.
  const wide = Math.min(LABELLED, Math.max(0, ...list.rows.map(row => row.label.length)))
  return (
    <Box key="list" flexDirection="column">
      {list.above > 0 && <Text dimColor>{`  ↑ ${list.above} more`}</Text>}
      {list.rows.map(row => (
        <Button key={`pick:${row.label}`} plain onPress={() => f.pick(row.act)}>
          <Text
            bold={row.isPicked}
            inverse={row.isPicked}
          >{`${row.isPicked ? '▸' : ' '} ${fitted(row.label, wide).padEnd(wide)}`}</Text>
          <Text dimColor>{`  ${fitted(row.detail, columns - wide - 4)}`}</Text>
        </Button>
      ))}
      {list.below > 0 && <Text dimColor>{`  ↓ ${list.below} more`}</Text>}
      {all.asking !== null && list.rows.length === 0 && (
        <Text dimColor>{`  no ${all.asking} matches`}</Text>
      )}
    </Box>
  )
}

/** The rule under the window: where an open file stands, or the way back to the latest lines. */
export function Edge($: EngineInterface, f: Frame) {
  const { Button, Text } = f.ui
  const { all, columns } = f
  const place = onFiles(f) ? placeOf(all.files, f.room) : ''
  if (place)
    return (
      <Text dimColor wrap="truncate-end">
        {`── ${place} ${rule(f)}`.slice(0, columns)}
      </Text>
    )
  if (all.back === 0)
    return (
      <Text dimColor wrap="truncate-end">
        {rule(f)}
      </Text>
    )
  return (
    <Button key="latest" plain onPress={() => alter($, held => ({ ...held, back: 0 }))}>
      <Text wrap="truncate-end">
        {`── ↓ ${all.back} lines to the latest · click to go there ${rule(f)}`.slice(0, columns)}
      </Text>
    </Button>
  )
}

type Shown = ReturnType<typeof windowOf>[number]

/** A changed file's row: how it changed, its name set to one width, and what git counted. */
function ChangeRow($: EngineInterface, f: Frame, { path, isPicked, change }: Shown, named: number) {
  const { Button, Text } = f.ui
  if (!change) return null
  return (
    <Button key={`file:${path}`} plain onPress={() => attempt($, f.name, { do: 'file', path })}>
      <Text
        bold
        color="#ffffff"
        backgroundColor={HOW[change.how].color}
      >{` ${HOW[change.how].mark} `}</Text>
      <Text inverse={isPicked}>{` ${clipped(path, named).padEnd(named)} `}</Text>
      {change.added === undefined ? (
        <Text dimColor>{countOf(change).padStart(11)}</Text>
      ) : (
        <Text color="success">{(change.added ? `+${change.added}` : '').padStart(5)}</Text>
      )}
      {change.added !== undefined && (
        <Text color="error">{(change.removed ? `−${change.removed}` : '').padStart(6)}</Text>
      )}
    </Button>
  )
}

/** A row of the tree: a folder, open or shut, or a file, marked where it changed. */
function TreeRow($: EngineInterface, f: Frame, { path, isPicked, row }: Shown) {
  const { Button, Text } = f.ui
  const fold = row?.isDir ? (row.isOpen ? '▾ ' : '▸ ') : '  '
  return (
    <Button
      key={`${row?.isDir ? 'dir' : 'file'}:${path}`}
      plain
      onPress={() => attempt($, f.name, { do: row?.isDir ? 'folder' : 'file', path })}
    >
      <Text
        bold
        color="#ffffff"
        backgroundColor={row?.how ? HOW[row.how].color : undefined}
      >{` ${row?.how ? HOW[row.how].mark : ' '} `}</Text>
      <Text
        inverse={isPicked}
        bold={row?.isDir}
      >{` ${'  '.repeat(row?.depth ?? 0)}${fold}${row?.name}${row?.isDir ? '/' : ''} `}</Text>
    </Button>
  )
}

/** The file open in the files tab. A diff is the engine's own drawing of one, as its /diff panel
 * has it; a file as itself is Markdown set as it reads, or code numbered a line a row; what is
 * neither is said plainly. */
function OpenFile(f: Frame) {
  const { Code, Markdown, Text } = f.ui
  const { files } = f.all
  const opening = files.lines.slice(files.top, files.top + f.room)
  const source = opening.map(line => line.text).join('\n')
  const diffed = sourceOf(opening)
  const plain = opening.map(line => (
    <Text dimColor wrap="truncate-end">
      {line.text || ' '}
    </Text>
  ))
  if (files.open === null) return null
  if (files.as === 'diff')
    return diffed ? (
      <Code source={diffed} format="diff" path={files.open} wrap="truncate-end" />
    ) : (
      plain
    )
  // What stands in a file's place when it is not shown: said plainly, not drawn as its text.
  if (opening.length > 0 && opening.every(line => line.kind === 'meta')) return plain
  return /\.(md|markdown)$/i.test(files.open) ? (
    <Markdown text={source} />
  ) : (
    <Code source={source} path={files.open} startLine={files.top + 1} wrap="truncate-end" />
  )
}

/** The files tab's window: the changed files or the tree, or the file open. */
export function FilesWindow($: EngineInterface, f: Frame) {
  const { Box, Text } = f.ui
  const { files } = f.all
  const isList = files.open === null
  // The changed files' names are set to one width, so what git counted lines up.
  const named = Math.min(
    f.columns - 18,
    Math.max(0, ...entriesOf(files).map(one => one.path.length)),
  )
  return (
    <Box key="files" height={f.room} overflow="hidden" flexDirection="column">
      {isList &&
        windowOf(files, f.room).map(one =>
          one.change ? ChangeRow($, f, one, named) : TreeRow($, f, one),
        )}
      {OpenFile(f)}
      {isList && files.mode === 'changes' && files.changes.length === 0 && (
        <Text dimColor>
          {files.note ? `git says: ${files.note}.` : 'Nothing here differs from the last commit.'}
        </Text>
      )}
      {isList && files.filter !== '' && entriesOf(files).length === 0 && (
        <Text dimColor>{`No file here matches "${files.filter}".`}</Text>
      )}
    </Box>
  )
}

type Spoken = ReturnType<typeof blocksOf>[number]

/** The chip a run of lines is headed by: who spoke, and to whom. */
function Speaker(f: Frame, block: Spoken) {
  const { Box, Text } = f.ui
  if (block.who === 'pane') return null
  const seat = f.all.views[block.name ? `${f.name}/${block.name}` : f.name]
  const backgroundColor =
    block.who === 'agent' ? HUES[hueOf(seat?.agent ?? '')] : HEAD[block.who].color
  const to = block.to ? ` → ${block.to.join(', ')}` : ''
  return (
    <Box>
      <Text bold color="#ffffff" backgroundColor={backgroundColor}>
        {` ${block.name ?? (HEAD[block.who].name || f.name)}${to} `}
      </Text>
    </Box>
  )
}

/** What was said in a session's tab. The engine keeps a focused box in view and so scrolls nothing
 * over it: the window is cut here, and scrolled by leaving the latest lines out. A few lines start
 * at its top; more are held to its foot. */
export function Said(f: Frame) {
  const { Box, Markdown, Text } = f.ui
  const { all, view } = f
  const isShort = all.back === 0 && depthOf(view, f.columns) < f.room
  return (
    <Box
      height={f.room}
      overflow="hidden"
      flexDirection="column"
      justifyContent={isShort ? 'flex-start' : 'flex-end'}
    >
      <Box key="entries" flexDirection="column" flexShrink={0}>
        {blocksOf(cutOf(view, all.back)).map(block => (
          <Box flexDirection="column" marginTop={1}>
            {Speaker(f, block)}
            <Box flexDirection="column" paddingLeft={block.who === 'pane' ? 0 : INDENT}>
              {block.entries.map(entry =>
                entry.kind === 'agent' ? (
                  <Markdown text={entry.text} />
                ) : (
                  <Text
                    dimColor={entry.kind === 'tool' || entry.kind === 'note'}
                  >{`${entry.kind === 'tool' ? '⏺ ' : ''}${entry.text}`}</Text>
                ),
              )}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** Over the files tab's window: which list it shows, or with a file open the way back, the files
 * either side and, for one that changed, its other form. */
export function FilesBar($: EngineInterface, f: Frame) {
  const { Box, Button, Text } = f.ui
  const { name } = f
  const { files } = f.all
  const step = (by: number) => {
    const path = neighbourOf(files, by)
    return path ? attempt($, name, { do: 'file', path }) : undefined
  }
  if (files.open === null)
    return (
      <Box flexDirection="row" gap={2}>
        {(['changes', 'tree'] as const).map(mode => (
          <Button key={`mode:${mode}`} plain onPress={() => attempt($, name, { do: 'mode', mode })}>
            <Text
              inverse={files.mode === mode}
              bold={files.mode === mode}
              underline={files.mode !== mode}
            >{` ${mode} `}</Text>
          </Button>
        ))}
      </Box>
    )
  return (
    <Box flexDirection="row" gap={2}>
      <Button
        key="back"
        plain
        onPress={() => alter($, held => ({ ...held, files: shut(held.files) }))}
      >
        <Text underline>{`← ${files.mode === 'tree' ? 'tree' : 'changes'}`}</Text>
      </Button>
      <Button key="previous" plain onPress={() => step(-1)}>
        <Text bold dimColor={!neighbourOf(files, -1)}>
          {' ‹ '}
        </Text>
      </Button>
      <Button key="next" plain onPress={() => step(1)}>
        <Text bold dimColor={!neighbourOf(files, 1)}>
          {' › '}
        </Text>
      </Button>
      {files.changes.some(change => change.path === files.open) && (
        <Button key="as" plain onPress={() => attempt($, name, { do: 'as' })}>
          <Text underline>{files.as === 'file' ? 'show its diff' : 'show the file'}</Text>
        </Button>
      )}
      {files.hasEditor && (
        <Button key="outside" plain onPress={() => attempt($, name, { do: 'outside' })}>
          <Text underline>open in editor</Text>
        </Button>
      )}
    </Box>
  )
}

/** What the tab on show is set to, or the files tab's count of what changed. */
export function Status(f: Frame) {
  const { Box, Text } = f.ui
  return (
    <Box key="status">
      <Text dimColor wrap="truncate-end">
        {onFiles(f) ? summaryOf(f.all.files) : statusOf(f.view)}
      </Text>
    </Box>
  )
}

/** The top of the pane: the tabs to the left, the files tab and the pane's size to the right, each
 * a press. */
export function Strip($: EngineInterface, f: Frame) {
  const { Box, Button, Text } = f.ui
  const { all, name } = f
  const isOn = onFiles(f)
  // A tab clicked from the prompt takes the keys as well as the show.
  const show = async (tab: string) => {
    await attempt($, name, { do: 'show', name: tab })
    if (!f.isFocused) await raise($, { focus: true })
  }
  const count = all.files.changes.length ? ` ${all.files.changes.length}` : ''
  return (
    <Box flexDirection="row-reverse" justifyContent="space-between">
      <Box flexDirection="row" gap={2}>
        <Button key="files" plain onPress={() => attempt($, name, { do: 'files' })}>
          <Text inverse={isOn} bold={isOn} {...(isOn ? {} : TAB)}>{` files${count} `}</Text>
        </Button>
        <Button key="full" plain onPress={() => fill($, f.isFull)}>
          <Text underline>{f.isFull ? 'side pane' : 'full screen'}</Text>
        </Button>
      </Box>
      <Box key="tabs" flexDirection="row" gap={1}>
        {shownOf(all).map(tab => (
          <Button key={`tab:${tab}`} plain onPress={() => show(tab)}>
            <Text inverse={tab === name} bold={tab === name} {...(tab === name ? {} : TAB)}>
              {` ${tab}${all.views[tab]?.isRunning ? ' ●' : ''} `}
            </Text>
          </Button>
        ))}
      </Box>
    </Box>
  )
}
