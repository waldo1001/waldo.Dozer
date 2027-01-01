import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { NEST_TOOL } from '../src/main/sessionLinks/server'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import type { Account, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 262a (B2 to B4, T5 to T9): an account's list lets the sessions of other accounts start and message without a card. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
let spaceB: string
let spaceC: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-cross-allow-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  spaceC = join(dir, 'space-c')
  mkdirSync(spaceB)
  mkdirSync(spaceC)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const ASSISTANT_CONFIG = { type: 'sdk', name: ASSISTANT_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const GONE_TEXT = 'That account no longer lets this account start sessions without asking. Try again.'
const SEND = 'mcp__dozer-links__send_to_session'

const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })

/** Account a1 (the starter's, profile p1) and account b1 (the target, profile pb, default of space-c). */
function setup(over: { a1?: Partial<Account>; b1?: Partial<Account> } = {}) {
  const accounts = [
    makeAccount({ id: 'a1', label: 'Test-Alpha', ...over.a1 }),
    makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude', ...over.b1 })
  ]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const spaces = [space(spaceB, 'space-b', 'p1'), space(spaceC, 'space-c', 'pb')]
  const targets: TargetDeps = { spaces: () => spaces, profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, assistant: { serverFor: () => ASSISTANT_CONFIG, targets: () => targets } })
  holder.manager = h.manager
  return { ...h, accounts }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const session = (h: H, title: string, profileId = 'p1'): Promise<SessionSummary> => h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: title })
const linkedOf = (h: H, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)
const pendingOf = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)

/** The linked start on the other account (space-c); `request` is the card that was raised or left, if any. */
async function link(h: H, starterId: string) {
  const before = h.requests(starterId).length
  const promise = h.manager.startLinked(starterId, { title: 'Smoke linked', prompt: 'hello', space: spaceC })
  await settle()
  const cards = h.requests(starterId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

async function send(h: H, senderId: string, receiverId: string, message: string) {
  const before = h.requests(senderId).length
  const promise = h.manager.sendToSession(senderId, { link: sessionLinkOf(receiverId), message })
  await settle()
  const cards = h.requests(senderId)
  const request: PermissionRequest | undefined = cards.length > before ? cards.at(-1) : undefined
  return { promise, request }
}

describe('a linked start on another account (B3)', () => {
  it('T5: the target account lists the starter: no card, a resolved line, the session runs on the target account', async () => {
    const h = setup({ b1: { allowedFromAccounts: ['a1'] } })
    const s = await session(h, 'Main task')
    const { promise, request } = await link(h, s.id)
    expect(request).toMatchObject({ autoAllowed: 'otherAccount', toolName: NEST_TOOL })
    expect(pendingOf(h, s.id)).toHaveLength(0)
    const out = await promise
    expect(out.isError).toBe(false)
    const events = h.events(s.id)
    const at = events.findIndex((e) => e.type === 'permission_request' && e.request.id === request!.id)
    expect(events[at + 1]).toMatchObject({ type: 'permission_resolved', requestId: request!.id, answer: { kind: 'allow_once' } })
    expect(linkedOf(h, s.id)[0]).toMatchObject({ profileId: 'pb', accountId: 'b1', projectPath: spaceC })
  })

  it('T6: without the entry the starter account switch does not count: the card is raised with no session offer, Deny refuses', async () => {
    const h = setup({ a1: { nestWithoutAsking: true } })
    const s = await session(h, 'Main task')
    const { promise, request } = await link(h, s.id)
    expect(request).toBeDefined()
    expect(request!.autoAllowed).toBeUndefined()
    expect(request!.offersSession).not.toBe(true)
    expect(pendingOf(h, s.id)).toHaveLength(1)
    await h.manager.answer(s.id, request!.id, { kind: 'deny' })
    expect(await promise).toEqual({ text: 'The user did not allow this linked session.', isError: true })
    expect(linkedOf(h, s.id)).toHaveLength(0)
  })

  it('T7: the entry is removed while the start waits: it is refused and nothing starts', async () => {
    const h = setup({ b1: { allowedFromAccounts: ['a1'] } })
    const s = await session(h, 'Main task')
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    let counts = 0
    const inner = h.manager as unknown as { othersConnected: () => boolean; capElsewhere: () => Promise<{ no: null; seen: null }> }
    inner.othersConnected = () => true
    inner.capElsewhere = async () => {
      if (++counts === 2) await held
      return { no: null, seen: null }
    }
    const { promise, request } = await link(h, s.id)
    expect(counts).toBe(2)
    expect(request).toMatchObject({ autoAllowed: 'otherAccount' })
    h.accounts[1]!.allowedFromAccounts = []
    release()
    expect(await promise).toEqual({ text: GONE_TEXT, isError: true })
    expect(linkedOf(h, s.id)).toHaveLength(0)
  })
})

describe('a message to another account (B4)', () => {
  it('T8: the target account lists the sender: five sends go without a card, the sixth raises it', async () => {
    const h = setup({ b1: { allowedFromAccounts: ['a1'] } })
    const sender = await session(h, 'Sender', 'p1')
    const receiver = await session(h, 'Receiver', 'pb')
    for (let i = 1; i <= 5; i++) {
      const r = await send(h, sender.id, receiver.id, `message ${i}`)
      expect(r.request).toMatchObject({ autoAllowed: 'otherAccount', toolName: SEND })
      expect((await r.promise).isError).toBe(false)
    }
    const sixth = await send(h, sender.id, receiver.id, 'message 6')
    expect(sixth.request?.autoAllowed).toBeUndefined()
    expect(sixth.request?.offersSession).not.toBe(true)
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    await h.manager.answer(sender.id, sixth.request!.id, { kind: 'deny' })
    await sixth.promise
  })

  it('T8: without the entry the first send raises the card', async () => {
    const h = setup({ a1: { nestWithoutAsking: true, allowedFromAccounts: ['b1'] } })
    const sender = await session(h, 'Sender', 'p1')
    const receiver = await session(h, 'Receiver', 'pb')
    const first = await send(h, sender.id, receiver.id, 'one')
    expect(first.request).toBeDefined()
    expect(first.request!.autoAllowed).toBeUndefined()
    expect(pendingOf(h, sender.id)).toHaveLength(1)
    await h.manager.answer(sender.id, first.request!.id, { kind: 'deny' })
    await first.promise
  })

  it('T9: an Assistant sender gets the card in spite of the entry', async () => {
    const h = setup({ b1: { allowedFromAccounts: ['a1'] } })
    const receiver = await session(h, 'Receiver', 'pb')
    const assistant = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })
    const r = await send(h, assistant.id, receiver.id, 'from the assistant')
    expect(r.request).toBeDefined()
    expect(r.request!.autoAllowed).toBeUndefined()
    expect(pendingOf(h, assistant.id)).toHaveLength(1)
    await h.manager.answer(assistant.id, r.request!.id, { kind: 'deny' })
    await r.promise
  })
})
