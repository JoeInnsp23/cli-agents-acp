// usage: node bridge.mjs [folder to make its own in]
// Holds one stdio ACP connection per session and serves it as HTTP on a Unix socket, since a mod
// can write to a child's stdin only once. Prints `listening <socket path>` when ready.
import { methods } from '@agentclientprotocol/sdk'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { AGENTS, open } from './opening.mjs'
import {
  CATEGORIES,
  KILL_MS,
  Refusal,
  answer,
  children,
  close,
  eventsAfter,
  gone,
  prompt,
  sessions,
  set,
} from './sessions.mjs'

async function route(method, url, read, hasLeft) {
  const { pathname, searchParams } = new URL(url, 'http://bridge')
  const [, root, id, action] = pathname.split('/')
  if (method === 'GET' && root === 'agents') return [200, { agents: Object.keys(AGENTS) }]
  if (root !== 'sessions') throw new Refusal(404, 'not found')
  if (method === 'POST' && !id) return [200, await open(await read(), hasLeft)]
  const after = Number(searchParams.get('after') ?? 0)
  // A closed session answers only for what of its events has not been read.
  const closed =
    method === 'GET' && action === 'events' && gone.get(id)?.events.length > after
      ? gone.get(id)
      : undefined
  const session = sessions.get(id) ?? closed
  if (!session) throw new Refusal(404, `no session ${id}`)
  if (method === 'GET' && action === 'events') return [200, await eventsAfter(session, after)]
  if (method === 'DELETE' && !action) return [200, close(session) ?? {}]
  if (method !== 'POST') throw new Refusal(404, 'not found')
  const body = await read()
  if (action === 'prompt') return [202, prompt(session, body.text) ?? {}]
  if (action === 'permission') return [200, answer(session, body) ?? {}]
  // Answered with what the session is now set to: an agent can take a setting other than the one
  // asked.
  if (action in CATEGORIES)
    return [200, (await set(session, action, body.value)) ?? { settings: session.settings }]
  if (action === 'cancel') {
    // ACP has the client answer every open permission request as cancelled when it cancels a turn.
    for (const [requestId] of session.permissions) answer(session, { requestId })
    await session.agent.notify(methods.agent.session.cancel, { sessionId: session.sessionId })
    return [200, {}]
  }
  throw new Refusal(404, 'not found')
}

const server = http.createServer(async (request, response) => {
  const read = async () => {
    let text = ''
    for await (const chunk of request) text += chunk
    return text ? JSON.parse(text) : {}
  }
  const [status, body] = await route(
    request.method,
    request.url,
    read,
    () => response.destroyed,
  ).catch(error => [error.status ?? 500, { error: String(error?.message ?? error) }])
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
})

// The socket sits in a folder of the bridge's own, made for its user alone under the folder it is
// given: whoever can reach the socket can answer a permission request.
export const folder = fs.mkdtempSync(path.join(process.argv[2] || os.tmpdir(), 'acp-'))
const socket = path.join(folder, 's')
export function stop() {
  for (const child of children) child.kill()
  // Asked, then made to: a moment for those that go when asked, and none is left behind.
  setTimeout(
    () => {
      for (const child of children) child.kill('SIGKILL')
      fs.rmSync(folder, { recursive: true, force: true })
      process.exit(0)
    },
    children.size ? KILL_MS : 0,
  )
}
// A socket that cannot be made, as under a temp folder whose path is too long for one, takes the
// folder with it.
server.on('error', error => {
  console.error(`the bridge could not listen at ${socket}: ${error.message}`)
  fs.rmSync(folder, { recursive: true, force: true })
  process.exit(1)
})
server.listen(socket, () => {
  fs.chmodSync(socket, 0o600)
  console.log(`listening ${socket}`)
})
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
