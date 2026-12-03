import type { EngineInterface, Register } from 'claude-code'

import { agentsOf, messageOf } from './bridge'
import { whole } from './journal'
import { allOf, alter, isHeld, raise, viewOf } from './state'
import { ask, deal, reseated, sessionOf, start } from './sessions'
import { open, seat } from './opening'
import { perform } from './acts'
import { actOn, suggestionsOf } from './box'
import { listed, shownOf, transcriptOf } from './view'
import { proposed } from './vote'

const text = (description: string) => ({ type: 'string', description })

/** Gives Claude its hold on the pane. Offered from the first /acp on, or in every session after
 * /acp on: a session with neither is given none. */
export async function offer($: EngineInterface) {
  await $.tool.register({
    name: 'send',
    description:
      'Sends a message to an ACP coding agent in the ACP pane: to a tab by the name it carries there (agy, agy 2, table), or to an agent by the name /acp takes, which opens a tab for it when none carries that name. A name that is neither is answered with the tabs and agents there are. It returns at once: the agent works in its tab, and its reply arrives later as a message from the acp plugin, so carry on with other work meanwhile. One message at a time to a tab.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: text('The tab, as the ACP pane names it, or the agent, as /acp takes it'),
        message: text('What to say to it'),
      },
      required: ['agent', 'message'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'start',
    description:
      'Starts a fresh session with an ACP coding agent (agy, kimi, opencode, claude, codex) in a new tab of the ACP pane, where the person watches it work and can redirect it, and answers the tab’s name. Use it to hand work to another agent. The agent works in cwd, so give it its own worktree for work that writes; mode is one of the agent’s own modes, by name, and decides what it may do without asking. A message starts its first turn, whose reply arrives later as a message from the acp plugin.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: text('The agent, as /acp takes it'),
        message: text('Its first message'),
        mode: text('One of the agent’s modes, by name or part of it: plan, read-only, auto'),
        cwd: text('The folder it works in, an absolute path; the session’s own when left out'),
      },
      required: ['agent'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'table',
    description:
      'Seats two or more ACP coding agents at a roundtable in one tab of the ACP pane and puts a question to them: each answers alone, then they discuss it among themselves, addressing one another, until nobody has more to add. They only discuss: each is held to its read-only or plan mode. What they said arrives later as one message from the acp plugin; a send to the table’s tab joins the discussion.',
    inputSchema: {
      type: 'object',
      properties: {
        agents: {
          type: 'array',
          items: { type: 'string' },
          description: 'The agents, as /acp takes them; one may sit twice',
        },
        question: text('What they are asked'),
      },
      required: ['agents', 'question'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'read',
    description:
      'Reads a tab of the ACP pane: what its agent is set to, whether it is working, and what was said there as whole messages, the latest that fit when it is long. Give `from` a message’s number, 1 for the first, to read from there on; the answer says where to read next.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: text('The tab, as the ACP pane names it'),
        from: {
          type: 'number',
          description:
            'The number of the message to read from, 1 being the first; left out, the latest',
        },
      },
      required: ['tab'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'run',
    description:
      'Runs one of the ACP pane’s own commands on a tab, as the person would type it in the pane’s box: /cancel stops its turn or a roundtable’s discussion, /close ends its session, /model, /effort and /mode with a choice set it and with none list the choices, /tab with a name shows that tab.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: text('The tab, as the ACP pane names it'),
        command: text('The command, with its slash'),
      },
      required: ['tab', 'command'],
    },
    isDeferred: false,
  })
  await $.tool.register({
    name: 'verdict',
    description:
      'Closes a roundtable that has gone quiet, as its chair: puts your conclusion to the seats, who each vote agree or disagree with a reason. A majority settles it; voted down, you may revise it as often as the table’s limit allows, once unless its owner set another, and past that it is a split the person decides. The tally arrives later as a message from the acp plugin. Write the conclusion to stand on its own, with the dissent it overrules.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: text('The roundtable’s tab, as the ACP pane names it'),
        conclusion: text('What the table concludes'),
      },
      required: ['tab', 'conclusion'],
    },
    isDeferred: false,
  })
}

/** The answer to a tool call that names a tab the strip does not show. */
const noTab = (all: Parameters<typeof shownOf>[0], tab: string) =>
  `no tab is named "${tab}"; the tabs are ${shownOf(all).join(', ') || 'none'}.`

type On = Parameters<Register>[0]

/** A message to a tab, or to an agent, which opens a tab for it. */
function sending(on: On) {
  on('tool.run', { tool: 'mcp__acp__send' }, async ($, e) => {
    const { agent: to, message } = e
    try {
      const names = shownOf(await allOf($))
      const agents = await agentsOf($)
      if (!names.includes(to) && !agents.includes(to))
        return {
          deny: `no tab or agent is named "${to}"; the tabs are ${names.join(', ') || 'none'} and the agents are ${agents.join(', ')}.`,
        }
      const name = names.includes(to) ? to : await open($, to, false)
      await raise($)
      await start($, name, message, 'claude')

      return {
        result: `Sent to ${name}. Its reply will arrive as a message from the acp plugin; carry on meanwhile.`,
      }
    } catch (error) {
      return { deny: messageOf(error) }
    }
  }).catch(() => ({ deny: 'the acp mod could not send the message' }))
}

/** A fresh session of an agent, in the folder and mode named, with its first message. */
function starting(on: On) {
  on('tool.run', { tool: 'mcp__acp__start' }, async ($, e) => {
    try {
      const agents = await agentsOf($)
      if (!agents.includes(e.agent))
        return { deny: `no agent is named "${e.agent}"; the agents are ${agents.join(', ')}.` }
      const name = await open($, e.agent, !(await isHeld($)), e.cwd)
      await raise($)
      await sessionOf($, name)
      const all = await allOf($)
      const asked = e.mode ? actOn(all, name, `/mode ${e.mode}`) : undefined
      if (asked && asked.do !== 'set') {
        const modes = suggestionsOf({
          ...all,
          shown: name,
          draft: '/mode ',
          picked: 0,
          asking: null,
        }).map(one => one.label)
        return {
          deny: `${name} is open, but no mode matches "${e.mode}": its modes are ${modes.join(', ') || 'none'}. Nothing was sent.`,
        }
      }
      if (asked) await perform($, name, asked)
      if (e.message) await start($, name, e.message, 'claude')
      const view = await viewOf($, name)
      const mode = view?.settings?.mode
      const set = `${e.cwd ? ` in ${e.cwd}` : ''}${asked?.do === 'set' ? `, in its ${mode?.options.find(one => one.value === asked.value)?.name ?? asked.value} mode` : ''}`
      const sent = e.message
        ? ', and sent your message. Its reply will arrive as a message from the acp plugin; read it meanwhile with read.'
        : '. Message it with send.'

      return { result: `Started ${name}${set}${sent}` }
    } catch (error) {
      return { deny: messageOf(error) }
    }
  }).catch(() => ({ deny: 'the acp mod could not start the agent' }))
}

/** A roundtable seated and asked its question. */
function seating(on: On) {
  on('tool.run', { tool: 'mcp__acp__table' }, async ($, e) => {
    try {
      const agents = await agentsOf($)
      if (e.agents.length < 2 || e.agents.some(one => !agents.includes(one)))
        return { deny: `a roundtable needs two agents or more of ${agents.join(', ')}.` }
      const name = await seat($, e.agents, !(await isHeld($)))
      await raise($)
      await ask($, name, e.question, 'claude')

      return {
        result: `Seated ${name}: a roundtable of ${listed(e.agents)}. What they say will arrive as a message from the acp plugin once the table goes quiet.`,
      }
    } catch (error) {
      return { deny: messageOf(error) }
    }
  }).catch(() => ({ deny: 'the acp mod could not seat the roundtable' }))
}

/** A tab as Claude reads it. */
function reading(on: On) {
  on('tool.run', { tool: 'mcp__acp__read' }, async ($, e) => {
    const all = await allOf($)
    const view = shownOf(all).includes(e.tab) ? all.views[e.tab] : undefined

    // Read with what the tab has let go, from its journal: a message has one number, whichever way
    // it is asked for.
    return view
      ? { result: transcriptOf(e.tab, await whole($, view), e.from) }
      : { deny: noTab(all, e.tab) }
  }).catch(() => ({ deny: 'the acp mod could not read the tab' }))
}

/** A conclusion put to a quiet table's vote. */
function ruling(on: On) {
  on('tool.run', { tool: 'mcp__acp__verdict' }, async ($, e) => {
    try {
      const all = await allOf($)
      if (!shownOf(all).includes(e.tab)) return { deny: noTab(all, e.tab) }
      if (!e.conclusion.trim()) return { deny: 'a verdict needs its conclusion.' }
      await reseated($, e.tab)
      let put: ReturnType<typeof proposed> = { tabs: all, prompts: {} }
      await alter($, held => {
        put = proposed(held, e.tab, e.conclusion.trim())
        return put.tabs
      })
      if (put.error) return { deny: put.error }
      await deal($, put.prompts)

      return {
        result: `Put to the vote at ${e.tab}. The tally will arrive as a message from the acp plugin.`,
      }
    } catch (error) {
      return { deny: messageOf(error) }
    }
  }).catch(() => ({ deny: 'the acp mod could not put the verdict' }))
}

/** One of the pane's own commands, run on a tab. */
function running(on: On) {
  on('tool.run', { tool: 'mcp__acp__run' }, async ($, e) => {
    try {
      const all = await allOf($)
      if (!shownOf(all).includes(e.tab)) return { deny: noTab(all, e.tab) }
      const asked = actOn(all, e.tab, e.command.trim())
      if (asked.do === 'say') return { deny: asked.text || 'no command was given' }
      if (asked.do === 'send' || asked.do === 'full')
        return {
          deny: 'run takes one of the pane’s own commands, as /cancel, /close, /model, /effort, /mode or /tab; a message goes with send.',
        }
      if (asked.do === 'ask') {
        const choices = suggestionsOf({
          ...all,
          shown: e.tab,
          draft: '',
          picked: 0,
          asking: asked.what,
        })
        return {
          result: `The ${asked.what} of ${e.tab} is one of: ${choices.map(one => `${one.label}${one.detail ? ` (${one.detail})` : ''}`).join(', ')}.`,
        }
      }
      await perform($, e.tab, asked)

      return { result: `Ran ${e.command.trim()} on ${e.tab}.` }
    } catch (error) {
      return { deny: messageOf(error) }
    }
  }).catch(() => ({ deny: 'the acp mod could not run the command' }))
}

/** Claude's tools, each answered here once it is offered. */
export function tools(on: On) {
  sending(on)
  starting(on)
  seating(on)
  reading(on)
  ruling(on)
  running(on)
}
