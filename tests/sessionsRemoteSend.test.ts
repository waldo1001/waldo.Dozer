import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { Account, ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import type { LinkMethod, RemoteLinksPort } from '../src/shared/remoteLinks'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 258c (B6): a message to a session on another computer, over a fake RemoteLinksPort.

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-remote-send-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const THERE = '0b7c1111-2222-4333-8444-555566667777'
const LINK = `${sessionLinkOf(THERE)}@Mini`
const PEEK = { id: THERE, title: 'Receiver', accountLabel: 'Test-Gamma', provider: 'Claude', projectPath: '/Users/x/proj' }
const SENT = { text: `Sent to "Receiver": ${LINK}. It was idle and started a turn.`, isError: false }

function setup(account: Partial<Account> = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', ...account })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const answers: Partial<Record<LinkMethod, unknown>> = { peek: PEEK, send: SENT }
  const call = vi.fn(async (_name: string, method: LinkMethod, _payload: unknown): Promise<unknown> => answers[method])
  const port: RemoteLinksPort = {
    computers: () => [{ name: 'Mini', connected: true, note: null }],
    find: (name) => (name.toLowerCase() === 'mini' ? 'Mini' : null),
    call,
    onUp: () => () => undefined
  }
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, remoteLinks: port })
  holder.manager = h.manager
  return { ...h, grants, call, answers }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const events = (h: H, id: string): ChatEvent[] => h.events(id)
const notices = (h: H, id: string) => events(h, id).flatMap((e) => (e.type === 'notice' ? [e] : []))
const resolved = (h: H, id: string) => events(h, id).filter((e) => e.type === 'permission_resolved')
const methods = (h: H): LinkMethod[] => h.call.mock.calls.map((c) => c[1])
const start = (h: H, title: string): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })

async function send(h: H, senderId: string, message = 'please say hello', link = LINK) {
  const before = h.requests(senderId).length
  const promise = h.manager.sendToSession(senderId, { link, message })
  await settle()
  const cards = h.requests(senderId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}
async function sendAllowed(h: H, senderId: string, message = 'please say hello', kind: 'allow_once' | 'allow_session' = 'allow_once') {
  const { promise, request } = await send(h, senderId, message)
  if (request && !request.autoAllowed) await h.manager.answer(senderId, request.id, { kind })
  return { out: await promise, request }
}

describe('the card for another computer (B6.3)', () => {
  it('names the computer; Allow calls send once; the result is the port text; the sender may read it', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    const token = `sk-ant-oat01-${'a'.repeat(40)}`
    const { promise, request } = await send(h, sender.id, `  key ${token}  `)
    expect(request!.toolName).toBe('mcp__dozer-links__send_to_session')
    expect(request!.input).toEqual({ link: LINK, title: 'Receiver', message: expect.not.stringContaining(token), computer: 'Mini' })
    expect(request!.decisionReason).toBe('Sends this message to "Receiver" on Mini, on Test-Gamma (Claude), in /Users/x/proj. It runs on that computer and that subscription, and this session may read that session afterwards.')
    expect(request!.offersSession).toBe(true)
    expect(methods(h)).toEqual(['peek'])
    await h.manager.answer(sender.id, request!.id, { kind: 'allow_once' })
    expect(await promise).toEqual(SENT)
    expect(methods(h)).toEqual(['peek', 'send'])
    expect(h.call.mock.calls[1]![0]).toBe('Mini')
    expect(h.call.mock.calls[1]![2]).toEqual({ id: THERE, senderId: sender.id, senderTitle: 'Sender', message: (request!.input as { message: string }).message })
    expect(h.grants.has(sender.id, THERE)).toBe(true)
  })

  it('tells the sender once that it may read the session', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    await sendAllowed(h, sender.id)
    await sendAllowed(h, sender.id)
    expect(notices(h, sender.id).map((n) => n.text)).toEqual(['This session can now read "Receiver" on Mini (Test-Gamma, Claude). What it reads goes to this session\'s subscription.'])
  })

  it('a refusal of the other computer is the result: no card for a peek refusal, no grant for a send refusal', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    h.answers.peek = { text: 'That session is marked done. Ask the user to reopen it.', isError: true }
    const first = await send(h, sender.id)
    expect(first.request).toBeUndefined()
    expect(await first.promise).toEqual({ text: 'That session is marked done. Ask the user to reopen it.', isError: true })
    expect(methods(h)).toEqual(['peek'])
    h.answers.peek = PEEK
    h.answers.send = { text: 'That session no longer exists in Dozer.', isError: true }
    const { out } = await sendAllowed(h, sender.id)
    expect(out).toEqual({ text: 'That session no longer exists in Dozer.', isError: true })
    expect(h.grants.has(sender.id, THERE)).toBe(false)
  })

  it('a call that fails is the result, and Deny sends nothing', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    h.call.mockRejectedValueOnce(new Error('Mini did not answer.'))
    expect(await (await send(h, sender.id)).promise).toEqual({ text: 'Mini did not answer.', isError: true })
    const { promise, request } = await send(h, sender.id)
    await h.manager.answer(sender.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this message.', isError: true })
    expect(methods(h)).toEqual(['peek', 'peek'])
  })
})

describe('the card is skipped (B6.4)', () => {
  it('by the account switch, with the line in the log; the sixth send in a row shows the card', async () => {
    const h = setup({ nestWithoutAsking: true })
    const sender = await start(h, 'Sender')
    for (let i = 1; i <= 5; i++) {
      const { out, request } = await sendAllowed(h, sender.id)
      expect(request!.autoAllowed).toBe('account')
      expect(out).toEqual(SENT)
    }
    expect(resolved(h, sender.id)).toHaveLength(5)
    const sixth = await send(h, sender.id)
    expect(sixth.request!.autoAllowed).toBeUndefined()
    expect(methods(h).filter((m) => m === 'send')).toHaveLength(5)
    await h.manager.answer(sender.id, sixth.request!.id, { kind: 'allow_once' })
    await sixth.promise
    // The answered card starts the count again.
    expect((await sendAllowed(h, sender.id)).request!.autoAllowed).toBe('account')
  })

  it('by the session grant after Allow for this session', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    await sendAllowed(h, sender.id, 'one', 'allow_session')
    expect((await sendAllowed(h, sender.id, 'two')).request!.autoAllowed).toBe('session')
  })

  it('never for an Assistant chat, which is offered no session grant', async () => {
    const h = setup({ nestWithoutAsking: true })
    const chat = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })
    const { request } = await send(h, chat.id)
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.offersSession).toBeFalsy()
    expect(methods(h)).toEqual(['peek'])
  })
})

describe('which links go where (B6.1, B6.2)', () => {
  it('a computer that is not connected answers so and calls nothing', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    const { promise, request } = await send(h, sender.id, 'hello', `${sessionLinkOf(THERE)}@Nope`)
    expect(request).toBeUndefined()
    expect(await promise).toEqual({ text: 'No computer called "Nope" is connected. Call list_sessions to see the connected computers.', isError: true })
    expect(h.call).not.toHaveBeenCalled()
  })

  it('a text that is no link names both forms; a plain link stays on this computer', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    expect((await h.manager.sendToSession(sender.id, { link: 'Receiver', message: 'x' })).text).toBe('That is not a session link. A link looks like dozer://session/<id>, or dozer://session/<id>@<computer> for another computer.')
    expect((await h.manager.sendToSession(sender.id, { link: sessionLinkOf(THERE), message: 'x' })).text).toBe('That session no longer exists in Dozer.')
    expect(h.call).not.toHaveBeenCalled()
  })

  it('an empty message is refused before anything is asked of the other computer', async () => {
    const h = setup()
    const sender = await start(h, 'Sender')
    expect((await h.manager.sendToSession(sender.id, { link: LINK, message: '   ' })).text).toBe('Give a message of 1 to 20000 characters.')
    expect(h.call).not.toHaveBeenCalled()
    runOf(h, sender.id).emit(resultSuccess(sender.id))
  })
})
