import type { TestBody, TestOptions } from 'claude-code/testing'
import { expect, test as run } from 'claude-code/testing'

// The kit's types name no timer, which its runtime has.
declare const setTimeout: (fn: () => void, ms: number) => unknown
// A session's reader waits on its bridge for as long as the bridge lives, and the kit ends what a
// test left waiting some seconds later, as a failure of the file. So a test's bridge dies with it,
// while its readers can still be heard.
export const bridges: (() => void)[] = []
export function test(name: string, ...rest: [TestBody] | [TestOptions, TestBody]) {
  const body = rest.at(-1) as TestBody
  const ended: TestBody = async ($, on) => {
    try {
      await body($, on)
    } finally {
      for (const die of bridges.splice(0)) die()
      await new Promise<void>(resolve => setTimeout(resolve, 10))
    }
  }
  return rest.length === 2 ? run(name, rest[0], ended) : run(name, ended)
}

export type On = Parameters<TestBody>[1]
type Engine = Parameters<TestBody>[0]
type Drawn = {
  type: string
  props: { key?: string; text?: string; inverse?: boolean }
  children?: (Drawn | string | false | null)[]
}
export type Sent = { method: string; path: string; body: unknown; socketPath?: string }

const PANE = {
  plugin: 'acp',
  component: 'Pane',
  requestId: 'acp',
  surface: 'terminal',
  props: {
    title: 'ACP',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

export const SETTINGS = {
  mode: {
    current: 'default',
    options: [
      { value: 'default', name: 'Default' },
      { value: 'plan', name: 'Plan' },
    ],
  },
  model: {
    current: 'small',
    options: [
      { value: 'small', name: 'Small' },
      { value: 'large', name: 'Large' },
    ],
  },
  effort: {
    current: 'low',
    options: [
      { value: 'low', name: 'Low' },
      { value: 'high', name: 'High' },
    ],
  },
}
const LONG =
  'Reviews the change\nagainst the plan, the rules and the tests, and says what it found in order of severity'
export const COMMANDS = {
  type: 'commands',
  commands: [
    { name: 'tdd', description: 'Test first', hint: '<what>' },
    { name: 'review', description: LONG },
  ],
}
export const ASKED = {
  type: 'permission',
  requestId: '1',
  title: 'Write note.txt',
  kind: 'edit',
  options: [
    { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
    { optionId: 'no', name: 'Deny', kind: 'reject_once' },
  ],
}

export const mount = ($: Engine, placement: 'dock' | 'full' = 'dock') =>
  $.ui.mount({ ...PANE, props: { ...PANE.props, placement } })
export type Mounted = Awaited<ReturnType<typeof mount>>
export const type = ($: Engine, args: string) =>
  $.command.run({
    command: 'acp',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 200 },
  })
/** Claude's call of the mod's tool, once the engine has allowed it. */
export const tell = ($: Engine, agent: string, message: string) =>
  $.tool.run({ tool: 'mcp__acp__send', tool_use_id: 'call-1', agent, message })
export const start = ($: Engine, isInteractive = true) =>
  $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive })
/** Claude's call of one of the mod's other tools. */
export const use = (
  $: Engine,
  name: 'start' | 'table' | 'read' | 'run' | 'verdict',
  args: object,
) =>
  $.tool.run({ tool: `mcp__acp__${name}`, tool_use_id: 'call-1', ...args } as Parameters<
    Engine['tool']['run']
  >[0])
export const posted = (sent: Sent[], end: string) =>
  sent.filter(one => one.method === 'POST' && one.path.endsWith(end)).map(one => one.body)
// A child a condition left out is drawn as false.
const walk = (node: Drawn | string | false | null): Drawn[] =>
  !node || typeof node === 'string'
    ? []
    : [{ ...node, props: node.props ?? {} }, ...(node.children ?? []).flatMap(walk)]
export const drawnOf = async (ui: Mounted) => walk((await ui.drawn()) as unknown as Drawn)
/** Every word a node draws, in order: its own strings, a Markdown's text, and its children's. */
export const wordsOf = (node: Drawn | string | false | null): string =>
  !node
    ? ''
    : typeof node === 'string'
      ? node
      : (node.props.text ?? (node.children ?? []).map(wordsOf).join(''))
export const under = async (ui: Mounted, key: string) =>
  (await drawnOf(ui)).find(node => node.props.key === key)
/** The leaves under the node of that key, top to bottom, as the words each draws. */
export const linesOf = async (ui: Mounted, key: string) =>
  walk((await under(ui, key)) ?? '').flatMap(node =>
    node.type === 'Box' || node.type === 'Button' ? [] : [wordsOf(node).trim()],
  )

/** Waits for what a session's reader does by itself, which no command or press of the test's
 * started; with nothing to wait for, a moment. */
export async function until(isSo: () => boolean = () => false, tries = 100) {
  for (; tries > 0 && !isSo(); tries--) await new Promise<void>(resolve => setTimeout(resolve, 10))
}

// The kit settles the work a command, a press or a submit started before it answers.
export const shows = async (ui: Mounted, text: RegExp) =>
  expect((await ui.find({ text }))?.text).toMatch(text)
/** What was said, top to bottom: who, then each line of theirs. */
export const entriesOf = (ui: Mounted) => linesOf(ui, 'entries')
export const statusOf = async (ui: Mounted) => (await linesOf(ui, 'status')).join('')
/** The pressable and typed-in controls, in the order drawn, which is the order the keyboard walks.
 * */
export const controlsOf = async (ui: Mounted) =>
  (await drawnOf(ui)).flatMap(node =>
    node.type === 'Button' || node.type === 'Input' ? [node.props.key ?? ''] : [],
  )
/** The tab strip, left to right, the tab on show in brackets. */
export async function tabsOf(ui: Mounted) {
  const strip = await under(ui, 'tabs')
  return (strip?.children ?? [])
    .flatMap(tab => (!tab ? [] : [tab]))
    .map(tab =>
      typeof tab === 'string'
        ? tab
        : walk(tab).some(part => part.props.inverse)
          ? `[${wordsOf(tab).trim()}]`
          : wordsOf(tab).trim(),
    )
}

export const answer = (text: string) => [
  { type: 'text', text },
  { type: 'stop', stopReason: 'end_turn' },
]
