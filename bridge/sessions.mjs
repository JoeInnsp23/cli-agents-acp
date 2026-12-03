import { client, methods, ndJsonStream } from '@agentclientprotocol/sdk'
import { Readable, Writable } from 'node:stream'

// A poll with nothing new is held this long, well inside a mod's request timeout.
const HOLD_MS = 20_000
// What a session can be set to, by the category its agent files the config option under.
export const CATEGORIES = { mode: 'mode', model: 'model', effort: 'thought_level' }
export const sessions = new Map()
// A session that has closed, kept a while so that what it last said can still be read: a reader is
// between two polls when most agents leave.
export const gone = new Map()
const GONE_MS = 60_000
// Every agent process there is, a session yet or not, so that none outlives the bridge.
export const children = new Set()
// How much of what a permission request would run is passed on.
const INPUT = 300
// How long an agent asked to stop has before it is made to.
export const KILL_MS = 1_000

export class Refusal extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function emit(session, event) {
  // A closed session has said its last: what its agent's going rejects afterwards is no news of it.
  if (session.isClosed) return
  session.events.push(event)
  for (const wake of session.waiters.splice(0)) wake()
}

export const choiceOf = (current, options) => ({
  current,
  options: options
    .flatMap(one => one.options ?? [one])
    .map(({ id, value, name }) => ({ value: value ?? id, name })),
})

/** Reads the session's settings from the agent's config options, a mode from its session modes
 * where it files none. */
export function learn(session, configOptions) {
  for (const [what, category] of Object.entries(CATEGORIES)) {
    const option = configOptions.find(one => one.type === 'select' && one.category === category)
    if (!option) continue
    session.configIds[what] = option.id
    session.settings[what] = choiceOf(option.currentValue, option.options)
  }
}

const tell = session => emit(session, { type: 'settings', settings: session.settings })

/** Stops an agent's process: asked first, then made to. */
export function end(child) {
  child.kill()
  setTimeout(() => child.kill('SIGKILL'), KILL_MS).unref()
}

export function close(session) {
  if (!sessions.delete(session.id)) return
  emit(session, { type: 'closed' })
  session.isClosed = true
  gone.set(session.id, session)
  setTimeout(() => gone.delete(session.id), GONE_MS).unref()
  end(session.child)
}

/** What an agent last wrote to its error stream, on one line: its own account of why it left. */
export function saying(session) {
  const last = session.said.trim().split('\n').at(-1)?.slice(0, 200)
  return last ? `, saying: ${last}` : ''
}

/** What an agent says of its session between and during turns, as the events a caller reads. */
function onUpdate(session, update) {
  if (update.sessionUpdate === 'agent_message_chunk' && update.content?.text)
    emit(session, { type: 'text', text: update.content.text })
  if (update.sessionUpdate === 'tool_call') emit(session, { type: 'tool', title: update.title })
  if (update.sessionUpdate === 'available_commands_update')
    emit(session, {
      type: 'commands',
      commands: update.availableCommands.map(({ name, description, input }) => ({
        name,
        description,
        hint: input?.hint,
      })),
    })
  if (update.sessionUpdate === 'config_option_update')
    tell(session, learn(session, update.configOptions))
  if (update.sessionUpdate === 'current_mode_update' && session.settings.mode) {
    session.settings.mode = { ...session.settings.mode, current: update.currentModeId }
    tell(session)
  }
}

/** An agent's request for leave, held until a caller answers it: what it would touch and with
 * what, the last on one short line, since a write carries its whole file. */
function onPermission(session, { toolCall, options }) {
  return new Promise(resolve => {
    const requestId = String(++session.lastRequest)
    session.permissions.set(requestId, resolve)
    const { locations, rawInput } = toolCall
    const input =
      rawInput === undefined
        ? undefined
        : JSON.stringify(rawInput).replace(/\s+/g, ' ').slice(0, INPUT)
    emit(session, {
      type: 'permission',
      requestId,
      title: toolCall.title,
      kind: toolCall.kind,
      locations: locations?.map(one => one.path),
      input,
      options: options.map(({ optionId, name, kind }) => ({ optionId, name, kind })),
    })
  })
}

/** The ACP connection to a session's agent, over its process's streams. */
export const connected = session =>
  client({ name: 'claude-code-acp' })
    .onNotification(methods.client.session.update, ({ params }) => onUpdate(session, params.update))
    .onRequest(methods.client.session.requestPermission, ({ params }) =>
      onPermission(session, params),
    )
    .connect(
      ndJsonStream(Writable.toWeb(session.child.stdin), Readable.toWeb(session.child.stdout)),
    ).agent

export function prompt(session, text) {
  if (session.isRunning) throw new Refusal(409, 'a turn is already running on this session')
  session.isRunning = true
  session.agent
    .request(methods.agent.session.prompt, {
      sessionId: session.sessionId,
      prompt: [{ type: 'text', text }],
    })
    .then(
      result => ({ type: 'stop', stopReason: result.stopReason }),
      error => ({ type: 'error', message: String(error?.message ?? error) }),
    )
    .then(event => {
      session.isRunning = false
      emit(session, event)
    })
}

export async function eventsAfter(session, after) {
  if (session.events.length <= after) {
    await new Promise(wake => {
      session.waiters.push(wake)
      setTimeout(wake, HOLD_MS).unref()
    })
  }
  return { events: session.events.slice(after), next: session.events.length }
}

export function answer(session, { requestId, optionId }) {
  const resolve = session.permissions.get(requestId)
  if (!resolve) throw new Refusal(404, `no permission request ${requestId}`)
  session.permissions.delete(requestId)
  resolve({ outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } })
}

export async function set(session, what, value) {
  const { sessionId } = session
  const configId = session.configIds[what]
  if (configId) {
    learn(
      session,
      (
        await session.agent.request(methods.agent.session.setConfigOption, {
          sessionId,
          configId,
          value,
        })
      ).configOptions,
    )
  } else if (what === 'mode' && session.settings.mode) {
    await session.agent.request(methods.agent.session.setMode, { sessionId, modeId: value })
    session.settings.mode = { ...session.settings.mode, current: value }
  } else {
    throw new Refusal(400, `this agent has no ${what} to set`)
  }
  tell(session)
}
