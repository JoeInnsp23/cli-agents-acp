import type { Entry, Limits, Table, View } from '../types'

import { fitted, labelOf } from './view'
import { ruled } from './table'

// The decisions behind a tab's journal, free of the engine: what of a tab is written in which file,
// and how one is drawn again from what was written.
// A file is written whole or not at all, so the entries are kept a segment a file.
export const SEGMENT = 100
// The engine refuses a file past 4 MiB, and a character can take three bytes of it: a segment's
// JSON longer than this goes in more files than one.
const PART = 1_300_000
/** What a journal keeps beside a tab's entries. For a roundtable `seats`, `owns` and `seen` are by
 * seat, `seen` counted from the journal's start, and the vote is as `ruled` has it. `title` is the
 * name a model gave it, kept in a file of its own. */
export type Meta = {
  id: string
  name: string
  agent: string
  root: string
  cwd?: string
  own?: string
  seats?: Record<string, string>
  owns?: Record<string, string>
  seen?: Record<string, number>
  end?: Table['end']
  tries?: number
  reopened?: number
  revisited?: number
  limits?: Limits
  after?: View['after']
  title?: string
  startedAt: number
  updatedAt: number
  total: number
  first: string
}

/** Every entry the tab has had: those it still holds and those only its journal does. */
export const totalOf = (view: View) => (view.dropped ?? 0) + view.entries.length

/** The segments holding an entry past the first `since`, each whole. One whose start the view no
 * longer keeps was written while it did, and is left as it is. */
export function segmentsOf(view: View, since: number): { index: number; entries: Entry[] }[] {
  const dropped = view.dropped ?? 0
  const segments = []
  for (let start = Math.floor(since / SEGMENT) * SEGMENT; start < totalOf(view); start += SEGMENT) {
    if (start >= dropped)
      segments.push({
        index: start / SEGMENT,
        entries: view.entries.slice(start - dropped, start - dropped + SEGMENT),
      })
  }
  return segments
}

/** The files a segment's JSON is written in, in order: cut at one length from the cut before, never
 * between the halves of a character, so adding to it changes none but the last. */
export function partsOf(json: string, most = PART): string[] {
  const parts: string[] = []
  for (let at = 0; at < json.length;) {
    const end = Math.min(json.length, at + most)
    const isSplit =
      end < json.length && json.charCodeAt(end - 1) >= 0xd800 && json.charCodeAt(end - 1) <= 0xdbff
    parts.push(json.slice(at, isSplit ? end - 1 : end))
    at = isSplit ? end - 1 : end
  }
  return parts
}

/** What is kept of the tab beside its entries, as it stands now. `views` are the pane's, where a
 * table's seats are; `was` is what was kept before, which says how a tab began once it has let its
 * start go. */
export function metaOf(
  name: string,
  view: View,
  root: string,
  now: number,
  views: Record<string, View> = {},
  was?: Meta,
): Meta {
  const first =
    view.dropped && was
      ? was.first
      : fitted(
          view.entries.find(entry => entry.kind === 'you' || entry.kind === 'claude')?.text ?? '',
          80,
        )
  const seats =
    view.table &&
    Object.fromEntries(
      view.table.seats.map(seat => [
        labelOf(seat),
        views[seat]?.agent || labelOf(seat).replace(/-\d+$/, ''),
      ]),
    )
  const owns = Object.fromEntries(
    (view.table?.seats ?? []).flatMap(seat =>
      views[seat]?.own ? [[labelOf(seat), views[seat].own]] : [],
    ),
  )
  // Counted from the journal's start: the view a tab is reopened into need not begin where this one
  // does.
  const from = (at = 0) => (at ? at + (view.dropped ?? 0) : 0)
  const seen =
    view.table &&
    Object.fromEntries(view.table.seats.map(seat => [labelOf(seat), from(view.table?.seen[seat])]))
  const vote = view.table && ruled(view.table, view.entries)
  return {
    id: view.id ?? '',
    name,
    agent: view.agent,
    root,
    ...(view.cwd ? { cwd: view.cwd } : {}),
    ...(view.own ? { own: view.own } : {}),
    ...(seats ? { seats } : {}),
    ...(Object.keys(owns).length ? { owns } : {}),
    ...(seen ? { seen } : {}),
    ...(vote?.end ? { end: vote.end } : {}),
    ...(vote?.tries ? { tries: vote.tries } : {}),
    ...(view.table?.reopened ? { reopened: view.table.reopened } : {}),
    ...(vote?.revisited ? { revisited: vote.revisited } : {}),
    ...(view.table?.limits ? { limits: view.table.limits } : {}),
    ...(view.after ? { after: view.after } : {}),
    startedAt: view.startedAt ?? now,
    updatedAt: now,
    total: totalOf(view),
    first,
  }
}

const ago = (ms: number) =>
  ms < 3_600_000
    ? `${Math.max(1, Math.round(ms / 60_000))} min ago`
    : ms < 86_400_000
      ? `${Math.round(ms / 3_600_000)} h ago`
      : `${Math.round(ms / 86_400_000)} days ago`

/** The journals but for each that another continues and that was not added to since: a tab reopened
 * is listed once. */
export const lasting = (metas: Meta[]) =>
  metas.filter(
    meta => !metas.some(other => other.after?.id === meta.id && other.after.total >= meta.total),
  )

/** The journals as a numbered list, in the order given: its name, or how it began where it has
 * none, then who, when it was last added to, and the start of the agent's own name for its
 * session. */
export function listingOf(metas: Meta[], now: number): string {
  const who = (meta: Meta) =>
    meta.seats
      ? `roundtable of ${Object.keys(meta.seats).join(', ')}`
      : `${meta.agent}${meta.cwd ? ` in ${meta.cwd.split('/').filter(Boolean).at(-1)}` : ''}`
  return metas
    .map((meta, at) =>
      [
        `${at + 1}. ${meta.title || meta.first || '(nothing asked)'}`,
        who(meta),
        ago(now - meta.updatedAt),
        ...(meta.own ? [meta.own.slice(0, 8)] : []),
      ].join(' · '),
    )
    .join('\n')
}

/** What a small model is asked, to name a journal: the first thing asked in it and the first
 * answer, each cut short. */
export function askOf(entries: Entry[]): string {
  const asked = entries.find(entry => entry.kind === 'you' || entry.kind === 'claude')?.text ?? ''
  const answered = entries.find(entry => entry.kind === 'agent')?.text ?? ''
  return `Name this conversation with a coding agent in two to five words, as a title. Answer with the title alone.\n\n${asked.slice(0, 1000)}\n\n${answered.slice(0, 500)}`
}

/** The name in a model's answer: its first line, without the marks a model puts round a title, and
 * short. */
export const titleOf = (reply: string) =>
  fitted((reply.trim().split('\n')[0] ?? '').replace(/^["'“‘*#\s]+|["'”’*.\s]+$/g, ''), 60)

/** A tab drawn again from its journal: `view` as just added, with what was said from the entry
 * numbered `dropped`, its agent's session to ask for, and a note of which it will be. It is
 * journalled `as` a journal of its own. A roundtable comes back with its vote as it stood. */
export function revived(
  view: View,
  meta: Meta,
  entries: Entry[],
  dropped: number,
  as: { id: string; startedAt: number },
): View {
  const how = !(meta.own || meta.owns)
    ? 'the agent starts afresh, and remembers none of this'
    : `${meta.seats ? 'each seat' : 'its agent'} is asked for the session it had`
  const all: Entry[] = [...entries, { kind: 'note', text: `reopened from its journal: ${how}` }]
  // A seat with a session to take up was shown what its journal says, all of it where that is not
  // said; one with none was shown nothing, and is dealt the discussion.
  const labels = Object.keys(meta.seats ?? {})
  const shownTo = (label = '') =>
    !meta.owns?.[label]
      ? 0
      : Math.max(0, Math.min(all.length, (meta.seen?.[label] ?? Infinity) - dropped))
  const table = view.table && {
    ...view.table,
    seen: Object.fromEntries(view.table.seats.map((seat, at) => [seat, shownTo(labels[at])])),
    // Called off, as a reload leaves one: nothing is dealt until a word starts it.
    isOff: true,
    tries: meta.tries ?? 0,
    reopened: meta.reopened ?? 0,
    ...(meta.revisited ? { revisited: meta.revisited } : {}),
    // The limits it was first seated with, over those the settings would seat it with now.
    ...(meta.limits ? { limits: meta.limits } : {}),
    ...(meta.end ? { end: meta.end } : {}),
  }
  return {
    ...view,
    entries: all,
    dropped,
    ...as,
    after: { id: meta.id, total: meta.total },
    ...(meta.own ? { own: meta.own } : {}),
    ...(table ? { table } : {}),
  }
}
