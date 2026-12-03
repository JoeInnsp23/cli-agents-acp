import type { EngineInterface } from 'claude-code'
import type { Act } from './box'
import { FILES, note, showing } from './view'
import { rooted, toggled } from './files/files'
import { call, messageOf } from './bridge'
import { asked as asking, typed } from './box'
import { cancel, end, failed, pickedOf, send, sessionOf } from './sessions'
import { allOf, alter, cwd, raise, say, viewOf } from './state'
import { list, openFile, outside, refresh } from './files/filing'

/** Does to the named tab what one of the pane's commands asked, for the person's Enter or Claude's
 * tool; a setting the agent refuses rejects. */
export async function perform($: EngineInterface, name: string, asked: Act) {
  if (asked.do === 'send') await send($, name, asked.text)
  if (asked.do === 'say' && asked.text) await say($, name, note(asked.text))
  if (asked.do === 'show')
    await alter($, all => (asked.name in all.views ? showing(all, asked.name) : all))
  // The files tab follows the tab it is opened from: an agent's own folder, else the session's.
  if (asked.do === 'files' && name !== FILES) {
    const root = (await viewOf($, name))?.cwd ?? cwd
    await alter($, all => ({
      ...showing(all, FILES),
      files: { ...rooted({ ...all.files, home: cwd }, root), back: name },
    }))
  }
  // Asked for again from itself, it gives way to the tab it was opened from.
  if (asked.do === 'files' && name === FILES)
    await alter($, all => (all.files.back in all.views ? showing(all, all.files.back) : all))
  if (asked.do === 'root') await alter($, all => ({ ...all, files: rooted(all.files, asked.path) }))
  if (asked.do === 'files' || asked.do === 'refresh' || asked.do === 'root') await refresh($)
  if (asked.do === 'file') await openFile($, asked.path)
  if (asked.do === 'outside') {
    const { files } = await allOf($)
    if (files.open !== null) await outside($, files.open, true)
  }
  if (asked.do === 'as') {
    const { files } = await allOf($)
    if (files.open !== null) await openFile($, files.open, files.as === 'file' ? 'diff' : 'file')
  }
  if (asked.do === 'mode') {
    await alter($, all => ({
      ...all,
      files: { ...all.files, mode: asked.mode, picked: 0, open: null, lines: [], top: 0 },
    }))
    if (asked.mode === 'tree' && !(await allOf($)).files.dirs['']) await list($, '')
  }
  if (asked.do === 'folder') {
    await alter($, all => ({ ...all, files: toggled(all.files, asked.path) }))
    const { files } = await allOf($)
    if (files.expanded.includes(asked.path) && !files.dirs[asked.path]) await list($, asked.path)
  }
  if (asked.do === 'cancel') await cancel($, name)
  if (asked.do === 'close') await end($, name)
  if (asked.do === 'set') {
    const { what, value } = asked
    const agent = (await viewOf($, name))?.agent ?? ''
    await call($, 'POST', `/sessions/${await sessionOf($, name)}/${what}`, { value })
    if (what === 'mode') return
    const picked = await pickedOf($)
    await $.store.set('picked', { ...picked, [agent]: { ...picked[agent], [what]: value } })
  }
}

// What is asked of the files tab, from whichever tab: its failures have no tab to be noted in.
const FILED = ['files', 'refresh', 'root', 'file', 'folder', 'mode', 'as', 'outside']

/** Does what was asked of the named tab and says a failure where the person is looking: for the
 * files tab a toast, for a session a note in its tab. */
export async function attempt($: EngineInterface, name: string, asked: Act) {
  await perform($, name, asked).catch(async error => {
    if (FILED.includes(asked.do)) $.ui.toast(`The files tab could not do that: ${messageOf(error)}`)
    else await failed($, name, error)
  })
}

/** Seats the pane over the whole window, or back beside the chat: each open sets the seat anew, so
 * one that names none comes back. */
export function fill($: EngineInterface, isFull: boolean) {
  return raise($, { focus: true, ...(isFull ? {} : { placement: 'full' as const }) })
}

/** Does what Enter asked of the tab on show; the box has emptied itself, and the draft follows it,
 * onto a setting's choices where the act asked for them. */
export async function act($: EngineInterface, asked: Act, isFull: boolean) {
  const name = (await allOf($)).shown
  await alter($, all =>
    asked.do === 'ask' ? asking(all, asked.what) : { ...typed(all, ''), asking: null, back: 0 },
  )
  if (asked.do === 'full') await fill($, isFull)
  // The files tab has no view to note a failure in.
  await attempt($, name, asked)
}
