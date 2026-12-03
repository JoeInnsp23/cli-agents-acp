import type { EngineInterface, Register } from 'claude-code'

import type { Tabs } from '../types'

import { act, attempt } from './acts'
import { keyed, listOf } from './box'
import type { Act } from './box'
import { Edge, FilesBar, FilesWindow, Hint, Prompt, Rows, Said, Status, Strip } from './drawn'
import type { Frame } from './drawn'
import { entriesOf, neighbourOf } from './files/files'
import { allOf, alter, PANE } from './state'
import { EMPTY, FILES, scrolled, turned } from './view'

// The rows of a list on show at once; Up and Down bring the rest through them.
const LISTED = 8
// The window what was said shows through, as last drawn: the key and wheel hooks scroll by it.
let room = 20
let columns = 80
// The box's text is the engine's alone, so a row clicked, which Enter did not empty, is followed by
// a new box under another key.
let boxes = 0
const boxKey = () => (boxes ? `prompt.${boxes}` : 'prompt')

/** With the box empty the files tab's side arrows step from file to file, and in its tree open and
 * shut a folder. Says whether the key was the files tab's to take. */
async function sideways($: EngineInterface, by: 1 | -1): Promise<boolean> {
  const all = await allOf($)
  if (all.shown !== FILES || all.draft !== '') return false
  const row = entriesOf(all.files)[all.files.picked]?.row
  const path = all.files.open === null ? undefined : neighbourOf(all.files, by)
  if (path) await attempt($, FILES, { do: 'file', path })
  else if (all.files.open === null && row?.isDir && row.isOpen !== by > 0)
    await attempt($, FILES, { do: 'folder', path: row.path })
  return true
}

/** Up, Down and Escape: the rows' where there are rows to walk or a choice to leave; with none the
 * arrows scroll what was said, and Escape is the engine's. Says whether the key was taken. */
async function walked($: EngineInterface, key: 'up' | 'down' | 'escape'): Promise<boolean> {
  if (keyed(await allOf($), key, room)) {
    await alter($, all => keyed(all, key, room) ?? all)
    return true
  }
  if (key === 'escape') return false
  await alter($, all => scrolled(all, key === 'up' ? 1 : -1, columns, room))
  return true
}

/** The rows the window is left once the tabs, the status, two rules, the list, the hint and the
 * box have theirs. */
function roomFor(all: Tabs, list: ReturnType<typeof listOf>, rows: number) {
  const isNone = all.asking !== null && list.rows.length === 0
  const listed = list.rows.length + Number(list.above > 0) + Number(list.below > 0) + Number(isNone)
  return Math.max(3, rows - 5 - listed - Math.ceil((all.draft.length + 12) / columns))
}

type On = Parameters<Register>[0]

/** The pane's keys. A key is named with no modifier, so plain n and p pass through here to the box.
 * A pane filling the window raises none. */
function keys(on: On) {
  on(
    'ui.key',
    {
      component: 'Pane',
      key: ['n', 'p', 'up', 'down', 'left', 'right', 'escape', 'pageup', 'pagedown'],
    },
    async ($, e, next) => {
      const { key } = e
      if (key === 'n' || key === 'p') {
        if (!e.ctrl) return next(e)
        await alter($, all => turned(all, key === 'n' ? 1 : -1))
        return {}
      }
      if (key === 'left' || key === 'right')
        return (await sideways($, key === 'left' ? -1 : 1)) ? {} : next(e)
      // Under a page, since a line can take more rows than its length says.
      if (key === 'pageup' || key === 'pagedown') {
        const by = (key === 'pageup' ? 1 : -1) * Math.max(1, Math.floor(room * 0.75))
        await alter($, all => scrolled(all, by, columns, room))
        return {}
      }
      if (key !== 'up' && key !== 'down' && key !== 'escape') return {}
      return (await walked($, key)) ? {} : next(e)
    },
  )
}

/** The pane's wheel and where its keys stay. */
function moves(on: On) {
  // The wheel over the pane: the engine has no rows of its own to move here, the window is the
  // mod's.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.origin.kind === 'person') await alter($, all => scrolled(all, -e.by, columns, room))

    return next(e)
  })

  // The keys stay with the box: whatever a Tab or a click would move the ring onto, it lands there.
  // The engine's own stops pass.
  on('ui.focus', { component: 'Pane', requestId: PANE }, ($, e, next) =>
    next(e.element === undefined || e.element === boxKey() ? e : { ...e, element: boxKey() }),
  )
}

/** What the pane draws. */
function drawing(on: On) {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const all = await allOf($)
    const name = all.shown
    const view = all.views[name] ?? (name === FILES ? EMPTY : undefined)
    if (!view) return <Text dimColor>No session is open. /acp and an agent’s name opens one.</Text>
    const isFull = e.props.placement === 'full'
    const list = listOf(all, LISTED)
    columns = e.props.bodyColumns
    room = roomFor(all, list, e.props.scroll.bodyRows)
    const pick = async (asked: Act) => {
      boxes++
      await act($, asked, isFull)
    }
    const { isFocused } = e.props
    const f: Frame = {
      ...{ ui, all, name, view, list },
      ...{ isFull, isFocused, columns, room, boxKey: boxKey(), pick },
    }

    // Drawn foot first: the ring keeps its place by position, so the box is the first control and
    // all that a click presses comes after it.
    return (
      <Box flexDirection="column-reverse">
        {Prompt($, f)}
        {Hint(f)}
        {Rows(f)}
        {Edge($, f)}
        {name === FILES ? FilesWindow($, f) : Said(f)}
        {name === FILES ? (
          FilesBar($, f)
        ) : (
          <Text dimColor wrap="truncate-end">
            {'─'.repeat(columns)}
          </Text>
        )}
        {Status(f)}
        {Strip($, f)}
      </Box>
    )
  })
}

/** The pane: what its keys, wheel and clicks do, and what it draws. */
export function pane(on: On) {
  keys(on)
  moves(on)
  drawing(on)
}
