import type { Limits } from '../types'
import type { EngineInterface, PluginOptions } from 'claude-code'
import { archived, begun, continued, loaded } from './journal'
import { EMPTY, added, shownOf } from './view'
import { LIMITS, seated } from './table'
import type { Meta } from './archive'
import { listingOf, revived } from './archive'
import { KEPT, allOf, alter, cwd } from './state'
import { ask, isLeaving } from './sessions'

/** Opens a tab for a new session with the agent, in `folder` where one is given, and answers its
 * name; the tab on show keeps the show unless asked. */
export async function open(
  $: EngineInterface,
  agent: string,
  isShown: boolean,
  folder?: string,
): Promise<string> {
  let name = ''
  const journalled = await begun($, agent, cwd)
  await alter($, all => {
    const next = added(all, agent, isShown, folder, isLeaving)
    name = Object.keys(next.views).at(-1) ?? ''
    return {
      ...next,
      views: { ...next.views, [name]: { ...(next.views[name] ?? EMPTY), ...journalled } },
    }
  })
  return name
}

// The limits a table is seated with, as the plugin's settings have them when it is seated: a
// table keeps them, so a setting changed mid-discussion moves no rule under it.
let limits: Limits | undefined

/** Takes the roundtable's limits from the plugin's settings; what is no count keeps its usual. */
export function limited(options: PluginOptions) {
  const count = (value: unknown, usual: number, least: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(least, Math.floor(value)) : usual
  limits = {
    cap: count(options.messages_per_seat, LIMITS.cap, 1),
    reopenings: count(options.reopenings, LIMITS.reopenings, 0),
    conclusions: count(options.conclusions, LIMITS.conclusions, 1),
    revisits: count(options.settled_reopenings, LIMITS.revisits, 0),
  }
}

/** Opens a roundtable's tab with a seat for each agent, and answers its name. */
export async function seat(
  $: EngineInterface,
  agents: string[],
  isShown: boolean,
): Promise<string> {
  let name = ''
  const journalled = await begun($, 'table', cwd)
  await alter($, all => {
    const next = seated(all, agents, isShown, isLeaving, limits)
    name = shownOf(next).at(-1) ?? ''
    return {
      ...next,
      views: { ...next.views, [name]: { ...(next.views[name] ?? EMPTY), ...journalled } },
    }
  })
  return name
}

/** The journals kept for the session's folder, but for the open tabs', and the list of them as it
 * is shown. */
export async function past($: EngineInterface): Promise<{ metas: Meta[]; list: string }> {
  const open = Object.values((await allOf($)).views).flatMap(view => (view.id ? [view.id] : []))
  const metas = await archived($, cwd, open)
  return { metas, list: listingOf(metas, await $.clock.now()) }
}

/** Opens a tab again from its journal, with the latest of what was said in it, and answers its
 * name. Its agent is connected by its next message, a table's seats at once, each asked for the
 * session it had. */
export async function revive($: EngineInterface, meta: Meta): Promise<string> {
  const as = await continued($, meta, cwd)
  const { entries, dropped } = await loaded($, meta.id, meta.total, meta.total - KEPT)
  let name = ''
  await alter($, all => {
    const next = meta.seats
      ? seated(all, Object.values(meta.seats), true, isLeaving, limits)
      : added(all, meta.agent, true, meta.cwd, isLeaving)
    name = shownOf(next).at(-1) ?? ''
    const mine = next.views[name] ?? EMPTY
    // A seat sits again in the order it sat, though under another name where its own is taken.
    const labels = Object.keys(meta.seats ?? {})
    const seats = (mine.table?.seats ?? []).flatMap((seat, at) => {
      const own = meta.owns?.[labels[at] ?? '']
      return own ? [[seat, { ...(next.views[seat] ?? EMPTY), own }] as const] : []
    })
    return {
      ...next,
      views: {
        ...next.views,
        ...Object.fromEntries(seats),
        [name]: revived(mine, meta, entries, dropped, as),
      },
    }
  })
  if (meta.seats) void ask($, name, '', 'you')
  return name
}
