import type { Entry, Table, Tabs, View } from '../types'
import { FENCED, isWord, labelOf, note, quoted } from './view'
import type { Outcome } from './view'
import { isPass, limitsOf, moved, newsOf, revising, shown, taggedIn } from './table'

/** The table after a seat's turn ended: what it said under its name, unless it passed, and whoever
 * that leaves with something new dealt a turn. A seat that failed or closed leaves. */
export function heard(
  tabs: Tabs,
  seat: string,
  outcome: Outcome,
): { tabs: Tabs; prompts?: Record<string, string>; relay?: string } {
  const name = tabs.views[seat]?.seatOf ?? ''
  const view = tabs.views[name]
  const said = typeof outcome === 'object' && 'said' in outcome ? outcome : undefined
  // A seat that could not be seated leaves whether or not anything was asked of it; any other word
  // from one not answering ends no turn.
  if (
    !view?.table ||
    !view.table.seats.includes(seat) ||
    (!view.table.busy.includes(seat) && (said || outcome === 'closed'))
  )
    return { tabs }
  const label = labelOf(seat)
  if (view.table.votes && said) return counted(tabs, name, view, view.table, seat, said.said)
  const cut = said && said.stopReason !== 'end_turn' ? `(turn ended: ${said.stopReason})` : ''
  const text = said ? [isPass(said.said) ? '' : said.said, cut].filter(Boolean).join('\n\n') : ''
  const to = taggedIn(
    text,
    view.table.seats.map(labelOf).filter(one => one !== label),
  )
  const entry: Entry | undefined =
    outcome === 'closed'
      ? note(`${label} left the table`)
      : !said
        ? note(`${label} failed and left the table: ${(outcome as { error: string }).error}`)
        : text
          ? { kind: 'agent', from: label, text, ...(to.length ? { to } : {}) }
          : undefined
  const table: Table = {
    ...view.table,
    seats: view.table.seats.filter(one => said || one !== seat),
    busy: view.table.busy.filter(one => one !== seat),
    turns: view.table.turns + (text && !view.table.isOpening ? 1 : 0),
  }
  const now = { ...view, entries: entry ? [...view.entries, entry] : view.entries }
  // A seat that leaves mid-vote casts none.
  return table.votes ? counted(tabs, name, now, table) : moved(tabs, name, now, table)
}

/** Claude's conclusion put to the seats of a quiet table, each asked to vote on it; refused while
 * they talk, before anything was asked, and after two were voted down. */
export function proposed(
  tabs: Tabs,
  name: string,
  text: string,
): { tabs: Tabs; prompts: Record<string, string>; error?: string } {
  const view = tabs.views[name]
  const refused = (error: string) => ({ tabs, prompts: {}, error })
  if (!view?.table) return refused(`${name} is not a roundtable.`)
  if (view.isRunning)
    return refused(`${name} is still talking: wait for it to go quiet, or /cancel it.`)
  if (!view.entries.some(isWord)) return refused(`${name} has been asked nothing yet.`)
  if (view.table.end?.how === 'settled')
    return refused(`${name} is settled: a word to it opens it again.`)
  const { conclusions } = limitsOf(view.table)
  if (view.table.tries >= conclusions) {
    const count = ['no', 'one', 'two', 'three'][conclusions] ?? String(conclusions)
    return refused(
      `${name} has voted down ${count} conclusion${conclusions === 1 ? '' : 's'}: it is split, and the person decides.`,
    )
  }
  if (view.table.seats.length === 0) return refused(`${name} has no seat left to vote.`)
  const entries: Entry[] = [
    ...view.entries,
    { kind: 'claude', text: `Proposed conclusion:\n\n${text}` },
  ]
  const { end, was, ...open } = view.table
  const { seats } = open
  // A new ballot is not the discussion that was called off before it.
  const table: Table = {
    ...open,
    isOff: false,
    busy: seats,
    tries: open.tries + 1,
    votes: {},
    seen: Object.fromEntries(seats.map(seat => [seat, entries.length])),
  }
  const ballot = `Claude, who chairs the table, proposes this conclusion:\n\n${text}\n\nVote on it. Begin your reply with the single word AGREE or DISAGREE, then say why in one sentence.`
  // A seat votes on what it has been shown: one cut off at the table's limit, or whose agent lost
  // its session, is shown the rest first.
  const unseen = (seat: string) => newsOf(view, open, seat)
  const prompts = Object.fromEntries(
    seats.map(seat => [seat, unseen(seat).length ? `${shown(unseen(seat))}\n\n${ballot}` : ballot]),
  )
  return {
    tabs: {
      ...tabs,
      views: { ...tabs.views, [name]: { ...view, entries, isRunning: true, table } },
    },
    prompts,
  }
}

// What Claude is told to do with each way a vote ends. Any dissent is checked before it is acted
// on: a seat can be right alone.
const CHECK =
  'Check each objection against the code or the source yourself, report what you found to the table with send, and then'
const ENDINGS = {
  settled: `It is settled, with dissent. ${CHECK} say the result to the person.`,
  'voted down': `It was voted down. ${CHECK}`,
  split: `It is split. ${CHECK} put your conclusion, the tally and each objection to the person, who decides.`,
}

type Counted = { tabs: Tabs; prompts: Record<string, string>; relay?: string }

/** How a reply votes: read from the first line that says it, since a seat may say what it is about
 * to check before it votes. */
function voteOf(reply: string): boolean | null {
  const said = reply.split('\n').find(line => /^\W*(dis)?agree\b/i.test(line)) ?? ''
  return /^\W*agree\b/i.test(said) ? true : said ? false : null
}

/** A vote cut short, called off with its try given back: nothing was decided. */
function calledOff(name: string, view: View, entries: Entry[], table: Table): [View, string] {
  const off = {
    ...view,
    isRunning: false,
    entries: [
      ...entries,
      note('the vote was called off before every seat had voted: nothing was decided'),
    ],
    table: { ...table, tries: Math.max(0, table.tries - 1) },
  }
  return [
    off,
    `The roundtable ${name}’s vote was called off before every seat had voted. Nothing was decided, and the conclusion can be put again.`,
  ]
}

/** A vote every seat has cast, as it ended: a majority of the seats settles it, and a second
 * conclusion voted down is a split. */
function tallied(
  name: string,
  view: View,
  entries: Entry[],
  table: Table,
  votes: NonNullable<Table['votes']>,
): [View, string] {
  const cast = table.seats.map(one => votes[one] ?? null)
  const [yes, no, none] = [true, false, null].map(
    kind => cast.filter(one => one === kind).length,
  ) as [number, number, number]
  const isSplit = table.tries >= limitsOf(table).conclusions
  const how: NonNullable<Table['end']>['how'] =
    yes > table.seats.length / 2 ? 'settled' : isSplit ? 'split' : 'voted down'
  const tally = `${yes} agree, ${no} disagree`
  const ballots = entries
    .slice(entries.findLastIndex(isWord) + 1)
    .flatMap(entry => (entry.kind === 'agent' ? [quoted(entry.from ?? '', entry.text)] : []))
  const now = {
    ...view,
    isRunning: false,
    entries: [...entries, note(`${how}: ${tally}${none ? `, ${none} gave no vote` : ''}`)],
    table: { ...table, end: { how, yes, no } },
  }
  const ending =
    how === 'settled' && no + none === 0
      ? 'It is settled: say so to the person.'
      : how === 'voted down'
        ? `${ENDINGS[how]} ${revising(table)} or bring the split to the person.`
        : ENDINGS[how]
  return [
    now,
    `The roundtable ${name} voted on your conclusion: ${tally}. ${ending}\n\n${ballots.join('\n\n')}\n\n${FENCED}`,
  ]
}

/** The vote after a seat cast its reply, or left, and once none is still to vote, how it ended;
 * one cut short is called off. */
function counted(
  tabs: Tabs,
  name: string,
  view: View,
  table: Table,
  seat?: string,
  reply = '',
): Counted {
  const entries: Entry[] = seat
    ? [...view.entries, { kind: 'agent', from: labelOf(seat), text: reply || '(no vote)' }]
    : view.entries
  const votes = { ...table.votes, ...(seat ? { [seat]: voteOf(reply) } : {}) }
  const busy = table.busy.filter(one => one !== seat)
  // A seat that left mid-vote makes it no vote of the table that was asked.
  const isOff = table.isOff || !seat
  const at = (now: View): Tabs => ({ ...tabs, views: { ...tabs.views, [name]: now } })
  if (busy.length)
    return { tabs: at({ ...view, entries, table: { ...table, isOff, busy, votes } }), prompts: {} }
  const { votes: taken, ...rest } = table
  const [now, relay] =
    isOff || table.seats.length === 0
      ? calledOff(name, view, entries, { ...rest, isOff, busy })
      : tallied(name, view, entries, { ...rest, busy }, votes)
  return { tabs: at(now), prompts: {}, relay }
}
