import { heard, proposed } from '../hooks/vote'
import { expect, test } from 'claude-code/testing'
import { forgotten, put, seated, stopped } from '../hooks/table'
import { NONE, quoted, reloaded, statusOf } from '../hooks/view'
import { FENCED, OPENED, QUIET, SEATS, hears, said, tableOf } from './fixtures'
import type { Heard } from './fixtures'
import type { Tabs } from '../types'

const VOTE = proposed(QUIET.tabs, 'table', 'Split it after the release.')

test('a ballot carries what its seat has not yet been shown, ahead of the conclusion', () => {
  // A seat whose agent no longer has its session has seen nothing: its ballot gives it the
  // discussion first.
  const lost = {
    ...QUIET.tabs,
    views: { ...QUIET.tabs.views, table: forgotten(QUIET.tabs.views.table!, 'table/codex') },
  }
  const { prompts } = proposed(lost, 'table', 'Split it after the release.')
  expect(prompts['table/codex']).toMatch(
    /^New at the roundtable since you last spoke:[^]*No\.[^]*Claude, who chairs the table, proposes this conclusion:\n\nSplit it after the release\./,
  )
  expect(prompts['table/agy']).toMatch(/^Claude, who chairs the table, proposes this conclusion:/)
  // It remembers nothing of its own either, so its own words are among them.
  expect(prompts['table/codex']).toContain('Yes, split it.')
})

test('Claude closes a quiet table by putting its conclusion to the seats, who each vote agree or disagree with a reason', () => {
  expect(VOTE.error).toBeUndefined()
  expect(VOTE.tabs.views.table).toMatchObject({
    isRunning: true,
    table: { busy: SEATS, tries: 1, votes: {} },
  })
  expect(VOTE.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'claude',
    text: 'Proposed conclusion:\n\nSplit it after the release.',
  })
  expect(VOTE.prompts['table/codex']).toBe(
    'Claude, who chairs the table, proposes this conclusion:\n\nSplit it after the release.\n\nVote on it. Begin your reply with the single word AGREE or DISAGREE, then say why in one sentence.',
  )
  expect(statusOf(VOTE.tabs.views.table!)).toBe('roundtable of agy, codex, agy-2 · voting')
  // Not while they talk, and not before anything was asked.
  expect(proposed(OPENED.tabs, 'table', 'x').error).toBe(
    'table is still talking: wait for it to go quiet, or /cancel it.',
  )
  expect(proposed(seated(NONE, ['agy', 'codex']), 'table', 'x').error).toBe(
    'table has been asked nothing yet.',
  )
  expect(put(VOTE.tabs, 'table', 'wait', 'you').error).toBe(
    'table is voting: say it once the votes are in.',
  )
})

test('a majority of the seats settles it, with the dissent kept; no majority votes it down, and a second time splits it', () => {
  const won = hears(
    VOTE.tabs,
    ['agy', 'AGREE. It keeps the release safe.'],
    ['codex', 'Disagree: split it now.'],
    ['agy-2', '**AGREE** — fine.'],
  )
  expect(won.tabs.views.table).toMatchObject({
    isRunning: false,
    table: { end: { how: 'settled', yes: 2, no: 1 } },
  })
  expect(won.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'settled: 2 agree, 1 disagree',
  })
  expect(statusOf(won.tabs.views.table!)).toBe('roundtable of agy, codex, agy-2 · settled 2–1')
  expect(won.relay).toBe(
    `The roundtable table voted on your conclusion: 2 agree, 1 disagree. It is settled, with dissent. Check each objection against the code or the source yourself, report what you found to the table with send, and then say the result to the person.\n\n${quoted('agy', 'AGREE. It keeps the release safe.')}\n\n${quoted('codex', 'Disagree: split it now.')}\n\n${quoted('agy-2', '**AGREE** — fine.')}\n\n${FENCED}`,
  )
  // A reply that is neither is no vote, and a tie is no majority.
  const lost = hears(
    VOTE.tabs,
    ['agy', 'AGREE.'],
    ['codex', 'DISAGREE, too late.'],
    ['agy-2', 'Hard to say.'],
  )
  expect(lost.tabs.views.table?.table?.end).toEqual({ how: 'voted down', yes: 1, no: 1 })
  expect(lost.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'voted down: 1 agree, 1 disagree, 1 gave no vote',
  })
  expect(lost.relay).toContain(
    'It was voted down. Check each objection against the code or the source yourself, report what you found to the table with send, and then revise the conclusion once with verdict, or bring the split to the person.',
  )
  const again = proposed(lost.tabs, 'table', 'Split it now.')
  const split = hears(again.tabs, ['agy', 'DISAGREE.'], ['codex', 'AGREE.'], ['agy-2', 'DISAGREE.'])
  expect(statusOf(split.tabs.views.table!)).toBe('roundtable of agy, codex, agy-2 · split 1–2')
  expect(split.relay).toContain(
    'It is split. Check each objection against the code or the source yourself, report what you found to the table with send, and then put your conclusion, the tally and each objection to the person, who decides.',
  )
  expect(proposed(split.tabs, 'table', 'Third time.').error).toBe(
    'table has voted down two conclusions: it is split, and the person decides.',
  )
})

test('Claude may reopen a quiet table on a point twice, and a word from the person starts it afresh', () => {
  const once = put(QUIET.tabs, 'table', 'Still open: before or after the release?', 'claude')
  expect([once.error, tableOf(once.tabs)?.reopened, Object.keys(once.prompts)]).toEqual([
    undefined,
    1,
    SEATS,
  ])
  const twice = put(
    hears(once.tabs, ['agy', 'PASS'], ['codex', 'PASS'], ['agy-2', 'PASS']).tabs,
    'table',
    'And the tests?',
    'claude',
  )
  const third = put(
    hears(twice.tabs, ['agy', 'PASS'], ['codex', 'PASS'], ['agy-2', 'PASS']).tabs,
    'table',
    'One more.',
    'claude',
  )
  expect([tableOf(twice.tabs)?.reopened, third.error]).toEqual([
    2,
    'table has been reopened twice: close it with verdict.',
  ])
  expect(Object.keys(third.prompts)).toEqual([])
  const fresh = put(
    hears(VOTE.tabs, ['agy', 'AGREE'], ['codex', 'AGREE'], ['agy-2', 'AGREE']).tabs,
    'table',
    'A new question.',
    'you',
  )
  expect(tableOf(fresh.tabs)).toMatchObject({ reopened: 0, tries: 0 })
  expect(tableOf(fresh.tabs)?.end).toBeUndefined()
})

test('a vote is read from the first line that says it, a ballot cut short is called off and its attempt given back, and a settled table takes no second', () => {
  const voted = hears(
    VOTE.tabs,
    ['agy', 'I’ll check the plan first.\n\nAGREE\n\nIt holds.'],
    ['codex', 'Let me look.\nDISAGREE: too early.'],
    ['agy-2', 'AGREE'],
  )
  expect(tableOf(voted.tabs)?.end).toEqual({ how: 'settled', yes: 2, no: 1 })
  expect(proposed(voted.tabs, 'table', 'Again.').error).toBe(
    'table is settled: a word to it opens it again.',
  )

  // Called off mid-vote: no tally, and the conclusion can be put again without having used up a
  // try.
  let off: Heard = { tabs: stopped(VOTE.tabs, 'table') }
  for (const seat of SEATS) off = heard(off.tabs, seat, { said: '', stopReason: 'cancelled' })
  expect(tableOf(off.tabs)).toMatchObject({ tries: 0, busy: [] })
  expect([tableOf(off.tabs)?.end, tableOf(off.tabs)?.votes]).toEqual([undefined, undefined])
  expect(off.tabs.views.table?.entries.at(-1)).toEqual({
    kind: 'note',
    text: 'the vote was called off before every seat had voted: nothing was decided',
  })
  expect(off.relay).toBe(
    'The roundtable table’s vote was called off before every seat had voted. Nothing was decided, and the conclusion can be put again.',
  )
  expect(proposed(off.tabs, 'table', 'Split it after the release.').error).toBeUndefined()

  // So is one a seat leaves in the middle of.
  const left = hears(
    heard(VOTE.tabs, 'table/codex', 'closed').tabs,
    ['agy', 'AGREE'],
    ['agy-2', 'AGREE'],
  )
  expect([tableOf(left.tabs)?.end, tableOf(left.tabs)?.tries, left.relay]).toEqual([
    undefined,
    0,
    expect.stringContaining('was called off'),
  ])

  // A reload mid-vote ends the turns it was waiting on: the table is neither left voting nor
  // charged for the vote.
  const again = reloaded(VOTE.tabs.views.table!)
  expect(again).toMatchObject({ isRunning: false, table: { busy: [], tries: 0 } })
  expect(again.table?.votes).toBeUndefined()

  // With every seat gone there is nobody to vote.
  const empty = {
    ...QUIET.tabs,
    views: {
      ...QUIET.tabs.views,
      table: { ...QUIET.tabs.views.table!, table: { ...tableOf(QUIET.tabs)!, seats: [] } },
    },
  }
  expect(proposed(empty, 'table', 'x').error).toBe('table has no seat left to vote.')
})

test('a vote with any dissent tells Claude to check the objection itself and report to the table, and a report nobody answers leaves the table settled', () => {
  const split = hears(
    VOTE.tabs,
    ['agy', 'AGREE'],
    ['codex', 'DISAGREE: split it now.'],
    ['agy-2', 'AGREE'],
  )
  expect(split.relay).toContain(
    'It is settled, with dissent. Check each objection against the code or the source yourself, report what you found to the table with send, and then say the result to the person.',
  )
  const clean = hears(VOTE.tabs, ['agy', 'AGREE'], ['codex', 'AGREE'], ['agy-2', 'AGREE'])
  expect(clean.relay).toContain('It is settled: say so to the person.')

  const reported = put(
    split.tabs,
    'table',
    'Checked: codex is right about the order, and it is taken.',
    'claude',
  )
  const passed = hears(reported.tabs, ['agy', 'PASS'], ['codex', 'PASS'], ['agy-2', 'PASS'])
  expect(tableOf(passed.tabs)?.end).toEqual({ how: 'settled', yes: 2, no: 1 })
  expect(statusOf(passed.tabs.views.table!)).toBe('roundtable of agy, codex, agy-2 · settled 2–1')
  expect(passed.relay).toBe(
    'The roundtable table heard your report and no seat answered it: it stays settled, 2 to 1.',
  )
  // One that is answered is open again, and wants a verdict: what was answered is a new matter, so
  // the conclusions already put do not count against it.
  const answered = hears(
    reported.tabs,
    ['agy', 'PASS'],
    ['codex', 'Then the release note is wrong too.'],
    ['agy-2', 'PASS'],
    ['agy', 'PASS'],
    ['agy-2', 'PASS'],
  )
  expect(tableOf(answered.tabs)?.end).toBeUndefined()
  expect(answered.relay).toContain('You chair this table.')
  // A vote that did not settle stands whatever is said of the report, and still counts: two voted
  // down are a split, however the seats answer.
  const down = hears(
    VOTE.tabs,
    ['agy', 'DISAGREE'],
    ['codex', 'DISAGREE: too early.'],
    ['agy-2', 'AGREE'],
  )
  const argued = hears(
    put(down.tabs, 'table', 'Checked: codex is right.', 'claude').tabs,
    ['agy', 'PASS'],
    ['codex', 'As I said.'],
    ['agy-2', 'PASS'],
    ['agy', 'PASS'],
    ['agy-2', 'PASS'],
  )
  expect([tableOf(argued.tabs)?.tries, tableOf(argued.tabs)?.end]).toEqual([
    1,
    { how: 'voted down', yes: 1, no: 2 },
  ])
  expect(argued.relay).toContain(
    `${quoted('codex', 'As I said.')}\n\n${FENCED}\n\nThe vote stands as it was, voted down 1 to 2: revise the conclusion once with verdict, or bring the split to the person.`,
  )
  const twice = hears(
    proposed(argued.tabs, 'table', 'Split it later.').tabs,
    ['agy', 'DISAGREE'],
    ['codex', 'DISAGREE'],
    ['agy-2', 'AGREE'],
  )
  expect(tableOf(twice.tabs)?.end?.how).toBe('split')
  const second = hears(
    proposed(
      hears(VOTE.tabs, ['agy', 'DISAGREE'], ['codex', 'DISAGREE'], ['agy-2', 'DISAGREE']).tabs,
      'table',
      'Split it now.',
    ).tabs,
    ['agy', 'AGREE'],
    ['codex', 'DISAGREE: not yet.'],
    ['agy-2', 'AGREE'],
  )
  const reopened = hears(
    put(second.tabs, 'table', 'Checked: codex has a point.', 'claude').tabs,
    ['agy', 'PASS'],
    ['codex', 'Then say so.'],
    ['agy-2', 'PASS'],
    ['agy', 'PASS'],
    ['agy-2', 'PASS'],
  )
  expect([
    tableOf(second.tabs)?.tries,
    tableOf(reopened.tabs)?.tries,
    proposed(reopened.tabs, 'table', 'Split it now, with the note.').error,
  ]).toEqual([2, 0, undefined])
})

test('a settled table is opened again by an answer to its report only as often as it may be, then the dissent is the person’s', () => {
  const dissent = (tabs: Tabs) =>
    hears(tabs, ['agy', 'AGREE'], ['codex', 'DISAGREE: not yet.'], ['agy-2', 'AGREE'])
  // Claude reports on the dissent and a seat answers with something new.
  const answered = (tabs: Tabs) =>
    hears(
      put(tabs, 'table', 'Checked: it holds.', 'claude').tabs,
      ['agy', 'PASS'],
      ['codex', 'Then the note is wrong too.'],
      ['agy-2', 'PASS'],
      ['agy', 'PASS'],
      ['agy-2', 'PASS'],
    )
  const once = answered(dissent(VOTE.tabs).tabs)
  expect([tableOf(once.tabs)?.end, tableOf(once.tabs)?.revisited]).toEqual([undefined, 1])
  // Settled again with a dissent, and answered again: it has been opened as often as it may be.
  const again = answered(
    dissent(proposed(once.tabs, 'table', 'Split it, and fix the note.').tabs).tabs,
  )
  expect(tableOf(again.tabs)?.end).toEqual({ how: 'settled', yes: 2, no: 1 })
  expect(again.relay).toContain(
    'The vote stands as it was, settled 2 to 1: it has been opened again as often as it may be, so put what was said, with each objection, to the person, who decides.',
  )
  // The person's word starts it afresh.
  expect(tableOf(put(again.tabs, 'table', 'Go on.', 'you').tabs)?.revisited).toBeUndefined()
})

test('a table keeps the limits it was seated with: its talk, its reopenings, its conclusions and its second looks', () => {
  const limits = { cap: 1, reopenings: 0, conclusions: 1, revisits: 0 }
  const asked = put(
    seated(NONE, ['agy', 'codex'], true, undefined, limits),
    'table',
    'Tabs?',
    'you',
  )
  let last: Heard = hears(asked.tabs, ['agy', 'Tabs.'], ['codex', 'Spaces.'])
  for (let turns = 0; Object.keys(last.prompts ?? {}).length && turns < 10; turns++)
    for (const seat of Object.keys(last.prompts ?? {})) last = heard(last.tabs, seat, said('No.'))
  // One message a seat, and what its chair is told names no reopening it does not have.
  expect(last.tabs.views.table?.entries.at(-1)?.text).toContain('its limit of 2 messages')
  expect(last.relay).not.toContain('send it to the table')
  expect(put(last.tabs, 'table', 'One point.', 'claude').error).toBe(
    'table is not reopened by its chair: close it with verdict.',
  )
  // One conclusion: voted down, it is a split at once.
  const down = hears(
    proposed(last.tabs, 'table', 'Tabs.').tabs,
    ['agy', 'DISAGREE'],
    ['codex', 'DISAGREE'],
  )
  expect(tableOf(down.tabs)?.end?.how).toBe('split')
  expect(proposed(down.tabs, 'table', 'Spaces.').error).toBe(
    'table has voted down one conclusion: it is split, and the person decides.',
  )
})
