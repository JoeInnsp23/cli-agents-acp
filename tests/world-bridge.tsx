import { COMMANDS, SETTINGS } from './kit'
import type { On } from './kit'
import { push } from './world'
import type { Options, Recorded } from './world'

const answered = (answer: unknown) => ({
  value: { status: 200, ok: true, headers: {}, text: JSON.stringify(answer) },
})
const refused = (status: number, error: string) => ({
  value: { status, ok: false, headers: {}, text: JSON.stringify({ error }) },
})
// An agent named loose has no mode that changes nothing.
const LOOSE = {
  current: 'default',
  options: [
    { value: 'default', name: 'Default' },
    { value: 'auto', name: 'Auto' },
  ],
}

/** A session opened: numbered as it opens, with each agent's own name for it, which the agent
 * takes up again unless a test has lost it. */
function opened(w: Options, s: Recorded, body: { agent: string; resume?: string }) {
  const id = String(s.queues.size + 1)
  s.queues.set(id, [[COMMANDS], ...(id === '1' ? (w.batches ?? []) : [])])
  s.ids[body.agent] = id
  const isResumed = body.resume !== undefined && body.resume !== w.lost
  return {
    id,
    agent: { name: 'Stub Agent', version: '1.0.0' },
    settings: { ...SETTINGS, mode: body.agent === w.loose ? LOOSE : SETTINGS.mode },
    own: isResumed ? body.resume : `own-${body.agent}-${id}`,
    isResumed,
  }
}

/** A setting changed, and said in the session's events. An agent named stubborn answers a change
 * of mode without making it: its session says the mode it opened in. */
function set(w: Options, s: Recorded, id: string, what: keyof typeof SETTINGS, value: string) {
  const isRefused = what === 'mode' && s.ids[w.stubborn ?? ''] === id
  if (!isRefused) s.settings[what] = { ...s.settings[what], current: value }
  const now = isRefused
    ? { ...structuredClone(s.settings), mode: SETTINGS.mode }
    : structuredClone(s.settings)
  push(s, [{ type: 'settings', settings: now }], id)
  return { settings: now }
}

/** A session's next batch of events; with none, the poll waits for what comes. */
async function polled(s: Recorded, id: string) {
  const queue = s.queues.get(id) ?? []
  if (queue.length === 0) {
    s.polledAgain()
    await new Promise<void>(resolve => s.wakes.set(id, resolve))
    if (s.isDead) throw new Error('socket hang up')
  }
  return { events: queue.shift() ?? [], next: 0 }
}

/** What a request to an agent that is slow, or never starts, waits on: a test lets it go. */
async function awaited(w: Options, s: Recorded, agent: string) {
  if (agent !== w.stalls && agent !== w.slow) return undefined
  await new Promise<void>(resolve => s.held.push(resolve))
  return agent === w.stalls
    ? refused(502, `${agent} did not start: it had not answered after 25 seconds`)
    : undefined
}

/** The bridge, as the mod's requests find it. */
export function bridged(on: On, w: Options, s: Recorded) {
  on('http.fetch', async ($, e) => {
    const path = e.url.replace('http://bridge', '')
    const { method = 'GET', body: text, socketPath } = e.init ?? {}
    const body = typeof text === 'string' ? JSON.parse(text) : undefined
    const [, , id = '', action = ''] = path.split(/[/?]/)
    if (s.isDead) throw new Error('socket hang up')
    if (!path.includes('/events')) s.sent.push({ method, path, body, socketPath })
    if (w.refuses && method === 'POST' && path.endsWith(w.refuses))
      return refused(404, 'no permission request 1')
    if (path === '/agents') return answered({ agents: ['stub', 'other'] })
    if (path === '/sessions')
      return (await awaited(w, s, body.agent)) ?? answered(opened(w, s, body))
    if (action in s.settings)
      return answered(set(w, s, id, action as keyof typeof SETTINGS, body.value))
    if (action === 'cancel') push(s, [{ type: 'stop', stopReason: 'cancelled' }], id)
    if (action === 'prompt' && w.failsAtOnce) {
      // The failure is read, and the next poll made, before the request that caused it answers.
      push(s, [{ type: 'error', message: w.failsAtOnce }], id)
      await new Promise<void>(resolve => (s.polledAgain = resolve))
    }
    if (method === 'DELETE') push(s, [{ type: 'closed' }], id)
    return answered(action === 'events' ? await polled(s, id) : {})
  })
}
