import { expect, test } from 'claude-code/testing'
import { forgotten, put, seated, stopped } from '../hooks/table'
import {
  NONE,
  added,
  blocksOf,
  kept,
  quietOf,
  quoted,
  statusOf,
  turned,
  without,
} from '../hooks/view'
import { asked, hintOf, suggestionsOf } from '../hooks/box'
import { heard } from '../hooks/vote'
import { FENCED, OPENED, QUIET, SEATS, TABLE, hears, note, said, tableOf } from './fixtures'
import type { Heard } from './fixtures'

const RULE = `\n\n${FENCED}\n\nYou chair this table. Close it with the verdict tool: propose the conclusion for the seats to vote on. To have one open point settled first, send it to the table, twice at most.`

test('a roundtable is one tab with a seat for each agent named, which the strip, the keys and /tab leave out', () => {
  const tabs = seated(added(NONE, 'agy', true), ['agy', 'codex', 'agy'])
  expect([Object.keys(tabs.views), tabs.shown]).toEqual([['agy', 'table', ...SEATS], 'table'])
  expect(tabs.views['table/agy-2']).toMatchObject({ agent: 'agy', seatOf: 'table' })
  expect(statusOf(tabs.views.table!)).toBe('roundtable of agy, codex, agy-2')
  expect(turned(tabs, 1).shown).toBe('agy')
  expect(turned(turned(tabs, 1), 1).shown).toBe('table')
  expect(suggestionsOf(asked(tabs, 'tab')).map(row => row.label)).toEqual(['agy', 'table'])
  expect(Object.keys(seated(tabs, ['codex', 'agy']).views).slice(-3)).toEqual([
    'table 2',
    'table 2/codex',
    'table 2/agy',
  ])
  // Seated by Claude while the person types in another tab, it does not take the show; closing it
  // closes its seats.
  expect(seated(tabs, ['codex', 'agy'], false).shown).toBe('table')
  expect([Object.keys(without(tabs, 'table').views), without(tabs, 'table').shown]).toEqual([
    ['agy'],
    'agy',
  ])
})

test('a question is put to every seat at once, each told who else is there, that it is a discussion only, and how to address one of them', () => {
  expect(TABLE.tabs.views.table).toMatchObject({
    isRunning: true,
    entries: [{ kind: 'you', text: 'Split the module?' }],
    table: { busy: SEATS, isOpening: true, turns: 0 },
  })
  expect(Object.keys(TABLE.prompts)).toEqual(SEATS)
  expect(TABLE.prompts['table/codex']).toBe(
    'You are codex at a roundtable with agy and agy-2. This is a discussion only: read what you need, but change no file and run nothing that changes anything. Answer on your own first; you will then be shown the others’ answers and the table discusses. To address one of them, begin a line with @ and their name, as @agy.\n\nSplit the module?',
  )
  expect(statusOf(TABLE.tabs.views.table!)).toBe(
    'roundtable of agy, codex, agy-2 · opening answers',
  )
  expect(hintOf(TABLE.tabs, false)).toBe('waiting on agy, codex, agy-2 · /cancel stops it')
  expect(suggestionsOf({ ...TABLE.tabs, draft: '/' }).map(row => row.label)).toEqual([
    '/cancel',
    '/tab',
    '/files',
    '/full',
    '/close',
  ])
})

test('the opening answers are kept apart until all are in, then every seat is shown the others’ at once', () => {
  const one = heard(TABLE.tabs, 'table/codex', said('Yes, split it.'))
  expect([one.prompts, tableOf(one.tabs)?.busy]).toEqual([{}, ['table/agy', 'table/agy-2']])
  expect(Object.keys(OPENED.prompts ?? {})).toEqual(SEATS)
  expect(OPENED.relay).toBeUndefined()
  expect(OPENED.prompts?.['table/codex']).toBe(
    `New at the roundtable since you last spoke:\n\n## agy\n\n\`\`\`\nNo.\n\`\`\`\n\n## agy-2\n\n\`\`\`\nLater.\n\`\`\`\n\n${FENCED}\n\nReply only if you have something that changes the outcome: a disagreement and why, a correction, a point nobody has made, or an answer to a question put to the table. With nothing of that kind, reply with the single word PASS. Keep it short, four sentences at most, unless the question asked for more. To address someone, begin a line with @ and their name.`,
  )
  expect(statusOf(OPENED.tabs.views.table!)).toBe('roundtable of agy, codex, agy-2 · discussing')
  expect(
    blocksOf(OPENED.tabs.views.table!).map(block => [
      block.who,
      block.name,
      block.entries.map(entry => entry.text),
    ]),
  ).toEqual([
    ['you', undefined, ['Split the module?']],
    ['agent', 'codex', ['Yes, split it.']],
    ['agent', 'agy', ['No.']],
    ['agent', 'agy-2', ['Later.']],
  ])
})

test('a seat with nothing to add passes unseen, a reply goes at once to whoever is free, and the table goes quiet when all have passed', () => {
  const passed = hears(OPENED.tabs, ['agy', 'PASS'])
  expect([passed.prompts, passed.tabs.views.table?.entries.length]).toEqual([{}, 4])
  // agy is free and is shown the reply now; agy-2, mid-answer, is shown it when it has finished.
  const replied = hears(passed.tabs, ['codex', 'I disagree with agy.'])
  expect([Object.keys(replied.prompts ?? {}), tableOf(replied.tabs)?.turns]).toEqual([
    ['table/agy'],
    1,
  ])
  const later = hears(replied.tabs, ['agy-2', ' pass. '])
  expect(Object.keys(later.prompts ?? {})).toEqual(['table/agy-2'])
  expect(later.prompts?.['table/agy-2']).toContain('## codex\n\n```\nI disagree with agy.\n```')
  const quiet = hears(later.tabs, ['agy', 'PASS'], ['agy-2', 'PASS'])
  expect(quiet.tabs.views.table).toMatchObject({ isRunning: false, table: { busy: [] } })
  expect(statusOf(quiet.tabs.views.table!)).toBe(
    'roundtable of agy, codex, agy-2 · awaiting verdict',
  )
  expect(quiet.relay).toBe(
    `The roundtable table went quiet on:\n\nSplit the module?\n\n${quoted('codex', 'Yes, split it.')}\n\n${quoted('agy', 'No.')}\n\n${quoted('agy-2', 'Later.')}\n\n${quoted('codex', 'I disagree with agy.')}${RULE}`,
  )
})

test('a seat tags another with @ and its name: the one tagged is told to answer, and the tab shows who was addressed', () => {
  const asked = hears(
    OPENED.tabs,
    ['agy', 'PASS'],
    ['agy-2', 'PASS'],
    ['codex', 'Not convinced.\n@agy-2 why later? (cc someone@agy.dev, @nobody)'],
  )
  expect(asked.tabs.views.table?.entries.at(-1)).toMatchObject({ from: 'codex', to: ['agy-2'] })
  expect(asked.prompts?.['table/agy-2']).toContain('codex addressed you: answer what was asked.')
  expect(asked.prompts?.['table/agy']).toContain('reply with the single word PASS')
  expect(blocksOf(asked.tabs.views.table!).at(-1)).toMatchObject({ name: 'codex', to: ['agy-2'] })
  // Several at once, each by name, or the whole table with @all.
  const both = hears(
    OPENED.tabs,
    ['agy', 'PASS'],
    ['agy-2', 'PASS'],
    ['codex', '@agy and @agy-2: which of you owns it?'],
  )
  expect(both.tabs.views.table?.entries.at(-1)).toMatchObject({ to: ['agy', 'agy-2'] })
  expect(
    Object.values(both.prompts ?? {}).every(prompt => prompt.includes('codex addressed you')),
  ).toBe(true)
  const all = hears(
    OPENED.tabs,
    ['codex', 'PASS'],
    ['agy-2', 'PASS'],
    ['agy', '@all one objection each, please.'],
  )
  expect(all.tabs.views.table?.entries.at(-1)).toMatchObject({ to: ['codex', 'agy-2'] })
  expect(all.prompts?.['table/codex']).toContain('agy addressed you')
})

test('a word from the person or Claude goes to every seat, mid-discussion to those free, and each is to answer it unless it tags another', () => {
  const again = put(QUIET.tabs, 'table', 'And the tests?', 'you')
  expect(Object.keys(again.prompts)).toEqual(SEATS)
  expect(again.prompts['table/agy']).toContain(
    `${quoted('The person', 'And the tests?')}\n\n${FENCED}\n\nThe person addressed you: answer what was asked. Keep it short`,
  )
  expect(again.tabs.views.table).toMatchObject({ isRunning: true, table: { turns: 0 } })
  const mid = put(
    hears(OPENED.tabs, ['agy', 'PASS']).tabs,
    'table',
    '@codex which module?',
    'claude',
  )
  expect(Object.keys(mid.prompts)).toEqual(['table/agy'])
  expect(mid.prompts['table/agy']).toContain(
    `${quoted('Claude, who chairs the table', '@codex which module?')}\n\n${FENCED}\n\nReply only if`,
  )
})

test('a table that will not go quiet stops at four messages a seat, and says so', () => {
  let last: Heard = hears(
    put(seated(NONE, ['agy', 'codex']), 'table', 'Tabs or spaces?', 'you').tabs,
    ['agy', 'Tabs.'],
    ['codex', 'Spaces.'],
  )
  let turns = 0
  for (; Object.keys(last.prompts ?? {}).length && turns < 40; turns++)
    for (const seat of Object.keys(last.prompts ?? {}))
      last = heard(last.tabs, seat, said(`No, ${turns}.`))
  expect([tableOf(last.tabs)?.turns, last.tabs.views.table?.isRunning]).toEqual([8, false])
  expect(last.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'the table stopped at its limit of 8 messages; a word from you starts it again',
  })
  expect(last.relay).toContain('went quiet on:\n\nTabs or spaces?')
})

test('a seat that fails or whose session closed leaves the table, and the rest go on', () => {
  const failed = heard(TABLE.tabs, 'table/codex', { error: 'quota spent' })
  expect(failed.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'codex failed and left the table: quota spent',
  })
  const left = heard(failed.tabs, 'table/agy-2', 'closed')
  expect(left.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'agy-2 left the table',
  })
  expect(tableOf(left.tabs)).toMatchObject({ seats: ['table/agy'], busy: ['table/agy'] })
  // Alone, there is nobody to show its answer to: the table goes quiet with what it has.
  const alone = heard(left.tabs, 'table/agy', said('Only me.'))
  expect([alone.prompts, alone.tabs.views.table?.isRunning]).toEqual([{}, false])
  expect(alone.relay).toBe(
    `The roundtable table went quiet on:\n\nSplit the module?\n\ncodex failed and left the table: quota spent\n\nagy-2 left the table\n\n${quoted('agy', 'Only me.')}${RULE}`,
  )
})

test('an agent that cannot be seated leaves a table that has been asked nothing yet', () => {
  const idle = seated(added(NONE, 'agy', true), ['agy', 'codex'])
  const left = heard(idle, 'table/codex', {
    error: 'codex has no read-only or plan mode to hold it to a discussion',
  })
  expect(left.tabs.views.table).toMatchObject({ isRunning: false, table: { seats: ['table/agy'] } })
  expect(left.tabs.views.table?.entries).toEqual([
    {
      kind: 'note',
      text: 'codex failed and left the table: codex has no read-only or plan mode to hold it to a discussion',
    },
  ])
  expect([left.prompts, left.relay]).toEqual([{}, undefined])
  // One whose session only closed while nothing was asked keeps its seat: the next question
  // connects it afresh.
  expect(heard(idle, 'table/codex', 'closed').tabs).toBe(idle)
  // Told of the same failure twice, as when a question finds the seat still connecting, the table
  // notes it once.
  expect(heard(left.tabs, 'table/codex', { error: 'again' }).tabs).toBe(left.tabs)
  // The seat left alone is told so, and given nobody to address.
  expect(put(left.tabs, 'table', 'Split the module?', 'you').prompts['table/agy']).toBe(
    'You are agy, the one seat left at a roundtable: the others could not be seated. This is a discussion only: read what you need, but change no file and run nothing that changes anything.\n\nSplit the module?',
  )
})

test('a table every seat has left takes no question, since nobody is there to answer it', () => {
  let empty = seated(added(NONE, 'agy', true), ['agy', 'codex'])
  for (const seat of ['table/agy', 'table/codex'])
    empty = heard(empty, seat, { error: 'not installed' }).tabs
  const asked = put(empty, 'table', 'Anyone?', 'you')
  expect([asked.error, asked.prompts, asked.tabs]).toEqual([
    'table has no seat left to ask: close it and seat another.',
    {},
    empty,
  ])
})

test('a table called off deals no further turn, and a turn cut short says so under its seat', () => {
  let last: Heard = { tabs: stopped(TABLE.tabs, 'table') }
  for (const seat of SEATS) last = heard(last.tabs, seat, { said: 'Half', stopReason: 'cancelled' })
  expect(last.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'agent',
    from: 'agy-2',
    text: 'Half\n\n(turn ended: cancelled)',
  })
  expect([last.prompts, last.tabs.views.table?.isRunning]).toEqual([{}, false])
  expect(last.relay).toContain('went quiet on')
})

test('a seat is held to its agent’s read-only mode, else its plan mode, and an agent with neither has none to be held to', () => {
  const modes = (...values: string[]) => ({
    mode: { current: values[0]!, options: values.map(value => ({ value, name: value })) },
    model: null,
    effort: null,
  })
  expect(quietOf(modes('agent', 'read-only', 'plan'))).toBe('read-only')
  expect(quietOf(modes('default', 'auto', 'plan'))).toBe('plan')
  expect(quietOf(modes('plan', 'auto'))).toBe('plan')
  expect(quietOf(modes('default', 'auto'))).toBeUndefined()
  expect(quietOf({ mode: null, model: null, effort: null })).toBeUndefined()
})

test('a table past what it keeps moves each seat’s place with it, so none misses what was said next', () => {
  const view = OPENED.tabs.views.table!
  const long = {
    ...view,
    entries: [...Array.from({ length: 6 }, () => note('filler')), ...view.entries],
  }
  const table = { ...view.table!, seen: { 'table/agy': 10, 'table/codex': 8, 'table/agy-2': 2 } }
  const trimmed = kept({ ...long, table }, 6)
  expect(trimmed.entries).toHaveLength(6)
  expect(trimmed.table?.seen).toEqual({ 'table/agy': 6, 'table/codex': 4, 'table/agy-2': 0 })
  expect(kept(view, 200)).toBe(view)
})

test('a seat shown its own words again is not told that it addressed itself', () => {
  const asked = hears(
    TABLE.tabs,
    ['codex', '@all Which case should we test?'],
    ['agy', 'No.'],
    ['agy-2', 'Later.'],
  )
  const quiet = hears(asked.tabs, ['agy', 'PASS'], ['codex', 'PASS'], ['agy-2', 'PASS']).tabs
  // Its agent has lost its session, so it is shown everything, its own question among it.
  const lost = {
    ...quiet,
    views: { ...quiet.views, table: forgotten(quiet.views.table!, 'table/codex') },
  }
  const mine = put(lost, 'table', '@agy Any update?', 'you').prompts['table/codex'] ?? ''
  // The first question was put to every seat, so the person did address it; it did not address itself.
  expect([
    mine.includes('Which case should we test?'),
    /codex[^.]*addressed you/.test(mine),
  ]).toEqual([true, false])
})
