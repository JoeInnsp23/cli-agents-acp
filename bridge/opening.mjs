import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { PROTOCOL_VERSION, methods } from '@agentclientprotocol/sdk'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  Refusal,
  children,
  choiceOf,
  close,
  connected,
  emit,
  end,
  learn,
  saying,
  sessions,
  set,
} from './sessions.mjs'

// An agent with no ACP server of its own is reached through its adapter, a package of this folder
// at a pinned version.
const adapter = bin => [fileURLToPath(new URL(`./node_modules/.bin/${bin}`, import.meta.url))]
// Each agent's ACP server command; the variable is how bridge.test.mjs names its stub.
export const AGENTS = process.env.ACP_BRIDGE_AGENTS
  ? JSON.parse(process.env.ACP_BRIDGE_AGENTS)
  : {
      agy: ['agy', 'acp'],
      kimi: ['kimi', 'acp'],
      opencode: ['opencode', 'acp'],
      claude: adapter('claude-agent-acp'),
      codex: adapter('codex-acp'),
    }
// An adapter's package would bring its own copy of the agent, hundreds of megabytes of it, which
// `.npmrc` leaves out: the adapter is told, in the variable it reads, where the agent already on
// the machine is.
const ADAPTED = process.env.ACP_BRIDGE_ADAPTED
  ? JSON.parse(process.env.ACP_BRIDGE_ADAPTED)
  : {
      claude: { agent: 'claude', env: 'CLAUDE_CODE_EXECUTABLE' },
      codex: { agent: 'codex', env: 'CODEX_PATH' },
    }
// The mode an agent's sessions open in, where the person running the bridge names one:
// {"agy":"auto"} for an agent whose own default asks leave for every command. None is named here,
// since it loosens what an agent may do unasked.
const MODES = process.env.ACP_BRIDGE_MODES ? JSON.parse(process.env.ACP_BRIDGE_MODES) : {}
// How long an agent has to become a session, its opening mode included: inside the thirty seconds a
// mod's request waits.
const OPEN_MS = Number(process.env.ACP_BRIDGE_OPEN_MS ?? 25_000)

/** The file a command on PATH runs, its links followed, or undefined where there is none. Never a
 * blocking read: a folder of PATH on a mount that has stalled would hold up every session. */
async function whereIs(command) {
  for (const folder of (process.env.PATH ?? '').split(path.delimiter)) {
    try {
      const file = path.join(folder, command)
      await fs.promises.access(file, fs.constants.X_OK)
      return await fs.promises.realpath(file)
    } catch {}
  }
  return undefined
}

/** How long an agent has to become a session, counted from before it is looked for: a promise that
 * fails when the time is spent, and what stops the count. */
function deadline() {
  let timer
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`it had not answered after ${OPEN_MS / 1000} seconds`)),
      OPEN_MS,
    )
  })
  late.catch(() => {})
  return { late, stop: () => clearTimeout(timer) }
}

/** The environment an agent is started in: an adapter's names where the agent it serves is on this
 * machine, which is looked for inside the time given. */
async function environmentOf(agent, late) {
  const adapted = ADAPTED[agent]
  if (!adapted) return process.env
  const installed = await Promise.race([whereIs(adapted.agent), late]).catch(error => {
    throw new Refusal(502, `${agent} did not start: ${error.message}`)
  })
  if (installed) return { ...process.env, [adapted.env]: installed }
  throw new Refusal(
    400,
    `${agent} works through the ${adapted.agent} command, which is not installed on this machine`,
  )
}

/** When an agent's process has gone, as a promise that fails with why. Heard before anything is
 * asked of the child: one that could not be run has no streams. Its exit is what counts, since a
 * helper it started can hold its streams open; they are given a moment to end. */
function departure(child, command) {
  return new Promise((resolve, reject) => {
    child.once('error', error =>
      reject(
        new Error(
          error.code === 'ENOENT'
            ? `there is no ${command} command on this machine's PATH`
            : error.message,
        ),
      ),
    )
    child.once('exit', (code, signal) => {
      const settle = () => reject(new Error(`it exited (${code ?? signal})`))
      child.once('close', settle)
      setTimeout(settle, 150)
    })
  })
}

/** Makes a connected agent a session: an earlier one of its own taken up where it says it can and
 * still has it, else a new one, with what it can be set to and the mode its owner named. */
async function begun(session, { agent, cwd, seat, resume }) {
  const started = await session.agent.request(methods.agent.initialize, {
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: {},
  })
  const canResume = resume && started.agentCapabilities?.sessionCapabilities?.resume
  const resumed = canResume
    ? await session.agent
        .request(methods.agent.session.resume, { sessionId: resume, cwd, mcpServers: [] })
        .catch(() => undefined)
    : undefined
  const created =
    resumed ?? (await session.agent.request(methods.agent.session.new, { cwd, mcpServers: [] }))
  session.sessionId = resumed ? resume : created.sessionId
  session.isResumed = Boolean(resumed)
  if (created.modes)
    session.settings.mode = choiceOf(created.modes.currentModeId, created.modes.availableModes)
  learn(session, created.configOptions ?? [])
  const { mode } = session.settings
  const wanted = MODES[agent]
  // A roundtable's seat is held to a mode by the mod, never opened in one that lets it do more.
  const isOffered =
    wanted && mode?.current !== wanted && mode?.options.some(one => one.value === wanted)
  if (!seat && isOffered) await set(session, 'mode', wanted)
  return started
}

/** Starts an agent's process and hears it leave: the session it may become, and its leaving. */
function started(argv, cwd, env, agent) {
  const child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
  // An id no bridge gives twice, so an answer meant for a session that is gone reaches no other.
  const session = {
    id: randomUUID(),
    child,
    said: '',
    events: [],
    waiters: [],
    permissions: new Map(),
    lastRequest: 0,
    isRunning: false,
    configIds: {},
    settings: { mode: null, model: null, effort: null },
  }
  children.add(child)
  const left = departure(child, argv[0])
  // An error unheard would end the bridge.
  left.catch(error => {
    children.delete(child)
    if (sessions.has(session.id))
      emit(session, {
        type: 'error',
        message: `${agent}${error.message.replace(/^it/, '')}${saying(session)}`,
      })
    close(session)
  })
  child.stderr?.on('data', chunk => (session.said = (session.said + chunk).slice(-2000)))
  return { session, left }
}

export async function open(asked, hasLeft) {
  const { agent, cwd } = asked
  const argv = AGENTS[agent]
  if (!argv)
    throw new Refusal(400, `unknown agent ${agent}; known: ${Object.keys(AGENTS).join(', ')}`)
  // Said for itself: a folder that is not there fails the spawn the way a missing command does.
  const isFolder = await fs.promises.stat(cwd).then(
    at => at.isDirectory(),
    () => false,
  )
  if (!isFolder) throw new Refusal(400, `the folder ${cwd} does not exist`)
  // Counted from here, so that finding the agent on a slow PATH comes out of the same time, and
  // nothing is started once it is spent.
  const { late, stop } = deadline()
  const env = await environmentOf(agent, late).catch(error => {
    stop()
    throw error
  })
  const { session, left } = started(argv, cwd, env, agent)
  const ready = async () => {
    // Inside what the refusal below catches: a child that could not be run has no streams to
    // connect.
    if (!session.child.stdin || !session.child.stdout) await left
    session.agent = connected(session)
    return begun(session, asked)
  }
  // A request to an agent that has gone is refused before its exit is known: the exit, which says
  // more, is given a moment to arrive.
  const going = ready().catch(async error => {
    await Promise.race([left, new Promise(resolve => setTimeout(resolve, 250))])
    throw error
  })
  going.catch(() => {})
  try {
    const { agentInfo } = await Promise.race([going, left, late])
    // A caller that gave up waiting never learns the id, so nothing could stop the session later.
    if (hasLeft()) throw new Error('its caller had stopped waiting')
    sessions.set(session.id, session)
    const { id, settings, sessionId: own, isResumed } = session
    return { id, agent: agentInfo, settings, own, isResumed }
  } catch (error) {
    // Never a session, so never left running: nothing would hold its id to stop it later.
    end(session.child)
    throw new Refusal(
      502,
      `${agent} did not start: ${String(error?.message ?? error)}${saying(session)}`,
    )
  } finally {
    stop()
  }
}
