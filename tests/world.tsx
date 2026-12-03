import { bridges, SETTINGS } from './kit'
import type { On, Sent } from './kit'
import { bridged } from './world-bridge'
import { disked } from './world-disk'

// The kit's types name no timer, which its runtime has.
declare const setTimeout: (fn: () => void, ms: number) => unknown

/** What a test asks of its world: the agent's replies, and what goes wrong in it. */
export type Options = {
  batches?: unknown[][]
  bridgeError?: string
  failsAtOnce?: string
  isHeld?: true
  stored?: Record<string, unknown>
  loose?: string
  stubborn?: string
  stalls?: string
  slow?: string
  lost?: string
  title?: string
  refuses?: string
  isAsking?: true
  uname?: string
  lock?: string
  npmFails?: string
  gitFails?: true
  git?: (args: string[]) => string | undefined
}

/** What a world records for its test to read, and what its stand-ins share. */
function recorded(w: Options) {
  return {
    sent: [] as Sent[],
    spawned: [] as string[][],
    asked: [] as string[],
    shown: [] as string[],
    seats: [] as (string | undefined)[],
    closed: [] as string[],
    submitted: [] as unknown[],
    registered: [] as string[],
    named: [] as string[],
    ran: [] as string[][],
    looked: [] as string[],
    toasts: [] as string[],
    // What the mod writes, which is its journals, and what a folder of them lists.
    files: {} as Record<string, string>,
    // The mod's own store, which every session shares.
    stored: { ...w.stored } as Record<string, unknown>,
    // The session each agent was last given, by the agent's name.
    ids: {} as Record<string, string>,
    queues: new Map<string, unknown[][]>(),
    wakes: new Map<string, () => void>(),
    settings: structuredClone(SETTINGS),
    // An agent a test keeps from opening until it lets it: to fail, or to go on.
    held: [] as (() => void)[],
    // The clock stands still unless a test moves it, so every journal is a moment old.
    now: 5_000_000,
    isDead: false,
    stop: () => {},
    polledAgain: () => {},
    // A question dialog a test leaves open until it answers.
    answer: (() => {}) as (label: string) => void,
  }
}
export type Recorded = ReturnType<typeof recorded>

/** A batch of events for a session's next poll, which it wakes. */
export function push(s: Recorded, batch: unknown[], id = '1') {
  s.queues.get(id)?.push(batch)
  s.wakes.get(id)?.()
}

/** The engine's own answers: the store, the clock, the small model, the machine and the commands. */
function engine(on: On, w: Options, s: Recorded) {
  on('store.get', ($, e) => ({ value: s.stored[e.key] }))
  on('store.set', ($, e) => {
    s.stored[e.key] = e.value
    return { value: undefined }
  })
  // The mod's waits, cut short: a notice it retries a second later is retried at once.
  on('clock.sleep', async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20))
    return { value: undefined }
  })
  on('clock.now', () => ({ value: s.now }))
  // The small model a session's name is asked of: none, unless a test gives its answer.
  on('model.complete', ($, e) => {
    s.named.push(`${e.model}: ${String(e.prompt)}`)
    const usage = {
      input_tokens: 1,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    }
    return w.title
      ? { value: { isAnswered: true as const, text: w.title, usage } }
      : { deny: 'no model' }
  })
  // Which machine it is, as the engine knows it.
  on('session.machine', () => ({
    value: {
      sysname: w.uname ?? 'Darwin',
      release: '',
      machine: 'arm64',
      packageManagers: [],
      runtimes: [],
    },
  }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'acp' } }))
  on('command.run', () => ({ text: '' }))
  on('env.get', () => ({ value: '/tmp/' }))
}

/** The pane, the prompt and Claude's tools, as the engine keeps them. */
function surface(on: On, w: Options, s: Recorded) {
  on('ui.open', ($, e) => {
    s.shown.push(e.id)
    s.seats.push(e.placement)
    return { value: { isPlaced: true } }
  })
  on('ui.close', ($, e) => {
    s.closed.push(e.id)
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: [...new Set(s.shown)]
      .filter(id => !s.closed.includes(id))
      .map(id => ({
        id,
        title: id,
        isShown: id === s.shown.at(-1),
        isFocused: w.isHeld === true,
        isPlaced: true,
      })),
  }))
  on('ui.toast', ($, e) => {
    s.toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', ($, e) => {
    s.submitted.push({ text: e.text, wait: e.wait })
    return { text: e.text }
  })
  // A registration outlives a reload of the mod, so the engine still lists the tool.
  on('tool.list', () => ({
    value: [...new Set(s.registered)].map(name => ({
      name: `mcp__acp__${name}`,
      description: '',
      mcp: true,
    })),
  }))
  on('tool.register', ($, e) => {
    s.registered.push(e.name)
    return { value: { tool: `mcp__acp__${e.name}` } }
  })
  on('tool.call', async ($, e) => {
    if (e.tool !== 'AskUserQuestion') return { result: {} }
    const question = e.questions[0]?.question ?? ''
    s.asked.push(question)
    const label = w.isAsking ? await new Promise<string>(resolve => (s.answer = resolve)) : 'Allow'
    return { result: { answers: { [question]: label } } }
  })
}

// The world beneath the mod: a bridge that starts, knows two agents, numbers its sessions from 1
// and answers a session's events poll with its next batch; past the last one a poll waits.
export function world(on: On, w: Options = {}) {
  const s = recorded(w)
  // The bridge's end, for a test that kills it: its process goes, and every request to it, waiting
  // or new, fails.
  const die = () => {
    s.isDead = true
    s.stop()
    for (const wake of s.wakes.values()) wake()
  }
  bridges.push(die)
  engine(on, w, s)
  surface(on, w, s)
  disked(on, w, s)
  bridged(on, w, s)
  const { sent, spawned, asked, shown, seats, closed, submitted, registered } = s
  const { ids, stored, ran, looked, toasts, files, named } = s
  return {
    ...{ sent, spawned, asked, shown, seats, closed, submitted, registered },
    ...{ ids, stored, ran, looked, toasts, files, named, die },
    push: (batch: unknown[], id = '1') => push(s, batch, id),
    later: (ms: number) => (s.now += ms),
    answer: (label: string) => s.answer(label),
    release: () => s.held.splice(0).forEach(go => go()),
  }
}
