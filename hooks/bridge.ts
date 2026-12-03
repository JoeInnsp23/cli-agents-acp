import type { EngineInterface } from 'claude-code'

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

// The engine kills the bridge when this module unloads, so it is held here, where a reload drops it
// too.
let bridge: Promise<string> | undefined
let whenStopped = () => {}
/** What is to be dropped when the bridge stops: all it held dies with it. */
export const atStop = (drop: () => void) => {
  whenStopped = drop
}

// What of the bridge is run: the plugin's own folder is replaced by each version and holds no
// packages, so these go to the mod's data folder, which outlasts an update.
const BRIDGE = [
  'package.json',
  'package-lock.json',
  '.npmrc',
  'bridge.mjs',
  'sessions.mjs',
  'opening.mjs',
]

/** The folder the bridge runs from, with its packages installed for the lock file this version
 * carries: once, a mark of the lock they were installed for being left beside them. */
async function installed($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  const [from, to] = [`${env.CLAUDE_PLUGIN_ROOT}/bridge`, `${env.CLAUDE_PLUGIN_DATA}/bridge`]
  for (const file of BRIDGE) await $.fs.copy(`${from}/${file}`, `${to}/${file}`)
  const lock = await $.fs.read(`${to}/package-lock.json`)
  const had = await $.fs.read(`${to}/.installed`).catch(() => undefined)
  if (had === lock && (await $.fs.exists(`${to}/node_modules`))) return to
  $.ui.toast('ACP is installing its bridge’s packages, once: about a minute')
  const ran = await $.process
    .run(['npm', 'ci'], { cwd: to, timeoutMs: 300_000 })
    .catch(error => ({ exitCode: 1, stderr: messageOf(error) }))
  if (ran.exitCode !== 0)
    throw new Error(
      `the ACP bridge’s packages could not be installed: ${ran.stderr.trim().split('\n').at(-1)}. It is tried again at the next /acp.`,
    )
  await $.fs.write(`${to}/.installed`, lock)
  return to
}

/** Runs the bridge until it stops, saying where its socket is once it has one, and answers what it
 * last wrote to its error stream. */
async function ran($: EngineInterface, folder: string, found: (socket: string) => void) {
  let stderr = ''
  let stdout = ''
  try {
    const argv = ['node', `${folder}/bridge.mjs`]
    for await (const { stream, text } of $.process.spawn({ argv })) {
      if (stream === 'stdout') stdout += text
      const socket = /^listening (.+)\n/m.exec(stdout)?.[1]
      if (socket) found(socket)
      if (stream === 'stderr') stderr = (stderr + text).slice(-400)
    }
  } catch (error) {
    stderr ||= messageOf(error)
  }
  return stderr
}

/** Installs and starts the bridge, and resolves to its socket; its stopping, or its packages not
 * installing, leaves the next call to start it again. */
async function started($: EngineInterface): Promise<string> {
  const folder = await installed($).catch(error => {
    bridge = undefined
    throw error
  })
  return new Promise<string>((resolve, reject) => {
    void ran($, folder, resolve).then(stderr => {
      bridge = undefined
      whenStopped()
      reject(new Error(`the ACP bridge stopped: ${stderr.trim() || 'no output'}`))
    })
  })
}

/** The bridge's socket, the bridge started once. */
function bridgeOf($: EngineInterface): Promise<string> {
  bridge ??= started($)
  return bridge
}

export async function call<T>(
  $: EngineInterface,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const socketPath = await bridgeOf($)
  const { ok, text } = await $.http.fetch(`http://bridge${path}`, {
    method,
    socketPath,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const answer = JSON.parse(text)
  if (!ok) throw new Error(answer.error)
  return answer
}

// A function another file hands the engine to is a declaration: the engine refuses one bound to a
// name.
export async function agentsOf($: EngineInterface) {
  return (await call<{ agents: string[] }>($, 'GET', '/agents')).agents
}
