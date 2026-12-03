import type { Settings, View } from '../types'
import type { EngineInterface } from 'claude-code'
import { atStop, call, messageOf } from './bridge'
import type { Permission } from './allow'
import {
  EMPTY,
  FILES,
  NONE,
  applied,
  askedOf,
  claimed,
  kept,
  labelOf,
  note,
  outcomeOf,
  quietOf,
  relayOf,
  without,
} from './view'
import { isAllowable } from './allow'
import type { BridgeEvent, Outcome } from './view'
import { forgotten, put, stopped } from './table'
import { heard } from './vote'
import { KEPT, PANE, allOf, alter, change, cwd, isHeld, raise, say, tell, viewOf } from './state'
import { refresh } from './files/filing'

type Opened = {
  id: string
  agent?: { name: string; version: string }
  settings: Settings
  own?: string
  isResumed?: boolean
}
// What the person last picked for each agent, in the mod's store, which every session shares. A
// mode is never kept.
type Picked = Record<string, Partial<Record<'model' | 'effort', string>>>
const KEPT_SETTINGS = ['model', 'effort'] as const
export async function pickedOf($: EngineInterface) {
  return ((await $.store.get('picked')) ?? {}) as Picked
}

// A session a tab holds: its id once the bridge has opened it, and its end, which the bridge's exit
// and the tab's closing both bring and its reader waits on. `relay` is what Claude is told of an
// end that took the tab with it.
type Held = {
  id: Promise<string>
  done: Promise<void>
  finish: () => void
  isDone: boolean
  isRead?: true
  relay?: string
}
// The bridge's sessions die with it, so they are held here, by tab, where a reload drops them too:
// only what the pane draws is in $.state.
const sessions = new Map<string, Held>()
// The names of tabs closed whose sessions are still ending: no tab takes one meanwhile, so nothing
// begun for the closed tab finds another by its name.
const leaving = new Set<string>()
export const isLeaving = (name: string) => leaving.has(name)
// A bridge that stops ends every session it held: each reader then settles its own tab, which
// clearing them here would leave running.
atStop(() => {
  for (const held of sessions.values()) held.finish()
})

/** Sends the answer to a permission request. One the bridge will not take, as after the turn was
 * cancelled, is noted and the session read on: a throw here would be taken for the session's end.
 * */
function answer(
  $: EngineInterface,
  name: string,
  id: string,
  asked: Permission,
  optionId?: string,
): Promise<boolean> {
  return call($, 'POST', `/sessions/${id}/permission`, {
    requestId: asked.requestId,
    optionId,
  }).then(
    () => true,
    async error => {
      await say(
        $,
        name,
        note(`the answer to "${asked.title}" was not delivered: ${messageOf(error)}`),
      )
      return false
    },
  )
}

async function decide($: EngineInterface, name: string, id: string, asked: Permission, held: Held) {
  // With /acp allow on the person is asked only about what `isAllowable` leaves to them; the rest
  // is allowed once, and said in the agent's own tab.
  const yes =
    asked.options.find(option => option.kind === 'allow_once') ??
    asked.options.find(option => option.kind?.startsWith('allow'))
  const table = (await viewOf($, name))?.seatOf
  // A seat is held to its mode, so its asking to change it is refused for the person, who would
  // otherwise be one click from a seat that writes.
  if (table && asked.kind === 'switch_mode') {
    const no = asked.options.find(option => option.kind?.startsWith('reject'))
    if (await answer($, name, id, asked, no?.optionId))
      await say(
        $,
        table,
        note(
          `${labelOf(name)} asked to change its mode ("${asked.title}"): refused, a seat is held to it`,
        ),
      )
    return
  }
  if (yes && (await $.store.get('allow')) === true && isAllowable(asked, table !== undefined)) {
    if (await answer($, name, id, asked, yes.optionId))
      await say($, name, note(`allowed "${asked.title}" without asking`))
    return
  }
  const wasHeld = await isHeld($)
  // The question is drawn in Claude Code's own dialog, where it reads as Claude's unless it says
  // whose it is.
  const who = table
    ? `${labelOf(name)}, at the roundtable ${table} and not Claude,`
    : `${name}, not Claude,`
  const dialog = $.ui
    .ask(askedOf(who, asked), {
      options: asked.options.map(option => option.name),
      header: 'ACP agent',
    })
    .catch(() => undefined)
  // A session that ends under its dialog takes the question with it: an answer given later is sent
  // nowhere.
  const picked = await Promise.race([dialog, held.done.then(() => held)])
  if (picked === held) return
  // The question takes the keys from a pane the person is typing in, and they do not come back by
  // themselves.
  if (wasHeld) await raise($, { focus: true })
  const option = asked.options.find(one => one.name === picked)
  if (!(await answer($, name, id, asked, option?.optionId))) return
  // A seat's own tab is out of sight, so what it asked and was told is noted at its table.
  const told = option?.name ?? 'cancelled'
  await say(
    $,
    table ?? name,
    note(
      table
        ? `${labelOf(name)} asked to run "${asked.title}": ${told}`
        : `permission "${asked.title}": ${told}`,
    ),
  )
}

/** Draws one of the session's events and, where it ends a turn Claude started, tells the main
 * session what the agent said. */
async function take($: EngineInterface, name: string, event: Exclude<BridgeEvent, Permission>) {
  const view = (await viewOf($, name)) ?? EMPTY
  const relay = relayOf(name, view, event)
  const outcome = view.seatOf ? outcomeOf(view, event) : undefined
  await change($, name, held => applied(held, event))
  if (outcome) await hear($, name, outcome)
  // An agent that used a tool or ended its turn may have changed a file: git is asked again at a
  // turn's end, for the count on the files tab, and at each tool while that tab is on show.
  if (event.type === 'stop' || (event.type === 'tool' && (await allOf($)).shown === FILES))
    await refresh($).catch(() => undefined)
  // Not awaited: the prompt may wait on the main session, and the reader goes on reading.
  if (relay) void tell($, relay)
}

/** Reads the session's events to its end, each drawn in its tab as it is read: the one reader of
 * its log, and the one place its end is settled. */
async function follow($: EngineInterface, name: string, held: Held, id: string) {
  held.isRead = true
  let isClosed = false
  try {
    for (let after = 0; !isClosed && !held.isDone;) {
      // The bridge holds an empty poll for twenty seconds, inside this call's thirty.
      const polled = await call<{ events: BridgeEvent[]; next: number }>(
        $,
        'GET',
        `/sessions/${id}/events?after=${after}`,
      )
      after = polled.next
      for (const event of polled.events) {
        // A tab's name outlives its session, and a session ended here is read no further: these
        // events are no longer its tab's.
        if (held.isDone) break
        if (event.type === 'permission') await decide($, name, id, event, held)
        else await take($, name, event)
        isClosed ||= event.type === 'closed'
      }
    }
  } catch (error) {
    if (!held.isDone) await say($, name, note(`failed: ${messageOf(error)}`))
  }
  // Its one ending, whichever came first: its own close, the bridge's, or its tab's, which has said
  // for itself what Claude is told.
  if (held.relay !== undefined) {
    if (held.relay) void tell($, held.relay)
  } else if (!isClosed) await take($, name, { type: 'closed' })
  if (sessions.get(name) === held) sessions.delete(name)
}

/** The session's id for one who waits on it, refused where its tab was closed meanwhile, whether
 * its agent then started or not: what was meant for that tab has none to go to. Closing a tab
 * reads the id itself, to end the session. */
const reached = (held: Held, name: string) =>
  held.id.finally(() => {
    // Only a tab's closing says what its session's ending tells Claude.
    if (held.relay !== undefined) throw new Error(`${name} was closed before its agent had started`)
  })

/** A session not yet opened, for the tab it is being opened for. */
function holding(): Held {
  let finish = () => {}
  const held: Held = {
    id: Promise.resolve(''),
    isDone: false,
    done: new Promise<void>(resolve => {
      finish = resolve
    }),
    finish: () => {
      held.isDone = true
      finish()
    },
  }
  return held
}

/** Sets a new session to what was last picked for its agent, where it still offers it: an agent's
 * own default can be a model the person has no login for. */
async function preferred($: EngineInterface, agent: string, opened: Opened) {
  const wanted = (await pickedOf($))[agent] ?? {}
  for (const what of KEPT_SETTINGS) {
    const value = wanted[what]
    const isOffered =
      value !== opened.settings[what]?.current &&
      opened.settings[what]?.options.some(option => option.value === value)
    if (isOffered)
      await call($, 'POST', `/sessions/${opened.id}/${what}`, { value }).catch(() => undefined)
  }
}

/** Holds a seat to a mode that changes nothing, since a roundtable is a discussion: an agent that
 * has none, or will not take it, is refused. An agent can answer the change without making it. */
async function quieted($: EngineInterface, agent: string, opened: Opened) {
  const quiet = quietOf(opened.settings)
  if (!quiet) throw new Error(`${agent} has no read-only or plan mode to hold it to a discussion`)
  if (quiet === opened.settings.mode?.current) return
  const path = `/sessions/${opened.id}/mode`
  const set = await call<{ settings?: Settings }>($, 'POST', path, { value: quiet })
  if (set.settings?.mode?.current !== quiet)
    throw new Error(`${agent} did not take its ${quiet} mode`)
}

/** Notes the connection in its tab, with whether an agent asked for the session it had has it
 * still, and starts the session's reader. A seat that has it no longer has seen nothing. */
async function connected($: EngineInterface, name: string, tab: View, opened: Opened, held: Held) {
  const told = `${opened.agent?.name ?? tab.agent} ${opened.agent?.version ?? ''}`.trim()
  const afresh = ', in a new session: it no longer has the one it had, and remembers none of this'
  const how = !tab.own ? '' : opened.isResumed ? ', in the session it had' : afresh
  await change($, name, view => ({
    ...view,
    settings: opened.settings,
    ...(opened.own ? { own: opened.own } : {}),
    entries: [...view.entries, note(`connected: ${told}${how}`)],
  }))
  if (tab.seatOf && tab.own && !opened.isResumed)
    await change($, tab.seatOf, view => forgotten(view, name))
  void follow($, name, held, opened.id)
}

/** Opens the tab's session with the bridge and answers its id. */
async function opening($: EngineInterface, name: string, held: Held): Promise<string> {
  const tab = await viewOf($, name)
  const agent = tab?.agent
  if (!agent) throw new Error(`no tab is named ${name}`)
  const opened = await call<Opened>($, 'POST', '/sessions', {
    agent,
    cwd: tab.cwd ?? cwd,
    ...(tab.seatOf ? { seat: true } : {}),
    ...(tab.own ? { resume: tab.own } : {}),
  })
  await preferred($, agent, opened)
  if (tab.seatOf)
    await quieted($, agent, opened).catch(async error => {
      await call($, 'DELETE', `/sessions/${opened.id}`).catch(() => undefined)
      throw error
    })
  // A tab closed while its agent was starting has no place for it, and the close ends the session
  // by the id answered here.
  if (!held.isDone) await connected($, name, tab, opened, held)
  return opened.id
}

export function sessionOf($: EngineInterface, name: string): Promise<string> {
  const had = sessions.get(name)
  if (had) return reached(had, name)
  const held = holding()
  held.id = opening($, name, held)
  sessions.set(name, held)
  held.id.catch(() => sessions.get(name) === held && sessions.delete(name))
  return reached(held, name)
}

/** Connects the tab's agent and, with text, starts a turn as the person's or Claude's; the
 * session's reader draws what comes of it. */
export async function start(
  $: EngineInterface,
  name: string,
  text: string,
  kind: 'you' | 'claude',
) {
  if ((await viewOf($, name))?.table) return ask($, name, text, kind)
  const id = await sessionOf($, name)
  if (!text) return
  // Claimed in one change, before it is asked: two that ask at once cannot both have the turn, and
  // an agent that fails at once is read before the request answers.
  let isClaimed = false
  await change($, name, view => {
    const next = claimed(view, text, kind)
    isClaimed = next !== undefined
    return next ?? view
  })
  if (!isClaimed) throw new Error(`${name} is still on its last turn`)
  await call($, 'POST', `/sessions/${id}/prompt`, { text }).catch(async error => {
    await change($, name, view => ({ ...view, isRunning: false }))
    throw error
  })
}

/** Notes a failure in the tab it was for; a tab that is gone has nowhere to say so, and none takes
 * its name while its sessions are ending. */
export async function failed($: EngineInterface, name: string, error: unknown) {
  await say($, name, note(`failed: ${messageOf(error)}`))
}

export function send($: EngineInterface, name: string, text: string) {
  return start($, name, text, 'you').catch(error => failed($, name, error))
}

/** Stops the tab's turn; at a roundtable, the discussion: every seat still answering is stopped and
 * no further turn is dealt. */
export async function cancel($: EngineInterface, name: string) {
  const table = (await viewOf($, name))?.table
  if (table) await alter($, all => stopped(all, name))
  for (const one of table ? table.busy : [name]) {
    // Only a session there is: asking for one would open an agent to cancel nothing.
    const cancelled = sessions.get(one)?.id.then(id => call($, 'POST', `/sessions/${id}/cancel`))
    await cancelled?.catch(error => say($, name, note(`failed: ${messageOf(error)}`)))
  }
}

/** Starts each seat's turn on what it is asked; a seat that cannot be asked is heard as failed, so
 * the table does not wait on it. */
export async function deal($: EngineInterface, prompts: Record<string, string>) {
  await Promise.all(
    Object.entries(prompts).map(([seat, prompt]) =>
      start($, seat, prompt, 'you').catch(error => hear($, seat, { error: messageOf(error) })),
    ),
  )
}

/** Tells a seat's finished turn to its table, then starts the turns that deals or tells the main
 * session the table went quiet. */
async function hear($: EngineInterface, seat: string, outcome: Outcome) {
  let next: ReturnType<typeof heard> = { tabs: NONE }
  await alter($, all => {
    next = heard(all, seat, outcome)
    return {
      ...next.tabs,
      views: Object.fromEntries(
        Object.entries(next.tabs.views).map(([name, view]) => [name, kept(view, KEPT)]),
      ),
    }
  })
  if (next.prompts) await deal($, next.prompts)
  if (next.relay) void tell($, next.relay)
}

/** Waits for the table's seats that have a session to take up, connecting those not yet asked, so
 * each is known to remember or not before a word or a ballot is built for it. */
export async function reseated($: EngineInterface, name: string) {
  const all = await allOf($)
  const waiting = (all.views[name]?.table?.seats ?? []).filter(seat => all.views[seat]?.own)
  await Promise.all(
    waiting.map(seat =>
      sessionOf($, seat).catch(error => hear($, seat, { error: messageOf(error) })),
    ),
  )
}

/** Puts a question to a roundtable's seats, connecting them; with none, only connects them. */
export async function ask($: EngineInterface, name: string, text: string, kind: 'you' | 'claude') {
  const view = await viewOf($, name)
  if (!view?.table) return
  if (!text) {
    // One that cannot be seated leaves now, so the table's first question names only who is there.
    await Promise.all(
      view.table.seats.map(seat =>
        sessionOf($, seat).catch(error => hear($, seat, { error: messageOf(error) })),
      ),
    )
    return
  }
  await reseated($, name)
  // The wait can outlast its table, and a word put to none is said to nobody.
  if (!(await viewOf($, name))?.table) throw new Error(`${name} was closed`)
  let prompts: Record<string, string> = {}
  let relay: string | undefined
  let refusal: string | undefined
  await alter($, all => {
    const asked = put(all, name, text, kind)
    prompts = asked.prompts
    relay = asked.relay
    refusal = asked.error
    return asked.tabs
  })
  if (refusal) throw new Error(refusal)
  await deal($, prompts)
  // A word to a table at its limit with nobody free to hear it.
  if (relay) void tell($, relay)
}

/** Ends the tab's session and takes the tab away; the pane closes with its last tab. */
export async function end($: EngineInterface, name: string) {
  const view = await viewOf($, name)
  // What Claude is told of a turn, or a discussion, that its tab's closing ended. The first of its
  // readers to settle says it: a prompt submitted from inside a tool's own hook does not arrive.
  const relay = !view
    ? ''
    : view.table
      ? view.isRunning
        ? `The roundtable ${name} was closed before it went quiet.`
        : ''
      : (relayOf(name, view, { type: 'closed' }) ?? '')
  // Every session held under its name: a seat that left its table still has an agent running.
  const ending = [...sessions.keys()]
    .filter(one => one === name || one.startsWith(`${name}/`))
    .flatMap(one => {
      const held = sessions.get(one)
      sessions.delete(one)
      return held ? [held] : []
    })
  // Said by a session that has a reader: one still opening may never have one.
  const teller = ending.find(held => held.isRead)
  for (const held of ending) {
    held.relay = held === teller ? relay : ''
    held.finish()
  }
  // With no reader to say it, it is said from here, which reaches Claude unless it was Claude's own
  // tool that closed the tab.
  if (relay && !teller) void tell($, relay)
  // The tab goes at once, and each session is ended as soon as it has an id, none waiting on
  // another: a seat can still be starting. Its name is kept until they have.
  leaving.add(name)
  await alter($, all => without(all, name))
  if (!(await allOf($)).shown) await $.ui.close({ id: PANE })
  await Promise.all(
    ending.map(async held => {
      // A bridge that is gone has no session left to end.
      const id = await held.id.catch(() => undefined)
      if (id) await call($, 'DELETE', `/sessions/${id}`).catch(() => undefined)
    }),
  ).finally(() => leaving.delete(name))
}
