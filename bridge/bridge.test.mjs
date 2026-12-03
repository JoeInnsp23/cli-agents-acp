// Drives bridge.mjs over its socket against stub-agent.mjs: what a session offers, a turn with a
// permission, each setting changed, and the calls it refuses.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

const here = import.meta.dirname
// The bridge is given a folder to make its own in, and says where its socket is.
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acp-test-'))
const pidFile = path.join(base, 'slow.pid')
const tardyFile = path.join(base, 'tardy.pid')
const stuckFile = path.join(base, 'stuck.pid')
let socketPath
let bridge

function call(method, url, body) {
  return new Promise((resolve, reject) => {
    const request = http.request({ socketPath, path: url, method }, response => {
      let text = ''
      response.on('data', chunk => (text += chunk))
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text) }))
    })
    request.on('error', reject)
    request.end(body ? JSON.stringify(body) : undefined)
  })
}

// Reads events from `after` until one of `type` has arrived.
async function until(id, type, after = 0) {
  const seen = []
  while (!seen.some(event => event.type === type)) {
    const { body } = await call('GET', `/sessions/${id}/events?after=${after}`)
    seen.push(...body.events)
    after = body.next
  }
  return { seen, next: after }
}

before(async () => {
  // The stub twice: once as it is, and once under a name the bridge is told to open in another
  // mode.
  const stub = ['node', path.join(here, 'stub-agent.mjs')]
  // And as two adapters: one for an agent that is on the machine, node itself standing in for it,
  // and one for an agent that is not.
  const adapted = {
    fitted: { agent: 'node', env: 'STUB_AGENT_AT' },
    lacking: { agent: 'no-such-agent-command', env: 'STUB_AGENT_AT' },
  }
  // And three that never become a session: one that is no command, one that says why and exits, one
  // that starts and never answers.
  const failing = {
    missing: ['no-such-agent-command'],
    broken: [
      'node',
      '-e',
      "console.error('not logged in: run the login command'); process.exit(3)",
    ],
    // It says something, never answers, and will not go when asked to.
    slow: [
      'node',
      '-e',
      "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); console.error('still loading'); process.on('SIGTERM', () => {}); setTimeout(() => {}, 60000)",
      pidFile,
    ],
  }
  // One that is killed, and one that leaves a helper holding its streams open behind it.
  failing.killed = ['node', '-e', "process.kill(process.pid, 'SIGKILL')"]
  failing.parent = [
    'node',
    '-e',
    "require('node:child_process').spawn('sleep', ['4'], { stdio: 'inherit', detached: true }).unref(); console.error('helper started'); process.exit(5)",
  ]
  // And two that do: one that leaves as soon as it has, one that takes its time and says which
  // process it is.
  // And one that opens, then never takes the mode it is to open in.
  const stubs = {
    leaver: [...stub, 'leaves'],
    tardy: [...stub, 'late=600', `pid=${tardyFile}`],
    stuck: [...stub, 'stalls', `pid=${stuckFile}`],
  }
  const env = {
    ...process.env,
    ACP_BRIDGE_AGENTS: JSON.stringify({
      stub,
      eager: stub,
      fitted: stub,
      lacking: stub,
      ...failing,
      ...stubs,
    }),
    ACP_BRIDGE_MODES: JSON.stringify({ eager: 'plan', stuck: 'plan' }),
    ACP_BRIDGE_ADAPTED: JSON.stringify(adapted),
    ACP_BRIDGE_OPEN_MS: '1500',
  }
  bridge = spawn('node', [path.join(here, 'bridge.mjs'), base], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  socketPath = await new Promise((resolve, reject) => {
    bridge.stdout.once('data', line => resolve(/^listening (.+)\n/.exec(String(line))?.[1]))
    bridge.once('exit', code => reject(new Error(`the bridge exited ${code} before it listened`)))
  })
})
after(async () => {
  // Stopped, it takes its folder with it.
  const gone = new Promise(resolve => bridge.once('exit', resolve))
  bridge.kill()
  await gone
  assert.equal(fs.existsSync(path.dirname(socketPath)), false)
  fs.rmSync(base, { recursive: true, force: true })
})

const isRunning = pid => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

test("the socket is in a folder of the bridge's own that no other user can enter", () => {
  assert.equal(path.dirname(path.dirname(socketPath)), base)
  assert.equal(fs.statSync(path.dirname(socketPath)).mode & 0o777, 0o700)
  assert.equal(fs.statSync(socketPath).mode & 0o777, 0o600)
})

test('an agent that does not become a session is refused with what it said, and is not left running', async () => {
  const missing = await call('POST', '/sessions', { agent: 'missing', cwd: here })
  assert.deepEqual(missing, {
    status: 502,
    body: {
      error:
        "missing did not start: there is no no-such-agent-command command on this machine's PATH",
    },
  })
  // A folder that is not there is said to be, and not taken for a missing command.
  assert.deepEqual(await call('POST', '/sessions', { agent: 'stub', cwd: '/no/such/folder' }), {
    status: 400,
    body: { error: 'the folder /no/such/folder does not exist' },
  })
  const broken = await call('POST', '/sessions', { agent: 'broken', cwd: here })
  assert.deepEqual(broken, {
    status: 502,
    body: {
      error: 'broken did not start: it exited (3), saying: not logged in: run the login command',
    },
  })
  assert.equal(
    (await call('POST', '/sessions', { agent: 'killed', cwd: here })).body.error,
    'killed did not start: it exited (SIGKILL)',
  )
  // Its exit is what is waited for, not its streams, which a helper it started can hold open long
  // after.
  assert.equal(
    (await call('POST', '/sessions', { agent: 'parent', cwd: here })).body.error,
    'parent did not start: it exited (5), saying: helper started',
  )
  // One that never answers is given up on, inside the time a caller waits, and stopped.
  const slow = await call('POST', '/sessions', { agent: 'slow', cwd: here })
  assert.deepEqual(slow, {
    status: 502,
    body: {
      error: 'slow did not start: it had not answered after 1.5 seconds, saying: still loading',
    },
  })
  assert.equal(await stopped(pidFile), true)
  // The time allowed covers the mode it is to open in: one that never takes it is no session
  // either.
  assert.equal(
    (await call('POST', '/sessions', { agent: 'stuck', cwd: here })).body.error,
    'stuck did not start: it had not answered after 1.5 seconds',
  )
  assert.equal(await stopped(stuckFile), true)
})

/** Whether the process that wrote its id to the file has gone, given the time a stubborn one is
 * allowed. */
async function stopped(file) {
  const pid = Number(fs.readFileSync(file, 'utf8'))
  for (let tries = 0; tries < 60 && isRunning(pid); tries++)
    await new Promise(wait => setTimeout(wait, 50))
  return !isRunning(pid)
}

test('an agent that leaves between two reads of its events still has its last words read, and one whose caller gave up is not left running', async () => {
  const { body } = await call('POST', '/sessions', { agent: 'leaver', cwd: here })
  await new Promise(wait => setTimeout(wait, 400))
  const { seen, next } = await until(body.id, 'closed')
  assert.deepEqual(seen.slice(-2), [
    { type: 'error', message: 'leaver exited (4), saying: token expired' },
    { type: 'closed' },
  ])
  // Read to its end, it is gone.
  assert.equal((await call('GET', `/sessions/${body.id}/events?after=${next}`)).status, 404)
  // So is one closed mid-turn: what its agent's going rejects is said into no closed session.
  const busy = (await call('POST', '/sessions', { agent: 'stub', cwd: here })).body.id
  await call('POST', `/sessions/${busy}/prompt`, { text: 'wait' })
  await call('DELETE', `/sessions/${busy}`)
  const ended = await until(busy, 'closed')
  await new Promise(wait => setTimeout(wait, 300))
  assert.equal((await call('GET', `/sessions/${busy}/events?after=${ended.next}`)).status, 404)

  const request = http.request({ socketPath, path: '/sessions', method: 'POST' })
  request.on('error', () => {})
  request.end(JSON.stringify({ agent: 'tardy', cwd: here }))
  await new Promise(wait => setTimeout(wait, 300))
  request.destroy()
  assert.equal(await stopped(tardyFile), true)
})

test('a bridge that is stopped takes an agent still starting with it', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'acp-test-'))
  const file = path.join(folder, 'pending.pid')
  const env = {
    ...process.env,
    ACP_BRIDGE_AGENTS: JSON.stringify({
      tardy: ['node', path.join(here, 'stub-agent.mjs'), 'late=60000', `pid=${file}`],
    }),
  }
  const other = spawn('node', [path.join(here, 'bridge.mjs'), folder], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const at = await new Promise(resolve =>
    other.stdout.once('data', line => resolve(/^listening (.+)\n/.exec(String(line))?.[1])),
  )
  const request = http.request({ socketPath: at, path: '/sessions', method: 'POST' })
  request.on('error', () => {})
  request.end(JSON.stringify({ agent: 'tardy', cwd: here }))
  for (let tries = 0; tries < 60 && !fs.existsSync(file); tries++)
    await new Promise(wait => setTimeout(wait, 50))
  other.kill()
  assert.equal(await stopped(file), true)
  fs.rmSync(folder, { recursive: true, force: true })
})

const MODE = {
  current: 'default',
  options: [
    { value: 'default', name: 'Default' },
    { value: 'plan', name: 'Plan' },
  ],
}
const MODEL = {
  current: 'small',
  options: [
    { value: 'small', name: 'Small' },
    { value: 'large', name: 'Large' },
  ],
}
const EFFORT = {
  current: 'low',
  options: [
    { value: 'low', name: 'Low' },
    { value: 'high', name: 'High' },
  ],
}

test("a session says its settings and its commands, and a turn carries the agent's text, its permission request and the answer given", async () => {
  const opened = await call('POST', '/sessions', { agent: 'stub', cwd: here })
  assert.equal(opened.status, 200)
  // A session's id is never one an earlier bridge gave out, so an answer meant for a session that
  // is gone reaches no other.
  const { id, ...rest } = opened.body
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f-]{27}$/)
  // With it comes the agent's own name for the session, by which it can be taken up again.
  assert.deepEqual(rest, {
    agent: { name: 'Stub Agent', version: '1.0.0' },
    settings: { mode: MODE, model: MODEL, effort: EFFORT },
    own: 'stub-session',
    isResumed: false,
  })
  const told = await until(id, 'commands')
  assert.deepEqual(told.seen, [
    { type: 'commands', commands: [{ name: 'tdd', description: 'Test first', hint: '<what>' }] },
  ])

  assert.equal((await call('POST', `/sessions/${id}/prompt`, { text: 'hello' })).status, 202)
  const asked = await until(id, 'permission', told.next)
  assert.deepEqual(asked.seen, [
    { type: 'text', text: 'heard: hello' },
    { type: 'tool', title: 'Write note.txt' },
    // The kind of thing asked, and of each answer, come with it: they are what lets a request be
    // answered without the person.
    // With them, what it would touch, and what it would run with, cut to one short line.
    {
      type: 'permission',
      requestId: '1',
      title: 'Write note.txt',
      kind: 'edit',
      locations: ['/tmp/note.txt'],
      input: JSON.stringify({ file_path: 'note.txt', content: 'remember\nthe tests '.repeat(40) })
        .replace(/\s+/g, ' ')
        .slice(0, 300),
      options: [
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
        { optionId: 'no', name: 'Deny', kind: 'reject_once' },
      ],
    },
  ])

  assert.equal(
    (await call('POST', `/sessions/${id}/permission`, { requestId: '1', optionId: 'yes' })).status,
    200,
  )
  const ended = await until(id, 'stop', asked.next)
  assert.deepEqual(ended.seen, [
    { type: 'text', text: ' permission: yes; mode: default; model: small; effort: low' },
    { type: 'stop', stopReason: 'end_turn' },
  ])
})

test("an earlier session of the agent's own is taken up by its name, and one the agent no longer has is a new session, each said for what it is", async () => {
  const again = await call('POST', '/sessions', { agent: 'stub', cwd: here, resume: 'kept-7' })
  assert.deepEqual(
    [again.status, again.body.own, again.body.isResumed, again.body.settings.mode],
    [200, 'kept-7', true, MODE],
  )
  // Its turn is the kept session's: the stub answers in the session it was asked in, and the bridge
  // hears only its own.
  assert.equal(
    (await call('POST', `/sessions/${again.body.id}/prompt`, { text: 'wait' })).status,
    202,
  )
  await call('DELETE', `/sessions/${again.body.id}`)
  const lost = await call('POST', '/sessions', { agent: 'stub', cwd: here, resume: 'lost-1' })
  assert.deepEqual([lost.status, lost.body.own, lost.body.isResumed], [200, 'stub-session', false])
  await call('DELETE', `/sessions/${lost.body.id}`)
})

test('a mode, a model and an effort set on the session reach the agent and come back as its settings, and a refused permission is cancelled', async () => {
  const { body } = await call('POST', '/sessions', { agent: 'stub', cwd: here })
  const told = await until(body.id, 'commands')
  // A setting answers with what the session is now set to, which need not be what was asked.
  assert.deepEqual(await call('POST', `/sessions/${body.id}/mode`, { value: 'plan' }), {
    status: 200,
    body: { settings: { mode: { ...MODE, current: 'plan' }, model: MODEL, effort: EFFORT } },
  })
  assert.equal((await call('POST', `/sessions/${body.id}/model`, { value: 'large' })).status, 200)
  assert.equal((await call('POST', `/sessions/${body.id}/effort`, { value: 'high' })).status, 200)
  const set = await call('GET', `/sessions/${body.id}/events?after=${told.next}`)
  assert.deepEqual(set.body.events.at(-1), {
    type: 'settings',
    settings: {
      mode: { ...MODE, current: 'plan' },
      model: { ...MODEL, current: 'large' },
      effort: { ...EFFORT, current: 'high' },
    },
  })
  assert.equal(set.body.events.length, 3)

  await call('POST', `/sessions/${body.id}/prompt`, { text: 'again' })
  const asked = await until(body.id, 'permission', set.body.next)
  await call('POST', `/sessions/${body.id}/permission`, { requestId: '1' })
  const ended = await until(body.id, 'stop', asked.next)
  assert.equal(ended.seen[0].text, ' permission: cancelled; mode: plan; model: large; effort: high')
})

test('the agents are listed, an unknown one and a second prompt mid-turn are refused, a cancel ends the turn and its open permission, a closed session says so and is gone', async () => {
  assert.deepEqual((await call('GET', '/agents')).body, {
    agents: [
      'stub',
      'eager',
      'fitted',
      'lacking',
      'missing',
      'broken',
      'slow',
      'killed',
      'parent',
      'leaver',
      'tardy',
      'stuck',
    ],
  })
  // An adapter is told where the agent already on the machine is, and with none there the session
  // is refused by name.
  const fitted = await call('POST', '/sessions', { agent: 'fitted', cwd: process.cwd() })
  assert.equal(fitted.body.agent.title, fs.realpathSync(process.execPath))
  await call('DELETE', `/sessions/${fitted.body.id}`)
  assert.deepEqual(await call('POST', '/sessions', { agent: 'lacking', cwd: process.cwd() }), {
    status: 400,
    body: {
      error:
        'lacking works through the no-such-agent-command command, which is not installed on this machine',
    },
  })
  // An agent given a mode to open in is set to it before the session is handed back.
  const eager = await call('POST', '/sessions', { agent: 'eager', cwd: process.cwd() })
  assert.equal(eager.body.settings.mode.current, 'plan')
  await call('DELETE', `/sessions/${eager.body.id}`)
  // A roundtable's seat is opened in no such mode: what it is held to is the mod's to say.
  const seat = await call('POST', '/sessions', { agent: 'eager', cwd: process.cwd(), seat: true })
  assert.equal(seat.body.settings.mode.current, 'default')
  await call('DELETE', `/sessions/${seat.body.id}`)
  const unknown = await call('POST', '/sessions', { agent: 'nobody', cwd: here })
  assert.equal(unknown.status, 400)
  assert.match(unknown.body.error, /unknown agent nobody; known: stub/)
  const { body } = await call('POST', '/sessions', { agent: 'stub', cwd: here })
  const told = await until(body.id, 'commands')
  await call('POST', `/sessions/${body.id}/prompt`, { text: 'wait' })
  assert.equal((await call('POST', `/sessions/${body.id}/prompt`, { text: 'second' })).status, 409)
  assert.equal((await call('POST', `/sessions/${body.id}/cancel`)).status, 200)
  const stopped = await until(body.id, 'stop', told.next)
  assert.deepEqual(stopped.seen, [{ type: 'stop', stopReason: 'cancelled' }])
  await call('POST', `/sessions/${body.id}/prompt`, { text: 'ask then cancel' })
  const asked = await until(body.id, 'permission', stopped.next)
  await call('POST', `/sessions/${body.id}/cancel`)
  const ended = await until(body.id, 'stop', asked.next)
  assert.equal(
    ended.seen[0].text,
    ' permission: cancelled; mode: default; model: small; effort: low',
  )
  // A reader waiting on the session hears that it closed, and is not left to time out.
  const waiting = call('GET', `/sessions/${body.id}/events?after=${ended.next}`)
  assert.equal((await call('DELETE', `/sessions/${body.id}`)).status, 200)
  const last = (await waiting).body
  assert.deepEqual(last.events, [{ type: 'closed' }])
  assert.equal((await call('GET', `/sessions/${body.id}/events?after=${last.next}`)).status, 404)
  assert.equal((await call('POST', `/sessions/${body.id}/prompt`, { text: 'anyone?' })).status, 404)
})
