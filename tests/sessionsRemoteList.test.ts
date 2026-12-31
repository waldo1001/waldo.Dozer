import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRemoteLinks } from '../src/main/remote/linkCalls'
import type { PeerSource } from '../src/main/remote/peers'
import type { SessionManager } from '../src/main/sessions/manager'
import { createRemoteServe } from '../src/main/sessionLinks/remoteServe'
import { linkHandlersOf, linkInstructions, linkServer } from '../src/main/sessionLinks/server'
import type { LinkService } from '../src/main/sessionLinks/service'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteLinksPort } from '../src/shared/remoteLinks'
import { SENDER_TOKEN, sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258c (B5, B6.8): `list_sessions` with a block per computer.

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-list-')))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const THERE = '0b7c1111-2222-4333-8444-555566667777'
/** What the other computer answers, as it crosses: its own links carry the sender token. */
const ROWS = `Open Dozer sessions (1). Listing them gives no access to read them.\n- "Far" ${sessionLinkOf(THERE)}@${SENDER_TOKEN} | idle`

function setup(remoteLinks?: RemoteLinksPort) {
  const holder: { manager?: SessionManager } = {}
  const h = createHarness([makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })], [makeAccount({ id: 'a1', label: 'Test-Alpha' })], remoteLinks ? { remoteLinks } : {})
  holder.manager = h.manager
  return h
}
const start = async (h: ReturnType<typeof setup>, title: string): Promise<SessionSummary> => {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })
  await flush()
  return s
}

function port(entries: string[], live: string[], send: (key: string) => Promise<unknown>) {
  const sources: PeerSource[] = live.map((name) => ({ key: `entry:${name}`, kind: 'entry', name, announced: name, since: 1 }))
  return createRemoteLinks({ sources: () => sources, entries: () => entries.map((name) => ({ id: name, name })), send: (key) => send(key), setTimer: () => () => undefined })
}

describe('the list with other computers (B5)', () => {
  it('has the local block, the block of a connected computer with its links named, and a line for one that is not', async () => {
    const send = vi.fn(async () => ({ text: ROWS, isError: false }))
    const h = setup(port(['Mini', 'Old'], ['Mini'], send))
    const reader = await start(h, 'Reader')
    await start(h, 'Near')
    const out = await h.manager.listSessions(reader.id)
    expect(out.isError).toBe(false)
    const [local, mini, old] = out.text.split('\n\n')
    expect(local).toContain('Open Dozer sessions (1).')
    expect(local).toContain('"Near"')
    expect(mini).toBe(`On Mini:\nOpen Dozer sessions (1). Listing them gives no access to read them.\n- "Far" ${sessionLinkOf(THERE)}@Mini | idle`)
    expect(old).toBe('On Old: not connected.')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('a call that fails and a computer with the switch off each say so', async () => {
    const h = setup(port(['Mini', 'Shut'], ['Mini', 'Shut'], async (key) => (key === 'entry:Mini' ? Promise.reject(new Error('The connection to Mini was lost.')) : { off: true })))
    const reader = await start(h, 'Reader')
    expect((await h.manager.listSessions(reader.id)).text).toBe(
      'No other open Dozer sessions.\n\nOn Mini: The connection to Mini was lost.\n\nOn Shut: Shut does not let other computers reach its sessions. Turn on "Let sessions on my other computers reach sessions here" in its Settings.'
    )
  })

  it('a clash shows its note', async () => {
    const note = 'Two connected computers are called "Mini". Only the first can be reached.'
    const h = setup({ computers: () => [{ name: 'Mini', connected: false, note }], find: () => null, call: vi.fn(), onUp: () => () => undefined })
    const reader = await start(h, 'Reader')
    expect((await h.manager.listSessions(reader.id)).text).toBe(`No other open Dozer sessions.\n\nOn Mini: ${note}`)
  })

  it('without a computer the list is as it was', async () => {
    const h = setup(port([], [], async () => undefined))
    const reader = await start(h, 'Reader')
    expect((await h.manager.listSessions(reader.id)).text).toBe('No other open Dozer sessions.')
  })

  it('the list another computer asks for holds only the sessions here, and asks nobody', async () => {
    const send = vi.fn(async () => ({ text: ROWS, isError: false }))
    const h = setup(port(['Mini'], ['Mini'], send))
    await start(h, 'Near')
    const serve = createRemoteServe({ manager: () => h.manager, targets: () => undefined })
    const out = (await serve('Mini', 'list', {})) as { text: string }
    expect(out.text).toContain('"Near"')
    expect(out.text).not.toContain('On Mini')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('the tool texts (B6.8)', () => {
  const tools = () => {
    const config = linkServer({} as LinkService, 'me', { nest: false, message: true })
    expect(linkHandlersOf(config)?.send).toBeDefined()
    return (config.instance as unknown as { _registeredTools: Record<string, { description: string }> })._registeredTools
  }

  it('the send and list descriptions know about other computers', () => {
    expect(tools()['send_to_session']!.description.endsWith(' A link ending in @<computer> is a session on another computer.')).toBe(true)
    expect(tools()['list_sessions']!.description).toBe(
      'List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.'
    )
  })

  it('the instructions say it after their first sentence', () => {
    expect(linkInstructions({ nest: false })).toContain('never SendMessage or ListAgents. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session')
  })
})
