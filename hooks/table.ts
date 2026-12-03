import type { Entry, Limits, Table, Tabs, View } from '../types'
import { EMPTY, FENCED, READ, freeOf, isWord, labelOf, listed, note, quoted, showing } from './view'

// A table's limits where it was seated with none. A discussion stops at four messages a seat,
// since two seats can answer each other without end; its chair reopens it twice, puts two
// conclusions to a vote, and a settled vote is opened again by an answer to its report once.
export const LIMITS: Limits = { cap: 4, reopenings: 2, conclusions: 2, revisits: 1 }
export const limitsOf = (table: Pick<Table, 'limits'>): Limits => ({ ...LIMITS, ...table.limits })
/** A count as it is said of something done: once, twice, three times. */
export const timesOf = (count: number) => ['never', 'once', 'twice'][count] ?? `${count} times`
export const isPass = (text: string) => /^\W*pass\W*$/i.test(text)
/** The seats a message tags: each whose name follows an @ that begins a word, so an address or
 * another name tags nobody, and all of them for @all. */
export function taggedIn(text: string, labels: string[]): string[] {
  const has = (name: string) =>
    new RegExp(`(?<![\\w.])@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(
      text,
    )
  return has('all') ? labels : labels.filter(has)
}
// Who a seat is told said a line that is not a seat's.
const CHAIR = { you: 'The person', claude: 'Claude, who chairs the table' }
const speakerOf = (entry: Entry) =>
  entry.kind === 'you' || entry.kind === 'claude' ? CHAIR[entry.kind] : (entry.from ?? '')

/** What a seat has not yet been shown of its table: the person's and the chair's words and the
 * other seats'. */
export const newsOf = (view: View, table: Pick<Table, 'seen'>, seat: string) =>
  view.entries.slice(table.seen[seat] ?? 0).filter(
    // A seat shown nothing remembers nothing of its own either.
    entry =>
      isWord(entry) ||
      (entry.kind === 'agent' && (entry.from !== labelOf(seat) || !table.seen[seat])),
  )
/** How a seat is shown it. */
export const shown = (news: Entry[]) =>
  `New at the roundtable since you last spoke:\n\n${news.map(entry => quoted(speakerOf(entry), entry.text)).join('\n\n')}\n\n${FENCED}`

/** What a seat is asked on its turn in the discussion: what it has not been shown, and to answer
 * whoever addressed it, else to pass with nothing to add. */
function replyTo(news: Entry[], label: string, labels: string[]): string {
  // A word from the person or the chair that tags nobody is to every seat.
  // Its own words, shown to a seat that remembers none of them, address others and never itself.
  const isToMe = (entry: Entry) =>
    (isWord(entry) && !taggedIn(entry.text, labels).length) ||
    (entry.from !== label && taggedIn(entry.text, labels).includes(label))
  const askers = [...new Set(news.filter(isToMe).map(speakerOf))]
  const asked = askers.length
    ? `${listed(askers)} addressed you: answer what was asked.`
    : 'Reply only if you have something that changes the outcome: a disagreement and why, a correction, a point nobody has made, or an answer to a question put to the table. With nothing of that kind, reply with the single word PASS.'
  return `${shown(news)}\n\n${asked} Keep it short, four sentences at most, unless the question asked for more. To address someone, begin a line with @ and their name.`
}

/** What was last asked of a table and what was said since, as whole messages, the oldest left out
 * where it is too long: the body of what the main session is told when one goes quiet. */
function saidOf(name: string, view: View): string {
  const at = view.entries.findLastIndex(isWord)
  const all = view.entries
    .slice(at + 1)
    .flatMap(entry =>
      entry.kind === 'agent'
        ? [quoted(entry.from ?? '', entry.text)]
        : entry.kind === 'note'
          ? [entry.text]
          : [],
    )
  // Never cut inside a message: a cut there could take the name off the words under it.
  let from = 0
  for (let size = all.join('\n\n').length; size > READ && from < all.length - 1; from++)
    size -= (all[from]?.length ?? 0) + 2
  const left = from
    ? `(The first ${from} messages are left out here for length. Read the whole discussion with the read tool: tab "${name}", from 1.)\n\n`
    : ''
  return `${view.entries[at]?.text ?? ''}\n\n${left}${all.slice(from).join('\n\n') || '(nobody answered)'}\n\n${FENCED}`
}

/** What its chair may still do with a table voted down: revise, once where one conclusion is left. */
export function revising(table: Table): string {
  const left = limitsOf(table).conclusions - table.tries
  return `revise the conclusion ${left === 1 ? 'once ' : ''}with verdict,`
}

/** What a table gone quiet asks of its chair, with the reopenings it still has. */
function ruleOf(table: Table): string {
  const left = limitsOf(table).reopenings - table.reopened
  const more =
    left > 0
      ? ` To have one open point settled first, send it to the table, ${timesOf(left)} at most.`
      : ''
  return `You chair this table. Close it with the verdict tool: propose the conclusion for the seats to vote on.${more}`
}
// What is left to Claude after a vote that did not settle, whatever was said of its report on it.
const NEXT = {
  settled:
    'it has been opened again as often as it may be, so put what was said, with each objection, to the person, who decides.',
  'voted down': 'or bring the split to the person.',
  split: 'put your conclusion, the tally and each objection to the person, who decides.',
}

/** The table with a seat that no longer has the session it had: it has seen nothing, so its next
 * turn tells it the discussion again. */
export function forgotten(view: View, seat: string): View {
  if (!view.table) return view
  return {
    ...view,
    entries: [
      ...view.entries,
      note(`${labelOf(seat)} no longer has the session it had: it is told the discussion again`),
    ],
    table: { ...view.table, seen: { ...view.table.seen, [seat]: 0 } },
  }
}

/** How a table's vote stands with nobody answering: the ruling a report was out on stands, unless
 * it was settled and a seat has answered, which opens a new matter with its tries back; and a
 * ballot cut short gives its try back. The journal keeps a table by this rule too. */
export function ruled(
  table: Table,
  entries: Entry[],
): { end?: Table['end']; tries: number; revisited: number; isAnswered: boolean } {
  const isAnswered = entries
    .slice(entries.findLastIndex(isWord) + 1)
    .some(entry => entry.kind === 'agent')
  const revisited = table.revisited ?? 0
  // Opened again only as often as the table may be: past that the dissent is the person's.
  const isOpened =
    table.was?.how === 'settled' && isAnswered && revisited < limitsOf(table).revisits
  const end = table.end ?? (isOpened ? undefined : table.was)
  return {
    ...(end ? { end } : {}),
    tries: isOpened ? 0 : table.votes ? Math.max(0, table.tries - 1) : table.tries,
    revisited: revisited + Number(isOpened),
    isAnswered,
  }
}

/** Every free seat with something it has not been shown, dealt a turn unless the table is spent:
 * their prompts, the table after, its limit, and whether a seat was left with something unseen. */
function dealing(view: View, table: Table) {
  const labels = table.seats.map(labelOf)
  // The opening answers are kept apart: nobody is shown one until all are in.
  const isOpening = table.isOpening && table.busy.length > 0
  const limit = limitsOf(table).cap * table.seats.length
  const news = (seat: string) => newsOf(view, table, seat)
  const isFree = (seat: string) => !table.busy.includes(seat) && news(seat).length > 0
  const due = isOpening ? [] : table.seats.filter(isFree)
  const isSpent = table.isOff || table.turns >= limit
  const prompts = Object.fromEntries(
    (isSpent ? [] : due).map(seat => [seat, replyTo(news(seat), labelOf(seat), labels)]),
  )
  const dealt = Object.keys(prompts)
  const next: Table = {
    ...table,
    isOpening,
    busy: [...table.busy, ...dealt],
    seen: { ...table.seen, ...Object.fromEntries(dealt.map(seat => [seat, view.entries.length])) },
  }
  return { prompts, next, limit, isLeft: due.length > 0 }
}

/** What the main session is told of a table gone quiet: what was said for it to rule on, or how
 * a report on a vote that stands was taken. */
function toldOf(name: string, now: View, stays: Table['end'], isAnswered: boolean): string {
  if (!stays || !now.table)
    return `The roundtable ${name} went quiet on:\n\n${saidOf(name, now)}\n\n${now.table ? ruleOf(now.table) : ''}`
  const stood = `${stays.how} ${stays.yes} to ${stays.no}`
  if (!isAnswered)
    return `The roundtable ${name} heard your report and no seat answered it: it stays ${stays.how}, ${stays.yes} to ${stays.no}.`
  return `The roundtable ${name} answered your report:\n\n${saidOf(name, now)}\n\nThe vote stands as it was, ${stood}: ${stays.how === 'voted down' ? `${revising(now.table)} ` : ''}${NEXT[stays.how]}`
}

/** The table moved on: every free seat with something it has not been shown is dealt a turn, and
 * with none dealt and none answering the table goes quiet. */
export function moved(
  tabs: Tabs,
  name: string,
  view: View,
  table: Table,
): { tabs: Tabs; prompts: Record<string, string>; relay?: string } {
  const { prompts, next, limit, isLeft } = dealing(view, table)
  const isQuiet = next.busy.length === 0
  const cut = `the table stopped at its limit of ${limit} messages; a word from you starts it again`
  const entries = isQuiet && !table.isOff && isLeft ? [...view.entries, note(cut)] : view.entries
  // A report Claude made to a settled table that no seat answered leaves it settled. Only a
  // settled table is opened again by an answer to the report on it; a vote that did not settle
  // stands whatever is said: its tries still count, or two voted down would never be a split.
  const { was, ...open } = next
  const vote = ruled(next, entries)
  const stays = isQuiet && was ? vote.end : undefined
  const again = vote.revisited ? { revisited: vote.revisited } : {}
  const quiet = { ...open, tries: vote.tries, ...again, ...(stays ? { end: stays } : {}) }
  const now = { ...view, entries, isRunning: !isQuiet, table: isQuiet ? quiet : next }
  return {
    tabs: { ...tabs, views: { ...tabs.views, [name]: now } },
    prompts,
    ...(isQuiet && view.isRunning ? { relay: toldOf(name, now, stays, vote.isAnswered) } : {}),
  }
}

/** The tabs with a roundtable's tab, named `table` then by the first number free, and a seat's tab
 * for each agent named; on show unless asked not. */
export function seated(
  tabs: Tabs,
  agents: string[],
  isShown = true,
  isKept: (name: string) => boolean = () => false,
  limits?: Limits,
): Tabs {
  const name = freeOf('table', taken => taken in tabs.views || isKept(taken))
  const seats: Record<string, View> = {}
  // A seat's name is one word, so a tag can name it.
  for (const agent of agents)
    seats[freeOf(`${name}/${agent}`, taken => taken in seats, '-')] = {
      ...EMPTY,
      agent,
      seatOf: name,
    }
  const table: Table = {
    seats: Object.keys(seats),
    busy: [],
    seen: {},
    turns: 0,
    isOpening: false,
    isOff: false,
    reopened: 0,
    tries: 0,
    ...(limits ? { limits } : {}),
  }
  return {
    ...(isShown || !tabs.shown ? showing(tabs, name) : tabs),
    views: { ...tabs.views, [name]: { ...EMPTY, agent: 'table', table }, ...seats },
  }
}

type Put = { tabs: Tabs; prompts: Record<string, string>; relay?: string; error?: string }

/** What a seat is told with the table's first question: who it is, who else is there, and that the
 * table only discusses. */
function briefOf(seats: string[], seat: string, text: string): string {
  const others = seats.filter(one => one !== seat).map(labelOf)
  const alone =
    'This is a discussion only: read what you need, but change no file and run nothing that changes anything.'
  if (others.length === 0)
    return `You are ${labelOf(seat)}, the one seat left at a roundtable: the others could not be seated. ${alone}\n\n${text}`
  return `You are ${labelOf(seat)} at a roundtable with ${listed(others)}. ${alone} Answer on your own first; you will then be shown the others’ answers and the table discusses. To address one of them, begin a line with @ and their name, as @${others[0]}.\n\n${text}`
}

/** The table's first question: every seat answers alone. */
function asked(tabs: Tabs, name: string, view: View, entries: Entry[], text: string): Put {
  const seats = view.table?.seats ?? []
  const table: Table = {
    seats,
    busy: seats,
    seen: Object.fromEntries(seats.map(seat => [seat, entries.length])),
    turns: 0,
    isOpening: true,
    isOff: false,
    reopened: 0,
    tries: 0,
    ...(view.table?.limits ? { limits: view.table.limits } : {}),
  }
  return {
    tabs: {
      ...tabs,
      views: { ...tabs.views, [name]: { ...view, entries, isRunning: true, table } },
    },
    prompts: Object.fromEntries(seats.map(seat => [seat, briefOf(seats, seat, text)])),
  }
}

/** A later word, which joins the discussion and starts a table that had stopped. Claude reopens a
 * quiet table on a point twice at most; the person's word starts it afresh. What Claude reports to
 * a table already ruled on is no reopening: the ruling is kept, to stand if no seat answers. */
function joined(tabs: Tabs, name: string, view: View, held: Table, entries: Entry[]): Put {
  const kind = entries.at(-1)?.kind
  const { end, was, revisited, ...table } = held
  const { reopenings } = limitsOf(held)
  const isReopening = kind === 'claude' && !view.isRunning && !end
  if (isReopening && held.reopened >= reopenings) {
    const why = reopenings
      ? `has been reopened ${timesOf(reopenings)}`
      : 'is not reopened by its chair'
    return { tabs, prompts: {}, error: `${name} ${why}: close it with verdict.` }
  }
  const kept = end ? { was: end } : was ? { was } : {}
  const count =
    kind === 'you'
      ? { reopened: 0, tries: 0 }
      : {
          reopened: held.reopened + Number(isReopening),
          ...(revisited ? { revisited } : {}),
          ...kept,
        }
  const next = { ...table, ...count, turns: 0, isOff: false }
  return moved(tabs, name, { ...view, entries, isRunning: true }, next)
}

/** A word put to the table by the person or Claude. Its first is the question; any later one joins
 * the discussion. */
export function put(tabs: Tabs, name: string, text: string, kind: 'you' | 'claude'): Put {
  const view = tabs.views[name]
  if (!view?.table) return { tabs, prompts: {} }
  if (view.table.votes)
    return { tabs, prompts: {}, error: `${name} is voting: say it once the votes are in.` }
  if (view.table.seats.length === 0)
    return {
      tabs,
      prompts: {},
      error: `${name} has no seat left to ask: close it and seat another.`,
    }
  const entries: Entry[] = [...view.entries, { kind, text }]
  return view.entries.some(isWord)
    ? joined(tabs, name, view, view.table, entries)
    : asked(tabs, name, view, entries, text)
}

/** The table called off: the seats still answering finish, and no further turn is dealt. */
export function stopped(tabs: Tabs, name: string): Tabs {
  const view = tabs.views[name]
  if (!view?.table) return tabs
  return {
    ...tabs,
    views: { ...tabs.views, [name]: { ...view, table: { ...view.table, isOff: true } } },
  }
}
