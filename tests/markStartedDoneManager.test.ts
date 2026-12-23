import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import type { TargetDeps } from '../src/main/assistant/targets'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { ChatEvent, PermissionRequest, SessionSummary, Space } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { assistantText, resultError, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 232a (B2 to B4): a session marks the sessions it started Done. Fake SDK, temp folders, Test-* names only.

let dir: string
let cdb: DozerDb
let spaceB: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-mark-done-mgr-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  migrate(cdb.db, ALL_MIGRATIONS)
  spaceB = join(dir, 'space-b')
  mkdirSync(spaceB)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const NOT_STARTED = 'This session did not start that session. It can mark done only the nested and linked sessions it started.'
const WORKING = 'That session is working. Wait for it with wait_for_session, then mark it done.'
const WAITING = 'That session waits for the user. Ask the user to answer it or to mark it done.'
const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha', nestWithoutAsking: true }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const targets: TargetDeps = { spaces: () => [space(spaceB, 'space-b', 'p1')], profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
    copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
  }
  const h = createHarness(profiles, accounts, { sessionLinks: links, handover, assistant: { serverFor: () => ({ type: 'sdk', name: 'x', instance: {} }) as never, targets: () => targets } })
  holder.manager = h.manager
  return { ...h, links, profiles, accounts }
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const runOf = (h: H, id: string) => h.runs.find((r) => r.options.sessionId === id || r.options.resume === id)!
const get = (h: H, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
const childrenOf = (h: H, parentId: string): SessionSummary[] => h.manager.list().filter((s) => s.parentSessionId === parentId)
const linkedOf = (h: H, starterId: string): SessionSummary[] => h.manager.list().filter((s) => s.linkedFromSessionId === starterId)
const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const start = (h: H, title = 'Main task'): Promise<SessionSummary> => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: title })

async function finishTurn(h: H, id: string): Promise<void> {
  runOf(h, id).emit(assistantText(id, 'done'))
  runOf(h, id).emit(resultSuccess(id))
  await settle()
}

async function startNested(h: H, parentId: string, title = 'Fix tests'): Promise<SessionSummary> {
  const promise = h.manager.startNested(parentId, { title, prompt: 'p' })
  await settle()
  const card: PermissionRequest | undefined = h.requests(parentId).at(-1)
  if (card && card.autoAllowed === undefined) await h.manager.answer(parentId, card.id, { kind: 'allow_once' })
  expect((await promise).isError).toBe(false)
  await settle()
  return childrenOf(h, parentId).find((c) => c.title === title)!
}

async function startLinked(h: H, starterId: string, title = 'Smoke linked'): Promise<SessionSummary> {
  const promise = h.manager.startLinked(starterId, { title, prompt: 'hello', space: spaceB } as never)
  await settle()
  const card = h.requests(starterId).at(-1)
  if (card && card.autoAllowed === undefined) await h.manager.answer(starterId, card.id, { kind: 'allow_once' })
  expect((await promise).isError).toBe(false)
  await settle()
  return linkedOf(h, starterId).find((c) => c.title === title)!
}

describe('marking a started session done (B2, B3)', () => {
  it('a parent marks its idle nested child done', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    await finishTurn(h, c.id)
    expect(await h.manager.markStartedDone(p.id, c.id)).toEqual({ text: 'Marked done: "Fix tests".', isError: false })
    expect(get(h, c.id).status).toBe('done')
  })

  it('a starter marks its linked session in another space done', async () => {
    const h = setup()
    const s = await start(h)
    const l = await startLinked(h, s.id)
    await finishTurn(h, l.id)
    expect(await h.manager.markStartedDone(s.id, l.id)).toEqual({ text: 'Marked done: "Smoke linked".', isError: false })
    expect(get(h, l.id).status).toBe('done')
  })

  it('a child in error is marked done', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    runOf(h, c.id).emit(resultError(c.id))
    await settle()
    expect(get(h, c.id).status).toBe('error')
    expect((await h.manager.markStartedDone(p.id, c.id)).isError).toBe(false)
    expect(get(h, c.id).status).toBe('done')
  })

  it('an interrupted child is marked done', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    // Only a quit of the app leaves a session interrupted: the next start of the app reads it from the repository.
    h.repository.upsert({ ...get(h, c.id), status: 'interrupted' })
    const fresh = createHarness(h.profiles, h.accounts, { repository: h.repository })
    expect((await fresh.manager.markStartedDone(p.id, c.id)).isError).toBe(false)
    expect(h.repository.get(c.id)!.status).toBe('done')
  })

  it('a working child is refused and stays working', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    expect(get(h, c.id).status).toBe('working')
    expect(await h.manager.markStartedDone(p.id, c.id)).toEqual({ text: WORKING, isError: true })
    expect(get(h, c.id).status).toBe('working')
  })

  it('a waiting child is refused and stays waiting', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    void runOf(h, c.id).requestPermission('Bash', { command: 'ls' })
    await settle()
    expect(get(h, c.id).status).toBe('waiting')
    expect(await h.manager.markStartedDone(p.id, c.id)).toEqual({ text: WAITING, isError: true })
    expect(get(h, c.id).status).toBe('waiting')
  })

  it('an already done child is a success without a new notice', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    await finishTurn(h, c.id)
    await h.manager.markDone(c.id)
    const before = notices(h.events(c.id)).length
    expect(await h.manager.markStartedDone(p.id, c.id)).toEqual({ text: 'That session was already marked done.', isError: false })
    expect(notices(h.events(c.id))).toHaveLength(before)
  })

  it('an unrelated session is refused and unchanged', async () => {
    const h = setup()
    const s = await start(h)
    const u = await start(h, 'Other')
    await finishTurn(h, u.id)
    expect(await h.manager.markStartedDone(s.id, u.id)).toEqual({ text: NOT_STARTED, isError: true })
    expect(get(h, u.id).status).toBe('idle')
  })

  it('a sibling cannot mark a sibling, and a child cannot mark its parent', async () => {
    const h = setup()
    const p = await start(h)
    const c1 = await startNested(h, p.id, 'One')
    const c2 = await startNested(h, p.id, 'Two')
    await finishTurn(h, c2.id)
    await finishTurn(h, p.id)
    expect(await h.manager.markStartedDone(c1.id, c2.id)).toEqual({ text: NOT_STARTED, isError: true })
    expect(await h.manager.markStartedDone(c1.id, p.id)).toEqual({ text: NOT_STARTED, isError: true })
    expect(get(h, c2.id).status).toBe('idle')
    expect(get(h, p.id).status).not.toBe('done')
  })

  it('the starter itself, and a session it continues, are "this session"', async () => {
    const h = setup()
    const p = await start(h)
    await finishTurn(h, p.id)
    const p2 = await h.manager.continueOnAccount(p.id, 'pb')
    const itself = { text: 'That link is this session itself.', isError: true }
    expect(await h.manager.markStartedDone(p2.id, p2.id)).toEqual(itself)
    expect(await h.manager.markStartedDone(p2.id, p.id)).toEqual(itself)
  })

  it('the continuation of a starter marks what the starter started', async () => {
    const h = setup()
    const p = await start(h)
    const l = await startLinked(h, p.id)
    await finishTurn(h, l.id)
    await finishTurn(h, p.id)
    const p2 = await h.manager.continueOnAccount(p.id, 'pb')
    expect((await h.manager.markStartedDone(p2.id, l.id)).isError).toBe(false)
    expect(get(h, l.id).status).toBe('done')
  })

  it('a link to a target that was continued marks its newest continuation', async () => {
    const h = setup()
    const s = await start(h)
    const l = await startLinked(h, s.id)
    await finishTurn(h, l.id)
    const l2 = await h.manager.continueOnAccount(l.id, 'pb')
    expect(l2.linkedFromSessionId).toBeUndefined()
    expect(await h.manager.markStartedDone(s.id, l.id)).toEqual({ text: 'Marked done: "Smoke linked".', isError: false })
    expect(get(h, l2.id).status).toBe('done')
  })

  it('an unknown id no longer exists', async () => {
    const h = setup()
    const p = await start(h)
    expect(await h.manager.markStartedDone(p.id, '00000000-0000-4000-8000-000000000000')).toEqual({ text: 'That session no longer exists in Dozer.', isError: true })
  })

  it('leaves a trace naming the starter before the done status', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    await finishTurn(h, c.id)
    await h.manager.markStartedDone(p.id, c.id)
    const events = h.events(c.id)
    const [notice, status] = events.slice(-2)
    expect(notice).toMatchObject({ type: 'notice', level: 'info', text: `Marked done by "${get(h, p.id).title}" (${sessionLinkOf(p.id)}).` })
    expect(status).toMatchObject({ type: 'status', status: 'done' })
  })

  it('a target that is not in memory is marked done', async () => {
    const h = setup()
    const p = await start(h)
    const c = await startNested(h, p.id)
    await finishTurn(h, c.id)
    await finishTurn(h, p.id)
    const fresh = createHarness(h.profiles, h.accounts, { repository: h.repository })
    expect((await fresh.manager.markStartedDone(p.id, c.id)).isError).toBe(false)
    expect(h.repository.get(c.id)!.status).toBe('done')
  })

  it('marking one of five open children done frees a slot under the cap', async () => {
    const h = setup()
    const p = await start(h)
    const children: SessionSummary[] = []
    for (const n of [1, 2, 3, 4, 5]) children.push(await startNested(h, p.id, `Child ${n}`))
    expect((await h.manager.startNested(p.id, { title: 'Sixth', prompt: 'p' })).isError).toBe(true)
    await finishTurn(h, children[0]!.id)
    expect((await h.manager.markStartedDone(p.id, children[0]!.id)).isError).toBe(false)
    await startNested(h, p.id, 'Sixth')
    expect(childrenOf(h, p.id)).toHaveLength(6)
  })
})
