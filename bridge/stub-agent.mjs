// A scripted ACP agent for bridge.test.mjs: it advertises one command, and a turn says a line, asks
// leave to write a file, then says what it was allowed and the mode, model and effort it is on.
import { Readable, Writable } from 'node:stream'
import { agent, methods, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'

// What the test asks of this run, as words after the script: `leaves` to exit once a session is
// open, `stalls` never to answer a change of mode, `late=<ms>` to answer initialize that late,
// `pid=<file>` to write its process id.
const asked = Object.fromEntries(
  process.argv
    .slice(2)
    .map(word => word.split('='))
    .map(([name, value = '']) => [name, value]),
)
if (asked.pid) (await import('node:fs')).writeFileSync(asked.pid, String(process.pid))
const state = { mode: 'default', model: 'small', thinking: 'low', cancel: () => {} }
// Modes come the older way, as session modes; model and effort as config options under their own
// ids.
const configOptions = () => [
  {
    type: 'select',
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue: state.model,
    options: [
      { value: 'small', name: 'Small' },
      { value: 'large', name: 'Large' },
    ],
  },
  {
    type: 'select',
    id: 'thinking',
    name: 'Thinking',
    category: 'thought_level',
    currentValue: state.thinking,
    options: [
      {
        group: 'levels',
        name: 'Levels',
        options: [
          { value: 'low', name: 'Low' },
          { value: 'high', name: 'High' },
        ],
      },
    ],
  },
]
const say = (client, sessionId, text) =>
  client.notify(methods.client.session.update, {
    sessionId,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  })

agent({ name: 'stub' })
  .onRequest(
    methods.agent.initialize,
    async () => (
      await new Promise(resolve => setTimeout(resolve, Number(asked.late ?? 0))),
      {
        protocolVersion: PROTOCOL_VERSION,
        agentInfo: {
          name: 'Stub Agent',
          version: '1.0.0',
          ...(process.env.STUB_AGENT_AT ? { title: process.env.STUB_AGENT_AT } : {}),
        },
        agentCapabilities: { sessionCapabilities: { resume: {} } },
      }
    ),
  )
  // It has kept the sessions named kept, and no other.
  .onRequest(methods.agent.session.resume, ({ params }) => {
    if (!params.sessionId.startsWith('kept')) throw new Error('no such session')
    return {
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan' },
        ],
      },
      configOptions: configOptions(),
    }
  })
  .onRequest(methods.agent.session.new, ({ client }) => {
    if ('leaves' in asked) setTimeout(() => (console.error('token expired'), process.exit(4)), 30)
    setTimeout(
      () =>
        client.notify(methods.client.session.update, {
          sessionId: 'stub-session',
          update: {
            sessionUpdate: 'available_commands_update',
            availableCommands: [
              { name: 'tdd', description: 'Test first', input: { hint: '<what>' } },
            ],
          },
        }),
      5,
    )
    return {
      sessionId: 'stub-session',
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan' },
        ],
      },
      configOptions: configOptions(),
    }
  })
  .onRequest(methods.agent.session.setMode, ({ params }) =>
    'stalls' in asked ? new Promise(() => {}) : ((state.mode = params.modeId), {}),
  )
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
    state[params.configId] = params.value
    return { configOptions: configOptions() }
  })
  .onNotification(methods.agent.session.cancel, () => state.cancel())
  .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params
    if (params.prompt[0].text === 'wait')
      return new Promise(resolve => (state.cancel = () => resolve({ stopReason: 'cancelled' })))
    await say(client, sessionId, `heard: ${params.prompt[0].text}`)
    await client.notify(methods.client.session.update, {
      sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'Write note.txt',
        kind: 'edit',
        status: 'pending',
      },
    })
    const answer = await client.request(methods.client.session.requestPermission, {
      sessionId,
      toolCall: {
        toolCallId: 't1',
        title: 'Write note.txt',
        kind: 'edit',
        locations: [{ path: '/tmp/note.txt' }],
        rawInput: { file_path: 'note.txt', content: 'remember\nthe tests '.repeat(40) },
      },
      options: [
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
        { optionId: 'no', name: 'Deny', kind: 'reject_once' },
      ],
    })
    await say(
      client,
      sessionId,
      ` permission: ${answer.outcome.optionId ?? answer.outcome.outcome}; mode: ${state.mode}; model: ${state.model}; effort: ${state.thinking}`,
    )
    return { stopReason: 'end_turn' }
  })
  .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
