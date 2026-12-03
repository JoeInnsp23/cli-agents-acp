import type { Asking, Setting, Tabs } from '../types'
import { entriesOf, fileHintOf, filtered, shut, stepped } from './files/files'
import { EMPTY, FILES, SETTINGS, labelOf, showing, shownOf } from './view'

/** What Enter in the box does. */
export type Act =
  | { do: 'send'; text: string }
  | { do: 'set'; what: Setting; value: string }
  | { do: 'ask'; what: Asking }
  | { do: 'show'; name: string }
  | { do: 'cancel' | 'full' | 'close' | 'files' | 'refresh' }
  | { do: 'file' | 'folder'; path: string }
  | { do: 'mode'; mode: 'changes' | 'tree' }
  | { do: 'as' | 'outside' }
  | { do: 'root'; path: string }
  | { do: 'say'; text: string }
export type Suggestion = { label: string; detail: string; act: Act }
// A command the box takes after a slash: one of the pane's own, or one the agent advertises.
type Offer = {
  name: string
  detail: string
  hint?: string
  is: Asking | 'cancel' | 'full' | 'close' | 'files' | 'refresh' | 'list' | 'theirs'
}

const baseOf = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path
/** The folders the files tab can look at: the session's own, and each other folder an agent's tab
 * works in, named for the first tab there. */
function foldersOf(tabs: Tabs): { name: string; value: string }[] {
  const { home } = tabs.files
  const theirs = shownOf(tabs).flatMap(tab =>
    tabs.views[tab]?.cwd && tabs.views[tab]?.cwd !== home
      ? [
          {
            name: `${tab} · ${baseOf(tabs.views[tab]?.cwd ?? '')}`,
            value: tabs.views[tab]?.cwd ?? '',
          },
        ]
      : [],
  )
  return [
    { name: `this session · ${baseOf(home)}`, value: home },
    ...theirs.filter((one, at) => theirs.findIndex(other => other.value === one.value) === at),
  ]
}

/** What `what` can be set to, or the tabs: those whose name or value holds what was typed, one it
 * names in full first. */
function choicesOf(tabs: Tabs, what: Asking, typed: string): Suggestion[] {
  const choice =
    what === 'tab' || what === 'folder' ? undefined : tabs.views[tabs.shown]?.settings?.[what]
  const all =
    what === 'tab'
      ? shownOf(tabs).map(name => ({
          name,
          value: name,
          isCurrent: name === tabs.shown,
          act: { do: 'show', name } as Act,
        }))
      : what === 'folder'
        ? foldersOf(tabs).map(folder => ({
            ...folder,
            isCurrent: folder.value === tabs.files.root,
            act: { do: 'root', path: folder.value } as Act,
          }))
        : (choice?.options ?? []).map(option => ({
            ...option,
            isCurrent: option.value === choice?.current,
            act: { do: 'set', what, value: option.value } as Act,
          }))
  const wanted = typed.trim().toLowerCase()
  const held = all.filter(one => `${one.name}\n${one.value}`.toLowerCase().includes(wanted))
  const isNamed = (one: (typeof held)[number]) =>
    one.name.toLowerCase() === wanted || one.value.toLowerCase() === wanted
  return [...held.filter(isNamed), ...held.filter(one => !isNamed(one))].map(one => ({
    label: one.name,
    detail: one.isCurrent ? 'current' : '',
    act: one.act,
  }))
}

/** The pane's own commands for what the session on show offers, the agent's between them and the
 * one that ends it. */
function offersOf(tabs: Tabs): Offer[] {
  const view = tabs.views[tabs.shown] ?? EMPTY
  const onFiles = tabs.shown === FILES
  return [
    ...SETTINGS.flatMap(what =>
      view.settings?.[what] ? [{ name: what, detail: `choose the ${what}`, is: what }] : [],
    ),
    ...(view.isRunning
      ? [{ name: 'cancel', detail: 'stop the turn that is running', is: 'cancel' as const }]
      : []),
    ...(shownOf(tabs).length > (onFiles ? 0 : 1)
      ? [{ name: 'tab', detail: 'show another session', is: 'tab' as const }]
      : []),
    ...(onFiles
      ? [
          tabs.files.mode === 'tree'
            ? { name: 'changes', detail: 'list only what changed', is: 'list' as const }
            : { name: 'tree', detail: 'browse the whole folder', is: 'list' as const },
        ]
      : []),
    ...(onFiles && foldersOf(tabs).length > 1
      ? [
          {
            name: 'folder',
            detail: 'look at an agent’s folder, or the session’s',
            is: 'folder' as const,
          },
        ]
      : []),
    onFiles
      ? { name: 'refresh', detail: 'ask git, and the folder, again', is: 'refresh' }
      : { name: 'files', detail: 'what changed in the folder, and its files', is: 'files' },
    { name: 'full', detail: 'fill the window; Esc comes back', is: 'full' },
    ...view.commands.map(command => ({
      name: command.name,
      detail: command.description,
      hint: command.hint,
      is: 'theirs' as const,
    })),
    {
      name: 'close',
      detail: onFiles ? 'leave the files tab' : 'end this session and close its tab',
      is: 'close',
    },
  ]
}

/** Whether `typed` begins the command's name or a word inside it, as `plan` begins
 * `skill:make-plan`. */
const startsAWord = (name: string, typed: string) =>
  name.startsWith(typed) || name.split(/[:._-]/).some(word => word.startsWith(typed))
/** The command a typed name stands for: the one of that name, else the first it begins. */
const offerOf = (tabs: Tabs, typed: string) =>
  offersOf(tabs).find(offer => offer.name === typed) ??
  offersOf(tabs).find(offer => startsAWord(offer.name, typed))
const slashOf = (offer: Offer) => `/${offer.name}${offer.hint ? ` ${offer.hint}` : ''}`
/** The box's text as a slash command: its name as typed, and what follows the first space, if one
 * was typed. */
const typedOf = (text: string) =>
  /^\/(\S*)(?:\s(.*))?$/s.exec(text)?.slice(1) as [string, string | undefined] | undefined

/** What a command does with what was typed after it; a setting or the tabs with nothing typed opens
 * its choices. */
function actFor(tabs: Tabs, offer: Offer, rest: string): Act {
  if (
    offer.is === 'cancel' ||
    offer.is === 'full' ||
    offer.is === 'close' ||
    offer.is === 'files' ||
    offer.is === 'refresh'
  )
    return { do: offer.is }
  if (offer.is === 'list')
    return { do: 'mode', mode: tabs.files.mode === 'tree' ? 'changes' : 'tree' }
  if (offer.is === 'theirs') return { do: 'send', text: `/${offer.name} ${rest}`.trim() }
  if (!rest.trim()) return { do: 'ask', what: offer.is }
  return (
    choicesOf(tabs, offer.is, rest)[0]?.act ?? {
      do: 'say',
      text: `no ${offer.is} matches "${rest.trim()}"`,
    }
  )
}

/** The rows the box's text offers: none for a message, commands for a slash, and past a name, or
 * once one has asked, its choices. */
export function suggestionsOf(tabs: Tabs): Suggestion[] {
  if (tabs.asking) return choicesOf(tabs, tabs.asking, tabs.draft)
  const typed = typedOf(tabs.draft)
  if (!typed) return []
  const [name, rest] = [typed[0].toLowerCase(), typed[1]]
  if (rest === undefined) {
    const begun = offersOf(tabs).filter(offer => startsAWord(offer.name, name))
    const inOrder = [
      ...begun.filter(offer => offer.name === name),
      ...begun.filter(offer => offer.name !== name),
    ]
    return inOrder.map(offer => ({
      label: slashOf(offer),
      detail: offer.detail,
      act: actFor(tabs, offer, ''),
    }))
  }
  const offer = offerOf(tabs, name)
  if (
    !offer ||
    offer.is === 'cancel' ||
    offer.is === 'full' ||
    offer.is === 'close' ||
    offer.is === 'files' ||
    offer.is === 'refresh' ||
    offer.is === 'list'
  )
    return []
  if (offer.is !== 'theirs') return choicesOf(tabs, offer.is, rest)
  return offer.name === name
    ? []
    : [{ label: slashOf(offer), detail: offer.detail, act: actFor(tabs, offer, rest) }]
}

/** What Enter does: the highlighted row's act, and with no row the text sent, or why it cannot be.
 * */
export function actOf(tabs: Tabs): Act {
  const rows = suggestionsOf(tabs)
  const picked = rows[Math.min(tabs.picked, rows.length - 1)]
  if (picked) return picked.act
  const text = tabs.draft.trim()
  if (tabs.asking) return { do: 'say', text: `no ${tabs.asking} matches "${text}"` }
  const typed = typedOf(text)
  const offer = typed?.[0] ? offerOf(tabs, typed[0].toLowerCase()) : undefined
  if (offer) return actFor(tabs, offer, typed?.[1] ?? '')
  // In the files tab the box takes commands alone: Enter opens the highlighted file.
  if (tabs.shown === FILES) {
    const { files } = tabs
    if (files.open !== null) return { do: 'say', text: '' }
    const entry = entriesOf(files)[files.picked]
    if (!entry) return { do: 'say', text: text ? `no file matches "${text}"` : '' }
    return { do: entry.row?.isDir ? 'folder' : 'file', path: entry.path }
  }
  return text ? { do: 'send', text } : { do: 'say', text: '' }
}

/** What a command typed in the named tab's box would do, whatever the box holds and whichever tab
 * is on show. */
export const actOn = (tabs: Tabs, name: string, command: string): Act =>
  actOf({ ...tabs, shown: name, draft: command, picked: 0, asking: null })

/** The pane after the box's text changed: in the files tab what is typed, unless it is a command,
 * narrows the list. */
export function typed(tabs: Tabs, draft: string): Tabs {
  const filter = tabs.shown === FILES && !draft.startsWith('/') ? draft : ''
  return {
    ...tabs,
    draft,
    picked: 0,
    files: filter === tabs.files.filter ? tabs.files : filtered(tabs.files, filter),
  }
}

/** The pane once a command has asked for a choice: the box empty, its rows the choices, the current
 * one highlighted. */
export function asked(tabs: Tabs, what: Asking): Tabs {
  const asking = { ...tabs, asking: what, draft: '', picked: 0 }
  return {
    ...asking,
    picked: Math.max(
      0,
      suggestionsOf(asking).findIndex(row => row.detail === 'current'),
    ),
  }
}

/** The pane after a key it takes, or undefined for one left to the engine: Up and Down walk the
 * rows, Escape leaves a choice. */
export function keyed(tabs: Tabs, key: 'up' | 'down' | 'escape', room = 1): Tabs | undefined {
  const onFile = tabs.shown === FILES && tabs.files.open !== null
  // Escape leaves a choice, then an open file, then the files tab for the tab it was opened from.
  const before =
    tabs.shown === FILES && tabs.files.back in tabs.views
      ? showing(tabs, tabs.files.back)
      : undefined
  if (key === 'escape')
    return tabs.asking
      ? { ...tabs, asking: null, picked: 0 }
      : onFile
        ? { ...tabs, files: shut(tabs.files) }
        : before
  const count = suggestionsOf(tabs).length
  // With no list up, the files tab's arrows walk its files, or an open file's lines.
  if (!count)
    return tabs.shown === FILES
      ? { ...tabs, files: stepped(tabs.files, key === 'up' ? -1 : 1, room) }
      : undefined
  return {
    ...tabs,
    picked: (Math.min(tabs.picked, count - 1) + (key === 'up' ? -1 : 1) + count) % count,
  }
}

/** The rows on show of a list `room` rows tall, the window following the highlighted one, and how
 * many lie above and below it. */
export function listOf(tabs: Tabs, room: number) {
  const all = suggestionsOf(tabs)
  const picked = Math.min(tabs.picked, all.length - 1)
  const above = picked < room ? 0 : picked - room + 1
  return {
    rows: all
      .slice(above, above + room)
      .map((row, at) => ({ ...row, isPicked: above + at === picked })),
    above,
    below: Math.max(0, all.length - above - room),
  }
}

/** The line over the box: what the keys do now. A pane filling the window is sent no keys of its
 * own. */
export function hintOf(tabs: Tabs, isFull: boolean): string {
  const isListed = suggestionsOf(tabs).length > 0 || tabs.asking !== null
  if (tabs.shown === FILES && !isListed) return fileHintOf(tabs.files, isFull)
  if (isListed) {
    if (isFull) return 'click one · type to narrow · ⏎ takes the first'
    return tabs.asking
      ? `↑↓ choose the ${tabs.asking} · ⏎ ${tabs.asking === 'tab' ? 'show' : 'set'} · type to narrow · Esc back`
      : '↑↓ or click to choose · ⏎ run · type to narrow'
  }
  if (tabs.back > 0 && !isFull) return 'PgUp further back · PgDn towards the latest'
  const view = tabs.views[tabs.shown]
  if (view?.isRunning && view.table)
    return `waiting on ${view.table.busy.map(labelOf).join(', ')} · /cancel stops it`
  if (view?.isRunning) return `${tabs.shown} is working · /cancel stops it`
  const tabbed = shownOf(tabs).length > 1 ? ' · click or ^N ^P a tab' : ''
  return isFull
    ? '/ commands · wheel scrolls · click a tab · Esc leaves full screen'
    : `/ commands · wheel or PgUp PgDn scrolls${tabbed}`
}
