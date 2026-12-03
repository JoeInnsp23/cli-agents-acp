import type { EngineInterface } from 'claude-code'

import type { Entry, Tabs, View } from '../types'

import { askOf, lasting, metaOf, partsOf, SEGMENT, segmentsOf, titleOf, totalOf } from './archive'
import type { Meta } from './archive'
import { ruled } from './table'

// The files behind `archive.ts`: a folder a tab, under one for the folder it was begun in.
// How many of a folder's journals are read, the newest begun first, and how many are listed: a
// listing gives a folder no time, so a journal's name begins with the moment it began.
const READ = 200
const LISTED = 20
// What of each tab's journal is written, as its entry count, its table's ruling and its agents'
// sessions, and the write still under way for it: a tab's writes go one at a time.
const marks = new Map<string, string>()
const writing = new Map<string, Promise<void>>()

async function folderOf($: EngineInterface) {
  return `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/transcripts`
}

const underOf = (root: string) => root.replace(/[^\w.-]+/g, '-')
const fileOf = (index: number, part = 0) =>
  `${String(index).padStart(6, '0')}${part ? `-${part}` : ''}.json`

/** A journal's name for a tab begun now in `root`: under that folder's own, by the moment, the
 * Claude session and the tab, so that no two share one though a tab's name is used again. */
export async function begun($: EngineInterface, name: string, root: string) {
  const startedAt = await $.clock.now()
  const session = ((await $.process.hookEnv()).CLAUDE_CODE_SESSION_ID ?? 'session').slice(0, 8)
  return { id: `${underOf(root)}/${startedAt}-${session}-${name.replace(/\W+/g, '-')}`, startedAt }
}

/** A journal of this session's own that begins as the one given, file for file: a tab reopened
 * writes to none that another session may hold open. */
export async function continued($: EngineInterface, meta: Meta, root: string) {
  const next = await begun($, meta.seats ? 'table' : meta.agent, root)
  const folder = await folderOf($)
  for (const file of await $.fs.list(`${folder}/${meta.id}`))
    await $.fs.copy(`${folder}/${meta.id}/${file.name}`, `${folder}/${next.id}/${file.name}`)
  return next
}

/** A segment's entries, from the files it was written in. */
async function segment($: EngineInterface, dir: string, index: number): Promise<Entry[]> {
  let json = await $.fs.read(`${dir}/${fileOf(index)}`)
  for (let part = 1; await $.fs.exists(`${dir}/${fileOf(index, part)}`); part++)
    json += await $.fs.read(`${dir}/${fileOf(index, part)}`)
  return JSON.parse(json) as Entry[]
}

async function write(
  $: EngineInterface,
  name: string,
  view: View,
  root: string,
  views: Record<string, View>,
  since: number,
) {
  const dir = `${await folderOf($)}/${view.id}`
  for (const { index, entries } of segmentsOf(view, since)) {
    const parts = partsOf(JSON.stringify(entries))
    for (let part = 0; part < parts.length; part++)
      await $.fs.write(`${dir}/${fileOf(index, part)}`, parts[part] ?? '')
  }
  const was = view.dropped
    ? await $.fs.read(`${dir}/meta.json`).then(
        text => JSON.parse(text) as Meta,
        () => undefined,
      )
    : undefined
  await $.fs.write(
    `${dir}/meta.json`,
    JSON.stringify(metaOf(name, view, root, await $.clock.now(), views, was)),
  )
}

/** Journals what a change of the pane's state added to each tab. Not waited on, and never the
 * failure of the change it follows: what cannot be written is a journal that falls behind. */
export function journal($: EngineInterface, before: Tabs, after: Tabs, root: string) {
  for (const [name, view] of Object.entries(after.views)) {
    // A seat's words are in its table's journal; a tab nothing was said in has none.
    const owns = [view.own, ...(view.table?.seats ?? []).map(seat => after.views[seat]?.own)].join()
    if (!view.id || view.seatOf || totalOf(view) === 0) continue
    const vote = view.table && ruled(view.table, view.entries)
    const seen = Object.values(view.table?.seen ?? {}).join()
    const mark = `${totalOf(view)}:${vote?.end?.how ?? ''}:${vote?.tries ?? ''}:${owns}:${seen}`
    const was = marks.get(view.id)
    if (was === mark) continue
    marks.set(view.id, mark)
    const since = Number(was?.split(':')[0] ?? 0)
    const next = (writing.get(view.id) ?? Promise.resolve())
      .then(() => write($, name, view, root, after.views, since))
      .catch(() => undefined)
    writing.set(view.id, next)
  }
}

/** The journal under its name: one that has none is named by a small model from how it began, and
 * the name kept beside it. One the model does not name goes without. */
async function named($: EngineInterface, folder: string, meta: Meta): Promise<Meta> {
  const file = `${folder}/${meta.id}/title.txt`
  const kept = await $.fs.read(file).catch(() => '')
  // What nothing was asked in has nothing to be named from.
  if (kept || !meta.first) return kept ? { ...meta, title: kept } : meta
  const entries = await segment($, `${folder}/${meta.id}`, 0)
  const reply = await $.model.complete({
    model: 'haiku',
    prompt: askOf(entries),
    maxTokens: 40,
    timeoutMs: 15_000,
  })
  const title = reply.isAnswered ? titleOf(reply.text) : ''
  if (!title) return meta
  await $.fs.write(file, title)
  return { ...meta, title }
}

/** The journals kept for the folder, each under its name, the last added to first, but for those of
 * the tabs now open. */
export async function archived($: EngineInterface, root: string, open: string[]): Promise<Meta[]> {
  const folder = await folderOf($)
  const begunAt = (name: string) => Number.parseInt(name, 10)
  const tabs = (await $.fs.list(`${folder}/${underOf(root)}`).catch(() => []))
    .map(one => one.name)
    .toSorted((a, b) => begunAt(b) - begunAt(a))
    .slice(0, READ)
  const read = await Promise.all(
    tabs.map(tab =>
      $.fs.read(`${folder}/${underOf(root)}/${tab}/meta.json`).then(
        text => JSON.parse(text) as Meta,
        () => undefined,
      ),
    ),
  )
  // Two folders can share a name here, so each journal says its own.
  const metas = lasting(read.flatMap(meta => (meta?.root === root ? [meta] : []))).filter(
    meta => !open.includes(meta.id),
  )
  return Promise.all(
    metas
      .toSorted((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, LISTED)
      .map(meta => named($, folder, meta).catch(() => meta)),
  )
}

/** The entries a journal holds from the segment `from` falls in, and the number of the first of
 * them. */
export async function loaded(
  $: EngineInterface,
  id: string,
  total: number,
  from: number,
): Promise<{ entries: Entry[]; dropped: number }> {
  const dir = `${await folderOf($)}/${id}`
  const first = Math.floor(Math.max(0, from) / SEGMENT)
  const entries: Entry[] = []
  for (let index = first; index * SEGMENT < total; index++)
    entries.push(...(await segment($, dir, index)))
  return { entries, dropped: first * SEGMENT }
}

/** The view with everything said in its tab, the entries it has let go read back from its journal:
 * for a reader that pages to its start. */
export async function whole($: EngineInterface, view: View): Promise<View> {
  if (!view.id || !view.dropped) return view
  const old = await loaded($, view.id, view.dropped, 0).catch(() => undefined)
  return old
    ? { ...view, entries: [...old.entries.slice(0, view.dropped), ...view.entries], dropped: 0 }
    : view
}
