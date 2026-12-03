import type { Tabs } from '../types'
import { actOf, asked, hintOf, keyed, listOf, suggestionsOf, typed } from '../hooks/box'
import { expect, test } from 'claude-code/testing'
import { EMPTY, NONE } from '../hooks/view'
import { CONNECTED, pane } from './fixtures'

const labels = (draft: string, more?: Partial<Tabs>) =>
  suggestionsOf(pane(draft, more)).map(one => one.label)

test('a slash lists the pane’s own commands for what the session offers around the agent’s, narrowed as more is typed', () => {
  expect(labels('hello')).toEqual([])
  expect(labels('/')).toEqual([
    '/model',
    '/mode',
    '/files',
    '/full',
    '/tdd <what>',
    '/skill:model-list',
    '/close',
  ])
  expect(labels('/mo')).toEqual(['/model', '/mode', '/skill:model-list'])
  // A name typed whole is the first row, ahead of the longer ones it begins.
  expect(labels('/mode')).toEqual(['/mode', '/model', '/skill:model-list'])
  // A word inside a name counts from its start, so a letter in the middle of one does not.
  expect(labels('/list')).toEqual(['/skill:model-list'])
  expect(suggestionsOf(pane('/t'))).toEqual([
    { label: '/tdd <what>', detail: 'Test first', act: { do: 'send', text: '/tdd' } },
  ])
  // A turn offers its stop, and a second tab the way to it.
  const busy = pane('/', { views: { agy: { ...CONNECTED, isRunning: true }, 'agy 2': EMPTY } })
  expect(suggestionsOf(busy).map(one => one.label)).toEqual([
    '/model',
    '/mode',
    '/cancel',
    '/tab',
    '/files',
    '/full',
    '/tdd <what>',
    '/skill:model-list',
    '/close',
  ])
})

test('past a half-typed name the list shows what it stands for: a setting’s choices, narrowed, or the agent’s command', () => {
  expect(suggestionsOf(pane('/mod '))).toEqual([
    { label: 'Small', detail: 'current', act: { do: 'set', what: 'model', value: 'small' } },
    { label: 'Large Neon', detail: '', act: { do: 'set', what: 'model', value: 'large-neon' } },
    { label: 'Large Argon', detail: '', act: { do: 'set', what: 'model', value: 'large-argon' } },
  ])
  expect(labels('/model ARGO')).toEqual(['Large Argon'])
  expect(suggestionsOf(pane('/td add a parser'))).toEqual([
    { label: '/tdd <what>', detail: 'Test first', act: { do: 'send', text: '/tdd add a parser' } },
  ])
  expect(labels('/tdd add a parser')).toEqual([])
  expect(labels('/unheard-of thing')).toEqual([])
})

test('a choice named in full comes before the longer names that hold it', () => {
  const model = {
    current: 'glm-5.2',
    options: [
      { value: 'glm-5.2', name: 'GLM-5.2' },
      { value: 'glm-5', name: 'GLM-5' },
    ],
  }
  const tabs = pane('/model glm-5', {
    views: { agy: { ...EMPTY, settings: { mode: null, model, effort: null } } },
  })
  expect(suggestionsOf(tabs).map(one => one.label)).toEqual(['GLM-5', 'GLM-5.2'])
  expect(actOf(tabs)).toEqual({ do: 'set', what: 'model', value: 'glm-5' })
})

test('Enter runs the highlighted row, and with no row sends the text or says why it cannot', () => {
  expect(actOf(pane('fix the parser'))).toEqual({ do: 'send', text: 'fix the parser' })
  expect(actOf(pane('   '))).toEqual({ do: 'say', text: '' })
  expect(actOf(pane('/mo'))).toEqual({ do: 'ask', what: 'model' })
  expect(actOf(pane('/mo', { picked: 1 }))).toEqual({ do: 'ask', what: 'mode' })
  expect(actOf(pane('/mod large', { picked: 1 }))).toEqual({
    do: 'set',
    what: 'model',
    value: 'large-argon',
  })
  expect(actOf(pane('/td add a parser'))).toEqual({ do: 'send', text: '/tdd add a parser' })
  expect(actOf(pane('/tdd add a parser'))).toEqual({ do: 'send', text: '/tdd add a parser' })
  expect(actOf(pane('/unheard-of'))).toEqual({ do: 'send', text: '/unheard-of' })
  expect(actOf(pane('/model zz'))).toEqual({ do: 'say', text: 'no model matches "zz"' })
  expect(actOf(pane('/full'))).toEqual({ do: 'full' })
  expect(actOf(pane('/cl'))).toEqual({ do: 'close' })
})

test('a setting’s command opens its choices on the current one, the box narrows them, and Escape leaves', () => {
  const picking = asked(pane('/mode'), 'mode')
  expect(picking).toMatchObject({ asking: 'mode', draft: '', picked: 0 })
  expect(
    asked(
      {
        ...pane(''),
        views: {
          agy: {
            ...CONNECTED,
            settings: {
              ...CONNECTED.settings!,
              mode: { ...CONNECTED.settings!.mode!, current: 'plan' },
            },
          },
        },
      },
      'mode',
    ).picked,
  ).toBe(1)
  expect(suggestionsOf(picking).map(one => [one.label, one.detail])).toEqual([
    ['Default', 'current'],
    ['Plan', ''],
  ])
  expect(actOf({ ...picking, draft: 'pl' })).toEqual({ do: 'set', what: 'mode', value: 'plan' })
  expect(actOf({ ...picking, draft: 'zz' })).toEqual({ do: 'say', text: 'no mode matches "zz"' })
  // The box's text is the engine's to hold, so what was typed to narrow stays in it.
  expect(keyed({ ...picking, draft: 'pl' }, 'escape')).toMatchObject({
    asking: null,
    draft: 'pl',
    picked: 0,
  })
  expect(keyed(pane('/mo'), 'escape')).toBeUndefined()
})

test('the tabs are picked the same way, by name', () => {
  const two = pane('', { views: { agy: CONNECTED, 'agy 2': EMPTY } })
  const picking = asked(two, 'tab')
  expect(suggestionsOf(picking)).toEqual([
    { label: 'agy', detail: 'current', act: { do: 'show', name: 'agy' } },
    { label: 'agy 2', detail: '', act: { do: 'show', name: 'agy 2' } },
  ])
  expect(actOf({ ...two, draft: '/tab 2' })).toEqual({ do: 'show', name: 'agy 2' })
})

test('Up and Down walk the rows round their ends, and with no rows are left to the engine', () => {
  expect(keyed(pane('/mo'), 'down')?.picked).toBe(1)
  expect(keyed(pane('/mo', { picked: 2 }), 'down')?.picked).toBe(0)
  expect(keyed(pane('/mo'), 'up')?.picked).toBe(2)
  expect(keyed(pane('hello'), 'down')).toBeUndefined()
})

test('a long list shows a window that follows the highlighted row, and counts what is above and below', () => {
  const many = pane('/', {
    views: {
      agy: {
        ...CONNECTED,
        commands: Array.from({ length: 20 }, (_, n) => ({ name: `c${n}`, description: '' })),
      },
    },
  })
  const first = listOf(many, 4)
  expect([first.rows.map(row => row.label), first.above, first.below]).toEqual([
    ['/model', '/mode', '/files', '/full'],
    0,
    21,
  ])
  expect(first.rows.map(row => row.isPicked)).toEqual([true, false, false, false])
  const later = listOf({ ...many, picked: 7 }, 4)
  expect([later.rows.map(row => row.label), later.above, later.below]).toEqual([
    ['/c0', '/c1', '/c2', '/c3'],
    4,
    17,
  ])
  expect(later.rows.map(row => row.isPicked)).toEqual([false, false, false, true])
  expect(listOf(pane('hello'), 4)).toEqual({ rows: [], above: 0, below: 0 })
})

test('the line over the box says what the keys do now', () => {
  expect(hintOf(pane(''), false)).toBe('/ commands · wheel or PgUp PgDn scrolls')
  expect(hintOf(pane('', { views: { agy: CONNECTED, 'agy 2': EMPTY } }), false)).toBe(
    '/ commands · wheel or PgUp PgDn scrolls · click or ^N ^P a tab',
  )
  expect(hintOf(pane('/mo'), false)).toBe('↑↓ or click to choose · ⏎ run · type to narrow')
  expect(hintOf(asked(pane(''), 'model'), false)).toBe(
    '↑↓ choose the model · ⏎ set · type to narrow · Esc back',
  )
  expect(hintOf(asked(pane(''), 'tab'), false)).toBe(
    '↑↓ choose the tab · ⏎ show · type to narrow · Esc back',
  )
  expect(hintOf(pane('', { views: { agy: { ...CONNECTED, isRunning: true } } }), false)).toBe(
    'agy is working · /cancel stops it',
  )
  // A pane filling the window is sent no keys of its own, so it names what still works there.
  expect(hintOf(pane(''), true)).toBe(
    '/ commands · wheel scrolls · click a tab · Esc leaves full screen',
  )
  expect(hintOf(pane('/mo'), true)).toBe('click one · type to narrow · ⏎ takes the first')
})

test('in the files tab the box finds a file: typing narrows the list, Enter opens the one highlighted, and Escape on the list returns to the tab it was opened from', () => {
  const changes = [
    { path: 'src/parser.ts', how: 'modified' as const },
    { path: 'notes.txt', how: 'untracked' as const },
  ]
  const tabs: Tabs = {
    ...pane(''),
    shown: 'files',
    files: { ...NONE.files, root: '/repo', changes, back: 'agy' },
  }
  const found = typed(tabs, 'note')
  expect([found.draft, found.files.filter, actOf(found)]).toEqual([
    'note',
    'note',
    { do: 'file', path: 'notes.txt' },
  ])
  expect(actOf(typed(tabs, 'zzz'))).toEqual({ do: 'say', text: 'no file matches "zzz"' })
  // A command is no search, and outside the files tab the box narrows nothing.
  expect(typed(tabs, '/tr').files.filter).toBe('')
  expect(typed(pane(''), 'note').files.filter).toBe('')
  expect(keyed(tabs, 'escape')).toMatchObject({ shown: 'agy' })
  expect(keyed({ ...tabs, files: { ...tabs.files, back: 'gone' } }, 'escape')).toBeUndefined()
  expect(hintOf(tabs, false)).toBe(
    'type to find a file · ↑↓ or click · ⏎ opens it · Esc back to agy',
  )
})
