import { expect, tier } from 'claude-code/testing'
import {
  ASKED,
  COMMANDS,
  controlsOf,
  entriesOf,
  mount,
  posted,
  shows,
  start,
  statusOf,
  tabsOf,
  tell,
  test,
  type,
  under,
  until,
  wordsOf,
} from './kit'
import { world } from './world'
import type { Mounted } from './kit'

tier('user')
/** The rows the box offers, top to bottom, the highlighted one led by its mark. */
const rowsOf = async (ui: Mounted) =>
  ((await under(ui, 'list'))?.children ?? []).flatMap(row => (row ? [wordsOf(row).trimEnd()] : []))

test('/acp sends the prompt, asks before the agent writes, and shows the whole turn by who said what', async ($, on) => {
  const w = world(on, {
    isHeld: true,
    batches: [
      [{ type: 'text', text: 'On it.' }, { type: 'tool', title: 'Write note.txt' }, ASKED],
      [
        { type: 'text', text: 'Wrote the note.' },
        { type: 'stop', stopReason: 'end_turn' },
      ],
    ],
  })
  await start($)
  await type($, 'stub write a note')

  const ui = await mount($)
  await shows(ui, /Wrote the note\./)
  // Where its folder goes is the bridge's to read from the environment it is given.
  expect(w.spawned).toEqual([['node', '/data/bridge/bridge.mjs']])
  expect(w.sent.slice(0, 2)).toEqual([
    { method: 'GET', path: '/agents', body: undefined, socketPath: '/tmp/acp-x/s' },
    {
      method: 'POST',
      path: '/sessions',
      body: { agent: 'stub', cwd: '/repo' },
      socketPath: '/tmp/acp-x/s',
    },
  ])
  expect(posted(w.sent, '/prompt')).toEqual([{ text: 'write a note' }])
  // The question names the agent and says it is not Claude's: it is drawn in Claude Code's own
  // dialog.
  expect(w.asked).toEqual([
    'The ACP agent stub, not Claude, asks leave for what it calls "Write note.txt" (edit). Allow it?',
  ])
  expect(posted(w.sent, '/permission')).toEqual([{ requestId: '1', optionId: 'yes' }])
  // The question took the keys from the pane the person was typing in; it asks for them back.
  expect(w.shown).toEqual(['acp', 'acp'])
  expect(await statusOf(ui)).toBe('model Small · effort Low · mode Default')
  expect(await entriesOf(ui)).toEqual([
    'connected: Stub Agent 1.0.0',
    'You',
    'write a note',
    'stub',
    'On it.',
    '⏺ Write note.txt',
    'permission "Write note.txt": Allow',
    'Wrote the note.',
  ])
  expect(await tabsOf(ui)).toEqual(['[stub]'])
  expect(w.submitted).toEqual([])
})

test('a name the bridge does not know is refused with the agents it does, and nothing opens', async ($, on) => {
  const w = world(on)
  await start($)

  expect(await type($, 'exit')).toMatchObject({
    text: 'unknown agent "exit"; the agents are stub, other. /acp alone shows the next tab, /acp close ends the one shown.',
  })
  expect(w.shown).toEqual([])
  expect(w.registered).toEqual([])
  expect(w.sent.map(one => one.path)).toEqual(['/agents'])
})

test('a slash lists commands over the box as it is typed, and Enter runs the highlighted one and puts the list away', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await ui.input({ key: 'prompt', text: '/t', kind: 'change' })
  expect(await rowsOf(ui)).toEqual(['▸ /tdd <what>  Test first'])
  // The box is the first control drawn, whatever is shown over it: the ring keeps its place by
  // position.
  expect((await controlsOf(ui))[0]).toBe('prompt')
  // A row is one line of the pane's eighty columns, however long the agent's description runs.
  await ui.input({ key: 'prompt', text: '/rev', kind: 'change' })
  expect(await rowsOf(ui)).toEqual([
    '▸ /review  Reviews the change against the plan, the rules and the tests, and sa…',
  ])
  // Nor does a long name push what it does off the row.
  w.push([
    {
      type: 'commands',
      commands: [
        ...COMMANDS.commands,
        { name: 'a-skill-with-a-very-long-name-that-goes-on-and-on', description: 'Does it' },
      ],
    },
  ])
  await ui.input({ key: 'prompt', text: '/a-skill', kind: 'change' })
  expect(await rowsOf(ui)).toEqual(['▸ /a-skill-with-a-very-long-name-…  Does it'])

  await ui.input({ key: 'prompt', text: '/t' })
  expect(posted(w.sent, '/prompt')).toEqual([{ text: '/tdd' }])
  expect(await rowsOf(ui)).toEqual([])
})

test('a setting’s command opens its choices, the next Enter sets the one narrowed to, and a choice typed with it sets at once', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await ui.input({ key: 'prompt', text: '/mode' })
  expect(posted(w.sent, '/mode')).toEqual([])
  expect(await rowsOf(ui)).toEqual(['▸ Default  current', '  Plan'])
  await ui.input({ key: 'prompt', text: 'zz', kind: 'change' })
  expect(await rowsOf(ui)).toEqual(['  no mode matches'])
  await ui.input({ key: 'prompt', text: 'pl' })
  expect(posted(w.sent, '/mode')).toEqual([{ value: 'plan' }])
  expect(await statusOf(ui)).toBe('model Small · effort Low · mode Plan')
  expect(await rowsOf(ui)).toEqual([])

  await ui.input({ key: 'prompt', text: '/eff hi' })
  expect(posted(w.sent, '/effort')).toEqual([{ value: 'high' }])
  expect(await statusOf(ui)).toBe('model Small · effort High · mode Plan')
})

test('a prompt typed in the pane runs a turn, its tab says so, and /cancel ends it', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await ui.input({ key: 'prompt', text: 'think hard' })
  w.push([{ type: 'text', text: 'Thinking' }])
  await shows(ui, /Thinking/)
  expect(posted(w.sent, '/prompt')).toEqual([{ text: 'think hard' }])
  expect(await tabsOf(ui)).toEqual(['[stub ●]'])
  await shows(ui, /stub is working · \/cancel stops it/)
  await ui.input({ key: 'prompt', text: '/cancel' })
  expect(posted(w.sent, '/cancel')).toHaveLength(1)
  await shows(ui, /turn ended: cancelled/)
  expect(await tabsOf(ui)).toEqual(['[stub]'])
})

test('everything said is drawn, for the engine to scroll, and /full asks for the whole window', async ($, on) => {
  const w = world(on, {
    batches: [Array.from({ length: 40 }, (_, n) => ({ type: 'tool', title: `Read file ${n}` }))],
  })
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await shows(ui, /Read file 39/)
  expect(await entriesOf(ui)).toHaveLength(42)
  await shows(ui, /wheel or PgUp PgDn scrolls/)
  await ui.input({ key: 'prompt', text: '/full' })
  expect(w.seats).toEqual([undefined, 'full'])
  // Seated full the pane is sent no keys of its own, and says what works there.
  await ui.unmount()
  await shows(await mount($, 'full'), /wheel scrolls · click a tab · Esc leaves full screen/)
})

test('an agent that fails the moment it is asked leaves no turn running', async ($, on) => {
  world(on, { failsAtOnce: 'quota spent' })
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await ui.input({ key: 'prompt', text: 'hello' })
  await shows(ui, /error: quota spent/)
  expect(await entriesOf(ui)).toEqual([
    'connected: Stub Agent 1.0.0',
    'You',
    'hello',
    'error: quota spent',
  ])
  expect(await tabsOf(ui)).toEqual(['[stub]'])
})

test('/close in the box ends the session, takes its tab away and, with none left, closes the pane', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)

  await ui.input({ key: 'prompt', text: '/close' })
  expect(w.sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/sessions/1' })
  expect(w.closed).toEqual(['acp'])
  expect(await tabsOf(ui)).toEqual([])
  await shows(ui, /No session is open/)
})

// The kit raises no key, so the keys that walk the tabs and the rows are proven by `turned`,
// `keyed` and by hand.
test('/acp for an agent already open starts another session in a tab of its own', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  expect(await type($, 'stub look at the parser')).toMatchObject({
    text: 'stub 2 is in the ACP pane.',
  })
  const ui = await mount($)

  expect(posted(w.sent, '/sessions')).toEqual([
    { agent: 'stub', cwd: '/repo' },
    { agent: 'stub', cwd: '/repo' },
  ])
  expect(w.sent.at(-1)).toMatchObject({
    path: '/sessions/2/prompt',
    body: { text: 'look at the parser' },
  })
  expect(await tabsOf(ui)).toEqual(['stub', '[stub 2 ●]'])
  expect(await entriesOf(ui)).toEqual(['connected: Stub Agent 1.0.0', 'You', 'look at the parser'])
})

test('/acp alone shows the next tab, and /acp close ends the one shown and leaves the rest', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  await type($, 'other')
  const ui = await mount($)

  expect(await type($, '')).toMatchObject({ text: 'Showing stub.' })
  expect(await tabsOf(ui)).toEqual(['[stub]', 'other'])
  expect(await entriesOf(ui)).toEqual(['connected: Stub Agent 1.0.0'])
  expect(await type($, 'close')).toMatchObject({ text: 'Ended stub.' })
  expect(w.sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/sessions/1' })
  expect(await tabsOf(ui)).toEqual(['[other]'])
  expect(w.closed).toEqual([])
})

test('a bridge that will not start is said by the command', async ($, on) => {
  const w = world(on, {
    bridgeError: "Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@agentclientprotocol/sdk'",
  })
  await start($)

  const said = await type($, 'stub hello')
  expect(said).toMatchObject({ text: expect.stringContaining('ERR_MODULE_NOT_FOUND') })
  expect(w.shown).toEqual([])
})

test('a reload keeps what was said and drops what the dead bridge held', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub begin')
  const ui = await mount($)
  w.push([{ type: 'text', text: 'half a' }])
  await shows(ui, /half a/)
  expect(await tabsOf(ui)).toEqual(['[stub ●]'])

  // A reload runs session.start again.
  await start($)
  await shows(ui, /half a/)
  expect(await tabsOf(ui)).toEqual(['[stub]'])
  expect(await statusOf(ui)).toBe('not connected')
})

test('the model or effort picked for an agent is kept, and its next session opens on it where the agent still offers it', async ($, on) => {
  const w = world(on, { stored: { picked: { other: { model: 'gone', effort: 'high' } } } })
  await start($)
  await type($, 'stub')
  const ui = await mount($)
  await ui.input({ key: 'prompt', text: '/model large' })
  await ui.input({ key: 'prompt', text: '/mode plan' })
  // A mode is never kept: a session does not open allowed more than its agent starts it.
  expect(w.stored).toEqual({
    picked: { other: { model: 'gone', effort: 'high' }, stub: { model: 'large' } },
  })
  await ui.unmount()

  await type($, 'other')
  await shows(await mount($), /connected/)
  expect(posted(w.sent, '/sessions/2/effort')).toEqual([{ value: 'high' }])
  expect(posted(w.sent, '/sessions/2/model')).toEqual([])
})

test('a click shows a tab, runs a row, fills the window and takes the keys, and a row clicked leaves the box empty', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  await type($, 'other')
  const ui = await mount($)

  expect(await controlsOf(ui)).toEqual(['prompt', 'files', 'full', 'tab:stub', 'tab:other'])
  await ui.press({ key: 'tab:stub' })
  expect(await tabsOf(ui)).toEqual(['[stub]', 'other'])
  // Pressed from the prompt, the tab's press asks for the keys as well; this pane holds them
  // already.
  expect(w.shown).toEqual(['acp', 'acp'])
  await ui.input({ key: 'prompt', text: '/t', kind: 'change' })
  expect(await controlsOf(ui)).toEqual([
    'prompt',
    'pick:/tab',
    'pick:/tdd <what>',
    'files',
    'full',
    'tab:stub',
    'tab:other',
  ])
  await ui.press({ key: 'pick:/tdd <what>' })
  expect(posted(w.sent, '/prompt')).toEqual([{ text: '/tdd' }])
  // The box's text is the engine's, so a row clicked is followed by a new box in its place.
  expect((await controlsOf(ui)).slice(0, 3)).toEqual(['prompt.1', 'files', 'full'])
  await ui.press({ key: 'full' })
  expect(w.seats.at(-1)).toBe('full')
})

test('two messages sent to one tab at once run one turn: the other is refused, and the turn it did not start stays running', async ($, on) => {
  const w = world(on)
  await start($)
  await type($, 'stub')
  const ui = await mount($)
  const both = (await Promise.all([tell($, 'stub', 'one'), tell($, 'stub', 'two')])) as {
    deny?: string
  }[]
  expect(both.flatMap(one => (one.deny ? [one.deny] : []))).toEqual([
    'stub is still on its last turn',
  ])
  expect(posted(w.sent, '/prompt')).toHaveLength(1)
  expect(await tabsOf(ui)).toEqual(['[stub ●]'])
})

test('an answer the bridge will not take is noted and the session read on, and one given after its session ended is not sent', async ($, on) => {
  const w = world(on, { refuses: '/permission', isAsking: true })
  await start($)
  await type($, 'stub write a note')
  const ui = await mount($)
  w.push([ASKED])
  await until(() => w.asked.length > 0)
  w.answer('Allow')
  await shows(ui, /the answer to "Write note.txt" was not delivered: no permission request 1/)
  w.push([
    { type: 'text', text: 'Still here.' },
    { type: 'stop', stopReason: 'end_turn' },
  ])
  await shows(ui, /Still here\./)

  await ui.input({ key: 'prompt', text: 'and another' })
  w.push([{ ...ASKED, requestId: '2' }])
  await until(() => w.asked.length > 1)
  await type($, 'close')
  w.answer('Allow')
  await until(undefined, 10)
  expect(posted(w.sent, '/permission')).toEqual([{ requestId: '1', optionId: 'yes' }])
})

test('a tab closed while its agent was still starting passes nothing of itself to a tab opened under its name', async ($, on) => {
  const w = world(on, { slow: 'stub' })
  await start($)
  await type($, 'stub Fix the parser.')
  const ui = await mount($)
  const closing = ui.input({ key: 'prompt', text: '/close' })
  await until(() => w.closed.length > 0)
  await type($, 'stub')
  // Both are starting when they are let go: the closed tab's agent and the new tab's.
  await until(() => posted(w.sent, '/sessions').length === 2)
  w.release()
  await closing
  await shows(ui, /connected: Stub Agent/)
  // Not the first tab's message, nor its turn, nor a second word of connecting.
  expect(posted(w.sent, '/prompt')).toEqual([])
  // Its name is not another tab's while its agent is still ending: the tab opened meanwhile takes
  // the next.
  expect([await entriesOf(ui), await tabsOf(ui)]).toEqual([
    ['connected: Stub Agent 1.0.0'],
    ['[stub 2]'],
  ])
})

test('the bridge runs from the mod’s data folder, its packages installed there once for the lock file this version carries', async ($, on) => {
  const opts: { lock: string; npmFails?: string; stored?: Record<string, unknown> } = {
    lock: 'lock-2',
    npmFails: 'npm ERR! code ENOTFOUND\nnpm ERR! network request failed',
  }
  const w = world(on, opts)
  // What an earlier version installed is not what this one needs.
  w.files['/data/bridge/.installed'] = 'lock-1'
  await start($)
  // An install that fails says so and what to run, starts no bridge, and is tried again.
  expect(await type($, 'stub')).toMatchObject({
    text: 'the ACP bridge’s packages could not be installed: npm ERR! network request failed. It is tried again at the next /acp.',
  })
  expect([w.spawned, w.files['/data/bridge/.installed']]).toEqual([[], 'lock-1'])
  delete opts.npmFails
  await type($, 'stub')
  expect(w.ran.filter(one => one[0] === 'npm')).toEqual([
    ['npm', 'ci', '/data/bridge'],
    ['npm', 'ci', '/data/bridge'],
  ])
  expect([
    w.files['/data/bridge/package-lock.json'],
    w.files['/data/bridge/.installed'],
    w.spawned,
  ]).toEqual(['lock-2', 'lock-2', [['node', '/data/bridge/bridge.mjs']]])
  expect(w.toasts).toEqual(
    Array(2).fill('ACP is installing its bridge’s packages, once: about a minute'),
  )
})

test('packages installed for this version’s lock file are not installed again', async ($, on) => {
  const w = world(on, { lock: 'lock-2' })
  w.files['/data/bridge/.installed'] = 'lock-2'
  await start($)
  await type($, 'stub')
  expect([w.ran.filter(one => one[0] === 'npm'), w.spawned, w.toasts]).toEqual([
    [],
    [['node', '/data/bridge/bridge.mjs']],
    [],
  ])
})
