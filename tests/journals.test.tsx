import { expect, tier } from 'claude-code/testing'
import { answer, entriesOf, mount, posted, shows, start, tell, test, type, until, use } from './kit'
import { world } from './world'

tier('user')

test('what is said in a tab is kept in a journal on disk, and a tab that was closed is listed and reopened as it was left', async ($, on) => {
  const w = world(on, {
    batches: [
      [
        { type: 'text', text: 'Done.' },
        { type: 'stop', stopReason: 'end_turn' },
      ],
    ],
  })
  await start($)
  await type($, 'stub Fix the parser.')
  const ui = await mount($)
  await shows(ui, /Done\./)
  const dir = '/data/transcripts/-repo/5000000-s1-stub'
  await until(() => (w.files[`${dir}/000000.json`] ?? '').includes('Done.'))
  expect(JSON.parse(w.files[`${dir}/000000.json`] ?? '[]')).toEqual([
    { kind: 'note', text: 'connected: Stub Agent 1.0.0' },
    { kind: 'you', text: 'Fix the parser.' },
    { kind: 'agent', text: 'Done.' },
  ])
  expect(JSON.parse(w.files[`${dir}/meta.json`] ?? '{}')).toMatchObject({
    id: '-repo/5000000-s1-stub',
    name: 'stub',
    agent: 'stub',
    root: '/repo',
    own: 'own-stub-1',
    total: 3,
    first: 'Fix the parser.',
  })

  // An open tab is no earlier session; a closed one is, and comes back with what was said in it.
  expect(await type($, 'sessions')).toMatchObject({
    text: 'No earlier session is kept for this folder.',
  })
  await ui.input({ key: 'prompt', text: '/close' })
  expect(await type($, 'sessions')).toMatchObject({
    text: 'Earlier sessions in this folder:\n1. Fix the parser. · stub · 1 min ago · own-stub\n/acp sessions and a number reopens one.',
  })
  expect(await type($, 'sessions 4')).toMatchObject({
    text: 'there is no earlier session 4: /acp sessions lists them.',
  })
  w.later(60_000)
  expect(await type($, 'sessions 1')).toMatchObject({
    text: 'stub is back in the ACP pane as it was left.',
  })
  expect(await entriesOf(ui)).toEqual([
    'connected: Stub Agent 1.0.0',
    'You',
    'Fix the parser.',
    'stub',
    'Done.',
    'reopened from its journal: its agent is asked for the session it had',
  ])
  // Its next message asks the agent for that session, and goes on in a journal of its own that
  // began as the first: another session may still hold that one open, so it is written to no more.
  await ui.input({ key: 'prompt', text: 'And the tests?' })
  expect(posted(w.sent, '/sessions')).toEqual([
    { agent: 'stub', cwd: '/repo' },
    { agent: 'stub', cwd: '/repo', resume: 'own-stub-1' },
  ])
  await shows(ui, /connected: Stub Agent 1\.0\.0, in the session it had/)
  const next = '/data/transcripts/-repo/5060000-s1-stub'
  await until(() => (w.files[`${next}/000000.json`] ?? '').includes('And the tests?'))
  expect(w.files[`${dir}/000000.json`]).not.toContain('And the tests?')
  expect(JSON.parse(w.files[`${next}/meta.json`] ?? '{}')).toMatchObject({
    after: { id: '-repo/5000000-s1-stub', total: 3 },
    first: 'Fix the parser.',
  })
  // Closed again it is listed once, the one it continues not having been added to since.
  await ui.input({ key: 'prompt', text: '/close' })
  expect(((await type($, 'sessions')) as { text: string }).text.split('\n')).toHaveLength(3)
})

test('the earlier sessions are listed each under a name a small model gives it once, kept with its journal', async ($, on) => {
  const w = world(on, { batches: [answer('Done.')], title: '"Parser fix."' })
  await start($)
  await type($, 'stub Fix the parser.')
  const ui = await mount($)
  await shows(ui, /Done\./)
  await ui.input({ key: 'prompt', text: '/close' })
  const LIST = {
    text: 'Earlier sessions in this folder:\n1. Parser fix · stub · 1 min ago · own-stub\n/acp sessions and a number reopens one.',
  }
  expect(await type($, 'sessions')).toMatchObject(LIST)
  expect(w.named).toEqual([expect.stringMatching(/^haiku: [^]*Fix the parser\.\n\nDone\.$/)])
  expect(await type($, 'sessions')).toMatchObject(LIST)
  expect(w.named).toHaveLength(1)
})

test('a roundtable reopened from its journal seats its agents in the sessions they had, and one whose session is gone is dealt the whole discussion with the next word', async ($, on) => {
  const w = world(on, { lost: 'own-other-2' })
  await start($)
  await type($, 'table stub other Split the module?')
  const ui = await mount($)
  w.push(answer('Yes.'), w.ids.stub)
  w.push(answer('No.'), w.ids.other)
  await shows(ui, /· discussing/)
  await until(() =>
    (w.files['/data/transcripts/-repo/5000000-s1-table/meta.json'] ?? '').includes('own-other-2'),
  )
  await ui.input({ key: 'prompt', text: '/close' })
  w.later(1000)
  expect(await type($, 'sessions 1')).toMatchObject({
    text: 'table is back in the ACP pane as it was left.',
  })
  // Each seat is opened at once, asked for the session it had and held to its plan mode as before.
  expect(posted(w.sent, '/sessions').slice(2)).toEqual([
    { agent: 'stub', cwd: '/repo', seat: true, resume: 'own-stub-1' },
    { agent: 'other', cwd: '/repo', seat: true, resume: 'own-other-2' },
  ])
  expect(await entriesOf(ui)).toContain(
    'reopened from its journal: each seat is asked for the session it had',
  )
  await shows(ui, /other no longer has the session it had: it is told the discussion again/)
  await ui.input({ key: 'prompt', text: 'And the tests?' })
  // The one that remembers is told only the new word; the one that does not, all that was said.
  const [kept, lost] = [
    posted(w.sent, `/${w.ids.stub}/prompt`).at(-1),
    posted(w.sent, `/${w.ids.other}/prompt`).at(-1),
  ] as { text: string }[]
  expect([kept?.text.includes('Split the module?'), kept?.text.includes('And the tests?')]).toEqual(
    [false, true],
  )
  expect([
    lost?.text.includes('Split the module?'),
    lost?.text.includes('Yes.'),
    lost?.text.includes('And the tests?'),
  ]).toEqual([true, true, true])
})

test('/acp sessions reads the folder’s newest journals by when each began, and lists the last added to first', async ($, on) => {
  const w = world(on)
  await start($)
  // More tabs than are read, begun a second apart; two were added to long after, one of them begun
  // too long ago to be read.
  for (let at = 0; at < 250; at++) {
    const id = `-repo/${6_000_000 + at}-s0-stub`
    w.files[`/data/transcripts/${id}/meta.json`] = JSON.stringify({
      id,
      name: 'stub',
      agent: 'stub',
      root: '/repo',
      startedAt: 6_000_000 + at,
      updatedAt: at === 10 || at === 100 ? 7_000_000 : 6_000_000 + at,
      total: 1,
      first: `ask ${at}`,
    })
  }
  const lines = ((await type($, 'sessions')) as { text: string }).text.split('\n')
  expect([lines.length, lines[1], lines[2]]).toEqual([
    22,
    '1. ask 100 · stub · 1 min ago',
    '2. ask 249 · stub · 1 min ago',
  ])
})

test('a long tab reopened is read by one numbering, that of its whole journal, and goes on saying how it began', async ($, on) => {
  const w = world(on)
  await start($)
  const id = '-repo/4000000-s0-stub'
  const said = Array.from({ length: 450 }, (_, at) => ({
    kind: at % 2 ? 'agent' : 'you',
    text: at === 449 ? 'z'.repeat(17_000) : `line ${at}`,
  }))
  for (let index = 0; index < 5; index++)
    w.files[`/data/transcripts/${id}/00000${index}.json`] = JSON.stringify(
      said.slice(index * 100, index * 100 + 100),
    )
  w.files[`/data/transcripts/${id}/meta.json`] = JSON.stringify({
    id,
    name: 'stub',
    agent: 'stub',
    root: '/repo',
    startedAt: 4_000_000,
    updatedAt: 4_000_000,
    total: 450,
    first: 'line 0',
  })
  await type($, 'sessions 1')
  // The pointer the latest gives names the message a read from that number returns.
  expect(await use($, 'read', { tab: 'stub' })).toMatchObject({
    result: expect.stringContaining('read it whole with from 450.'),
  })
  expect(await use($, 'read', { tab: 'stub', from: 450 })).toMatchObject({
    result: expect.stringContaining('z'.repeat(17_000)),
  })
  await until(
    () =>
      '/data/transcripts/-repo/5000000-s1-stub/meta.json' in w.files &&
      !(w.files['/data/transcripts/-repo/5000000-s1-stub/meta.json'] ?? '').includes('"total":450'),
  )
  expect(
    JSON.parse(w.files['/data/transcripts/-repo/5000000-s1-stub/meta.json'] ?? '{}'),
  ).toMatchObject({ total: 451, first: 'line 0' })
})

test('a segment too long for one file is written across several, and a tab reopened from them has it whole', async ($, on) => {
  const w = world(on, { batches: [answer('Done.')] })
  await start($)
  const long = 'é'.repeat(1_400_000)
  await type($, `stub ${long}`)
  const ui = await mount($)
  const dir = '/data/transcripts/-repo/5000000-s1-stub'
  await until(() => (w.files[`${dir}/000000-1.json`] ?? '').includes('Done.'))
  expect([(w.files[`${dir}/000000.json`] ?? '').length, `${dir}/000000-2.json` in w.files]).toEqual(
    [1_300_000, false],
  )
  await ui.input({ key: 'prompt', text: '/close' })
  w.later(1000)
  await type($, 'sessions 1')
  expect(await use($, 'read', { tab: 'stub', from: 2 })).toMatchObject({
    result: expect.stringContaining(long),
  })
})

test('a word to a reopened table waits for its seats, so one whose session is gone is told the discussion with it and not after', async ($, on) => {
  const w = world(on, { lost: 'own-other-2', slow: 'other' })
  await start($)
  await type($, 'table stub other Split the module?')
  const ui = await mount($)
  await until(() => posted(w.sent, '/sessions').length === 2)
  w.release()
  await until(() => posted(w.sent, '/prompt').length === 2)
  w.push(answer('Yes.'), w.ids.stub)
  w.push(answer('No.'), w.ids.other)
  await shows(ui, /· discussing/)
  await until(() =>
    (w.files['/data/transcripts/-repo/5000000-s1-table/meta.json'] ?? '').includes('own-other-2'),
  )
  await ui.input({ key: 'prompt', text: '/close' })
  w.later(1000)
  await type($, 'sessions 1')
  // The word is typed while the seat that lost its session is still connecting.
  const typed = ui.input({ key: 'prompt', text: 'And the tests?' })
  await until(() => false, 5)
  w.release()
  await typed
  await until(() => posted(w.sent, `/${w.ids.other}/prompt`).length > 0)
  const told = posted(w.sent, `/${w.ids.other}/prompt`) as { text: string }[]
  expect([
    told.length,
    told[0]?.text.includes('Split the module?'),
    told[0]?.text.includes('And the tests?'),
  ]).toEqual([1, true, true])
})

test('a tab nothing was asked in is listed as that, and no model is asked to name it', async ($, on) => {
  const w = world(on, { title: 'Untitled session' })
  await start($)
  await type($, 'stub')
  const ui = await mount($)
  await shows(ui, /connected/)
  await ui.input({ key: 'prompt', text: '/close' })
  expect(await type($, 'sessions')).toMatchObject({
    text: 'Earlier sessions in this folder:\n1. (nothing asked) · stub · 1 min ago · own-stub\n/acp sessions and a number reopens one.',
  })
  expect(w.named).toEqual([])
})

test('a seat’s place is journalled though nothing was said as it moved, and a word to a table closed while its seats were waited for is refused', async ($, on) => {
  const w = world(on, { slow: 'other' })
  await start($)
  await type($, 'table stub other Split the module?')
  const ui = await mount($)
  await until(() => posted(w.sent, '/sessions').length === 2)
  w.release()
  await until(() => posted(w.sent, '/prompt').length === 2)
  w.push(answer('Yes.'), w.ids.stub)
  w.push(answer('PASS'), w.ids.other)
  // The seat that passed is then shown the other's answer and passes again: no entry, but its place moved.
  await until(() => posted(w.sent, `/${w.ids.other}/prompt`).length === 2)
  w.push(answer('PASS'), w.ids.other)
  const META = '/data/transcripts/-repo/5000000-s1-table/meta.json'
  await until(() => JSON.parse(w.files[META] ?? '{}').seen?.other === 2)
  expect(JSON.parse(w.files[META] ?? '{}').seen).toEqual({ stub: 1, other: 2 })
  await ui.input({ key: 'prompt', text: '/close' })
  w.later(1000)
  await type($, 'sessions 1')
  // Claude's word waits on the seats, and the table is closed before they have connected.
  const sent = tell($, 'table', 'And the tests?')
  await until(() => false, 5)
  const closing = ui.input({ key: 'prompt', text: '/close' })
  await until(() => false, 5)
  w.release()
  await closing
  expect(await sent).toMatchObject({ deny: 'table was closed' })
})
