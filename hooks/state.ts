import { atom, read, update } from 'claude-code'
import { NONE, kept } from './view'
import type { EngineInterface } from 'claude-code'
import type { Entry, Tabs, View } from '../types'
import { journal } from './journal'

// The one pane every session's tab is drawn in: the engine raises no second pane while the person
// types in one.
export const PANE = 'acp'
export const KEPT = 200
export const tabs = atom({ plugin: 'acp', key: 'tabs' } as const, NONE, { shape: 'tabs-9' })

// The engine reads which state a file touches from an atom made in that file, so the pane's state
// is read and changed through these two.
/** The pane's state as it stands. */
export async function allOf($: EngineInterface): Promise<Tabs> {
  return read($, tabs)
}

/** Changes the pane's state, and has what the change added to a tab journalled. */
export async function alter($: EngineInterface, fn: (all: Tabs) => Tabs) {
  // What it was and what it became are taken as the change is made: reading them around it would be
  // two more calls a change.
  let changed: [Tabs, Tabs] | undefined
  await update($, tabs, all => {
    const next = fn(all)
    changed = [all, next]
    return next
  })
  if (changed) journal($, changed[0], changed[1], cwd)
}
export let cwd = '.'
/** The folder an agent works in unless its tab names another: the session's own. */
export const here = (folder: string) => {
  cwd = folder
}

/** Changes one tab's view; a tab closed meanwhile is left closed. */
export function change($: EngineInterface, name: string, fn: (view: View) => View) {
  return alter($, all => {
    const held = all.views[name]
    return held ? { ...all, views: { ...all.views, [name]: kept(fn(held), KEPT) } } : all
  })
}

export function say($: EngineInterface, name: string, entry: Entry) {
  return change($, name, view => ({ ...view, entries: [...view.entries, entry] }))
}

export async function viewOf($: EngineInterface, name: string) {
  return (await read($, tabs)).views[name]
}

// What the pane is drawn on, named at every open: the grey the engine gives the seat beside the
// chat, so the whole window has it too and neither is taken for Claude Code's own screen.
const GROUND = '#262626'

/** Opens the pane, or seats it anew: beside the chat unless told the whole window, and taking the
 * keys when asked. */
export function raise($: EngineInterface, how: { focus?: true; placement?: 'full' } = {}) {
  return $.ui.open({ id: PANE, title: 'ACP', backgroundColor: GROUND, ...how })
}

// How long a notice to the main session is tried for, a second apart: longer than an agent is given
// to open.
const TELLS = 30

/** Tells the main session, in a turn Claude may still be in. A reader holds the hook that started
 * it, and while that is a tool of Claude's still running the engine takes no prompt from it: the
 * notice is tried again until that hook has ended. */
export async function tell($: EngineInterface, text: string) {
  for (let tries = 0; tries < TELLS; tries++) {
    if (
      await $.prompt.submit({ text, wait: false }).then(
        () => true,
        () => false,
      )
    )
      return
    await $.clock.sleep(1000)
  }
}

/** Whether the person is typing in the pane: what Claude opens then opens behind the tab on show.
 * */
export async function isHeld($: EngineInterface) {
  return (await $.ui.panes()).some(pane => pane.id === PANE && pane.isFocused)
}
