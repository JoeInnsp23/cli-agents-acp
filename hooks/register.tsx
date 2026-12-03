import type { EngineInterface, Register } from 'claude-code'

import { agentsOf, messageOf } from './bridge'
import { pane } from './pane'
import { allOf, alter, here, PANE, raise } from './state'
import { end, send } from './sessions'
import { limited, open, past, revive, seat } from './opening'
import { perform } from './acts'
import { offer, tools } from './tools'
import { listed, reloaded, turned } from './view'

type Said = { text: string }

/** `/acp allow on|off`: whether an agent's requests are allowed without asking. */
async function allowed($: EngineInterface, isOn: boolean): Promise<Said> {
  await $.store.set('allow', isOn)
  return {
    text: isOn
      ? 'What an agent asks leave for is now allowed without asking, unless it removes or discards something; each is noted in its tab. No list of such commands is complete. /acp allow off goes back to asking.'
      : 'You are asked about every request an agent makes again.',
  }
}

/** `/acp on|off`: whether Claude has the tools in every session the person sits at. */
async function offered($: EngineInterface, isOn: boolean): Promise<Said> {
  await $.store.set('on', isOn)
  if (!isOn)
    return {
      text: 'Claude now has the ACP tools only in a session where /acp is typed. This session keeps them.',
    }
  await offer($)
  return {
    text: 'The ACP tools are on in every session you sit at from now: Claude can start agents in the pane without /acp being typed. /acp off stops that.',
  }
}

/** `/acp sessions [number]`: the earlier sessions kept for this folder, listed, or one reopened. */
async function earlier($: EngineInterface, which?: string): Promise<Said> {
  const { metas, list } = await past($)
  const meta = metas[Number(which) - 1]
  if (!which)
    return {
      text: list
        ? `Earlier sessions in this folder:\n${list}\n/acp sessions and a number reopens one.`
        : 'No earlier session is kept for this folder.',
    }
  if (!meta) return { text: `there is no earlier session ${which}: /acp sessions lists them.` }
  const reopened = await revive($, meta)
  await offer($)
  await raise($, { focus: true })
  return { text: `${reopened} is back in the ACP pane as it was left.` }
}

/** `/acp files`: the files tab, which needs no agent, and so no bridge. */
async function filed($: EngineInterface, name: string): Promise<Said> {
  const failure = await perform($, name, { do: 'files' }).then(() => '', messageOf)
  await raise($, { focus: true })
  return {
    text: failure
      ? `The files tab could not ask git: ${failure}`
      : 'The files tab is in the ACP pane.',
  }
}

/** `/acp table`: the agents named lead; what follows the last of them is the question. */
async function tabled($: EngineInterface, agents: string[], rest: string[]): Promise<Said> {
  const strangers = rest.findIndex(one => !agents.includes(one))
  const seats = strangers < 0 ? rest : rest.slice(0, strangers)
  if (seats.length < 2)
    return {
      text: `a roundtable needs two agents or more: /acp table <agent> <agent> … [question]; the agents are ${agents.join(', ')}.`,
    }
  const name = await seat($, seats, true)
  await offer($)
  await raise($, { focus: true })
  void send($, name, rest.slice(seats.length).join(' '))
  return { text: `${name} is in the ACP pane: a roundtable of ${listed(seats)}.` }
}

/** `/acp` alone: a pane the person closed comes back on the tab it showed; an open one turns to the
 * next. */
async function turnedTo($: EngineInterface): Promise<Said> {
  if ((await $.ui.panes()).some(one => one.id === PANE)) await alter($, all => turned(all, 1))
  await raise($, { focus: true })
  return { text: `Showing ${(await allOf($)).shown}.` }
}

/** `/acp <agent> [prompt]`: a new session in a tab of its own. */
async function opened($: EngineInterface, agent: string, prompt: string): Promise<Said> {
  const name = await open($, agent, true)
  await offer($)
  await raise($, { focus: true })
  void send($, name, prompt)
  return { text: `${name} is in the ACP pane.` }
}

export const register: Register = (on, options) => {
  limited(options)
  on('session.start', async ($, e, next) => {
    here(e.cwd)
    await $.command.register({
      name: 'acp',
      description: 'Talk to ACP coding agents in a pane beside the chat, a tab per session',
      argumentHint:
        '[agent [prompt] | table agents… [question] | files | sessions [number] | close | on | off | allow on|off]',
    })
    // In every session the person sits at once /acp on was typed, and in one that had the tools
    // before this reload.
    const hadThem = async () => (await $.tool.list()).some(tool => tool.name === 'mcp__acp__send')
    if (e.isInteractive && ((await $.store.get('on')) === true || (await hadThem()))) await offer($)
    // A reload runs this again with the bridge gone: what was said stays, the sessions do not.
    await alter($, all => ({
      ...all,
      draft: '',
      picked: 0,
      asking: null,
      views: Object.fromEntries(
        Object.entries(all.views).map(([name, view]) => [name, reloaded(view)]),
      ),
    }))

    return next(e)
  })

  on('command.run', { command: 'acp' }, async ($, e) => {
    const [word = '', ...rest] = e.args.trim().split(/\s+/)
    const name = (await allOf($)).shown
    if (word === 'allow' && (rest[0] === 'on' || rest[0] === 'off'))
      return allowed($, rest[0] === 'on')
    if (word === 'on' || word === 'off') return offered($, word === 'on')
    if (word === 'sessions') return earlier($, rest[0])
    if (word === 'files') return filed($, name)
    try {
      const agents = await agentsOf($)
      const usage = `the agents are ${agents.join(', ')}. /acp alone shows the next tab, /acp close ends the one shown.`
      if (word === 'close') {
        if (name) await end($, name)
        return { text: name ? `Ended ${name}.` : 'No session is open.' }
      }
      if (word === '' && !name) return { text: `usage: /acp <agent> [prompt]; ${usage}` }
      if (word === 'table') return await tabled($, agents, rest)
      if (word !== '' && !agents.includes(word))
        return { text: `unknown agent "${word}"; ${usage}` }
    } catch (error) {
      return { text: messageOf(error) }
    }
    return word === '' ? turnedTo($) : opened($, word, rest.join(' '))
  })

  tools(on)
  pane(on)
}
