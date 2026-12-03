import { expect, test } from 'claude-code/testing'

import {
  askOf,
  lasting,
  listingOf,
  metaOf,
  partsOf,
  revived,
  SEGMENT,
  segmentsOf,
  titleOf,
  totalOf,
} from '../hooks/archive'
import { EMPTY, kept, NONE } from '../hooks/view'
import { put, seated } from '../hooks/table'
import type { Entry, View } from '../types'

const said = (count: number, from = 0): Entry[] =>
  Array.from({ length: count }, (_, at) => ({ kind: 'agent' as const, text: `line ${from + at}` }))
const TAB: View = {
  ...EMPTY,
  agent: 'agy',
  id: '1700-agy',
  startedAt: 1700,
  entries: [
    { kind: 'you', text: 'Fix the parser in src, and say what you changed.' },
    ...said(4, 1),
  ],
}

test('a tab’s journal is written in segments, each whole: only those a change reaches, and never one whose start the tab no longer keeps', () => {
  expect(segmentsOf(TAB, 0)).toEqual([{ index: 0, entries: TAB.entries }])
  const long = kept({ ...TAB, entries: said(260) }, 200)
  expect([long.dropped, totalOf(long), long.entries.length]).toEqual([60, 260, 200])
  // Its first segment was written while it was kept; of what it keeps now, the second and the third
  // are whole.
  expect(
    segmentsOf(long, 0).map(one => [one.index, one.entries.length, one.entries[0]?.text]),
  ).toEqual([
    [1, SEGMENT, 'line 100'],
    [2, 60, 'line 200'],
  ])
  expect(segmentsOf(long, 255).map(one => one.index)).toEqual([2])
  // What it has let go is how it began, which its journal goes on saying.
  expect(
    metaOf(
      'agy',
      { ...long, entries: [{ kind: 'you', text: 'And then?' }, ...long.entries] },
      '/repo',
      9000,
      {},
      metaOf('agy', TAB, '/repo', 8000),
    ).first,
  ).toBe('Fix the parser in src, and say what you changed.')
})

test('a segment’s JSON is written across files of one length, never between the halves of a character, and joins back as it was', () => {
  const json = JSON.stringify([{ kind: 'you', text: 'ab😀cd😀ef' }])
  const parts = partsOf(json, 5)
  expect([
    parts.join('') === json,
    parts.every(part => part.length <= 5 && !/[\ud800-\udbff]$/.test(part)),
    parts.length > 4,
  ]).toEqual([true, true, true])
  // Adding to it changes no part but the last there was.
  const longer = partsOf(
    JSON.stringify([
      { kind: 'you', text: 'ab😀cd😀ef' },
      { kind: 'agent', text: 'more' },
    ]),
    5,
  )
  expect(longer.slice(0, parts.length - 1)).toEqual(parts.slice(0, -1))
  expect(partsOf('[]')).toEqual(['[]'])
})

test('what is kept beside a tab’s entries says what it was, where, how it began and the agent’s own name for its session; and each is listed under its name', () => {
  const meta = metaOf(
    'agy 2',
    { ...TAB, cwd: '/repo/.worktrees/parser', own: '3e2d11dc-c0f1-4a' },
    '/repo',
    9000,
  )
  expect(meta).toEqual({
    id: '1700-agy',
    name: 'agy 2',
    agent: 'agy',
    root: '/repo',
    cwd: '/repo/.worktrees/parser',
    own: '3e2d11dc-c0f1-4a',
    startedAt: 1700,
    updatedAt: 9000,
    total: 5,
    first: 'Fix the parser in src, and say what you changed.',
  })
  const table = put(seated(NONE, ['agy', 'codex']), 'table', 'Split the module?', 'you').tabs
  // A table keeps each seat's agent, and its session's name once it has one.
  const round = metaOf(
    'table',
    { ...table.views.table!, id: '1800-table', startedAt: 1800 },
    '/repo',
    9500,
    { ...table.views, 'table/codex': { ...table.views['table/codex']!, own: 'c0dex-1' } },
  )
  expect(round).toMatchObject({
    agent: 'table',
    seats: { agy: 'agy', codex: 'codex' },
    owns: { codex: 'c0dex-1' },
    first: 'Split the module?',
  })
  // And how far its chair has gone with it, which a reopening must not give back.
  const spent = {
    ...table.views.table!,
    table: { ...table.views.table!.table!, tries: 2, reopened: 1 },
  }
  expect(metaOf('table', spent, '/repo', 9500)).toMatchObject({ tries: 2, reopened: 1 })
  // The vote is kept as it would stand had the table gone quiet then: a ballot cut short gives its
  // try back, and a ruling a report is out on is still the ruling.
  const voting = {
    ...spent,
    table: { ...spent.table!, votes: {}, was: { how: 'voted down' as const, yes: 0, no: 2 } },
  }
  expect(metaOf('table', voting, '/repo', 9500)).toMatchObject({
    tries: 1,
    end: { how: 'voted down', yes: 0, no: 2 },
  })
  // But a settled one a seat has already answered the report on is a new matter.
  const answered = {
    ...spent,
    entries: [...spent.entries, { kind: 'agent' as const, text: 'One more thing.', from: 'agy' }],
    table: { ...spent.table!, was: { how: 'settled' as const, yes: 2, no: 0 } },
  }
  expect([
    metaOf('table', answered, '/repo', 9500).end,
    metaOf('table', answered, '/repo', 9500).tries,
  ]).toEqual([undefined, undefined])
  // And how far each seat had been shown, counted from the journal's start.
  const shown = {
    ...spent,
    dropped: 100,
    table: { ...spent.table!, seen: { 'table/agy': 30, 'table/codex': 0 } },
  }
  expect(metaOf('table', shown, '/repo', 9500).seen).toEqual({ agy: 130, codex: 0 })
  const HOUR = 3_600_000
  // One nobody has named yet goes by how it began; an agent's session by the start of its own name
  // too.
  expect(
    listingOf(
      [meta, { ...round, title: 'Module split', updatedAt: 9000 - 3 * HOUR }],
      9000 + 5 * 60_000,
    ),
  ).toBe(
    '1. Fix the parser in src, and say what you changed. · agy in parser · 5 min ago · 3e2d11dc\n2. Module split · roundtable of agy, codex · 3 h ago',
  )
  // What a model is asked to name it from is how it began, and its answer is taken as one short
  // line.
  expect(askOf(TAB.entries)).toContain('Fix the parser in src, and say what you changed.\n\nline 1')
  expect([titleOf('"Parser fix review."\nBecause it fixes the parser'), titleOf('  ')]).toEqual([
    'Parser fix review',
    '',
  ])
  expect(listingOf([], 0)).toBe('')
})

test('a tab drawn again from its journal has what was said, a journal of its own that continues the first, and its agent’s session to ask for where one was kept', () => {
  const meta = metaOf('agy', TAB, '/repo', 9000)
  const AS = { id: '9100-agy', startedAt: 9100 }
  const again = revived(
    { ...EMPTY, agent: 'agy' },
    { ...meta, total: 260 },
    said(160, 100),
    100,
    AS,
  )
  expect([
    again.id,
    again.startedAt,
    again.after,
    again.dropped,
    totalOf(again),
    again.isRunning,
  ]).toEqual(['9100-agy', 9100, { id: '1700-agy', total: 260 }, 100, 261, false])
  // The one it continues is listed no more, unless it was added to since.
  const next = metaOf('agy', again, '/repo', 9200)
  expect([
    lasting([{ ...meta, total: 260 }, next]),
    lasting([{ ...meta, total: 262 }, next]).length,
  ]).toEqual([[next], 2])
  expect(again.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'reopened from its journal: the agent starts afresh, and remembers none of this',
  })
  const known = revived({ ...EMPTY, agent: 'agy' }, { ...meta, own: '3e2d11dc' }, said(2), 0, AS)
  expect([known.own, known.entries.at(-1)?.text]).toEqual([
    '3e2d11dc',
    'reopened from its journal: its agent is asked for the session it had',
  ])
  // A table comes back ruled as it was, with nothing waiting to be shown to a seat.
  const seats = seated(NONE, ['agy', 'codex'])
  const ROUND = {
    ...meta,
    agent: 'table',
    seats: { agy: 'agy', codex: 'codex' },
    owns: { agy: 'a1' },
    end: { how: 'split' as const, yes: 1, no: 1 },
    tries: 2,
    reopened: 1,
    total: 3,
  }
  const round = revived(seats.views.table!, ROUND, said(3), 0, AS)
  // A seat with a session to take up has seen it all where the journal does not say; one with none
  // has seen nothing, and is dealt the discussion.
  expect(round.table).toMatchObject({
    seats: ['table/agy', 'table/codex'],
    seen: { 'table/agy': 4, 'table/codex': 0 },
    end: { how: 'split', yes: 1, no: 1 },
    tries: 2,
    reopened: 1,
  })
  // It comes back called off, as a reload leaves one: nothing is dealt until a word starts it.
  expect(round.table?.isOff).toBe(true)
  // It keeps the limits it was first seated with, whatever the settings are when it is reopened.
  const OWN = { cap: 1, reopenings: 0, conclusions: 1, revisits: 0 }
  const kept = metaOf(
    'table',
    { ...seats.views.table!, table: { ...seats.views.table!.table!, limits: OWN } },
    '/repo',
    9500,
  )
  const NOW = { cap: 4, reopenings: 2, conclusions: 2, revisits: 1 }
  const reseated = seated(NONE, ['agy', 'codex'], true, undefined, NOW).views.table!
  expect([
    kept.limits,
    revived(reseated, { ...ROUND, limits: OWN }, said(3), 0, AS).table?.limits,
  ]).toEqual([OWN, OWN])
  // What the journal says a seat had seen is counted from its start, and the view may begin later.
  const late = revived(
    seats.views.table!,
    { ...ROUND, seen: { agy: 130 }, total: 260 },
    said(160, 100),
    100,
    AS,
  )
  expect(late.table?.seen['table/agy']).toBe(30)
})
