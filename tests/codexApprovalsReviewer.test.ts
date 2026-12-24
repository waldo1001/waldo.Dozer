import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RpcError } from '../src/main/codex/rpc'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { AUTO_REVIEW_NOTICE, createCodexRunner, type CodexRunner } from '../src/main/sessions/codex/runner'
import type { CodexHost } from '../src/main/sessions/codex/host'
import { paramsForMode, sandboxModeFor, threadModeParams, type CodexRunMode } from '../src/main/sessions/codex/threadParams'
import type { UserInput } from '../src/main/sessions/codex/translate'
import type { SessionManager } from '../src/main/sessions/manager'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { codexAccount, codexHarness, until } from './fakes/codexHarness'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'

// Slice 233 (decisions 2645-2649): Dozer names the reviewer `user` on every thread/start and thread/resume, and warns once if Codex
// ever reviews an approval by itself. Fakes and temp folders only.

const text = (value: string): UserInput[] => [{ type: 'text', text: value, text_elements: [] }]

function rig(options: { summary?: Partial<SessionSummary>; script?: Partial<ThreadScript> } = {}) {
  const summary: SessionSummary = {
    id: 's1',
    profileId: 'p1',
    accountId: 'x1',
    projectPath: '/tmp/project',
    title: 'T',
    titleSource: 'first_message',
    origin: 'dozer',
    status: 'working',
    waitingKind: null,
    unread: false,
    needsMeSince: null,
    model: null,
    permissionMode: 'default',
    codexMode: 'workspace',
    startedAt: '2026-12-24T10:00:00.000Z',
    endedAt: null,
    turns: 0,
    ...options.summary
  }
  const log = { appended: [] as ChatEvent[], notices: [] as Array<{ level: string; text: string }> }
  const host: CodexHost = {
    summary: () => summary,
    append: (event) => void log.appended.push(event),
    turnResult: () => undefined,
    apply: () => undefined,
    notice: (level, noticeText) => void log.notices.push({ level, text: noticeText }),
    update: (changes) => void Object.assign(summary, changes),
    requestPermission: () => new Promise(() => undefined),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle }> = []
  const runner: CodexRunner = createCodexRunner({
    host,
    account: codexAccount,
    version: '9.9.9',
    connect: () => {
      const fake = createFakeCodex()
      fakes.push({ fake, threads: scriptThreads(fake, options.script) })
      return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
    }
  })
  return { runner, log, fakes, first: () => fakes[0]! }
}

describe('B1: threadModeParams', () => {
  it.each(['workspace', 'readOnly', 'plan', 'chat'] satisfies CodexRunMode[])('%s: the reviewer is the user, sandbox and approval policy as before', (mode) => {
    expect(threadModeParams(mode)).toEqual({
      sandbox: sandboxModeFor(mode),
      approvalPolicy: paramsForMode(mode, '', null).approvalPolicy,
      approvalsReviewer: 'user'
    })
  })
})

describe('B2: thread/start and thread/resume name the reviewer', () => {
  it('a Workspace session starts its thread with the user as reviewer', async () => {
    const r = rig()
    await r.runner.send(text('hi'))
    expect(r.first().threads.threadStarts[0]!['approvalsReviewer']).toBe('user')
    await r.runner.close()
  })

  it('a Read only session too', async () => {
    const r = rig({ summary: { codexMode: 'readOnly' } })
    await r.runner.send(text('hi'))
    expect(r.first().threads.threadStarts[0]).toMatchObject({ sandbox: 'read-only', approvalsReviewer: 'user' })
    await r.runner.close()
  })

  it('a stored thread is resumed with the user as reviewer', async () => {
    const r = rig({ summary: { codexThreadId: 'thr-9' } })
    await r.runner.send(text('hi'))
    expect(r.first().threads.threadResumes[0]).toMatchObject({ threadId: 'thr-9', approvalsReviewer: 'user' })
    await r.runner.close()
  })
})

describe('B2: the thread/start with the link tools, and the one without them', () => {
  let dir: string
  let cdb: DozerDb
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-reviewer-')))
    cdb = openDatabase(join(dir, 'dozer.db'))
  })
  afterEach(() => {
    cdb.close()
    rmSync(dir, { recursive: true, force: true })
  })

  function linked(setup?: (fake: FakeCodex) => void) {
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({
      grants: makeLinkGrants(cdb),
      getSummary: (id) => holder.manager!.list().find((s) => s.id === id),
      manager: () => holder.manager!,
      now: () => Date.now(),
      sleep: () => new Promise<void>((resolve) => setTimeout(resolve, 5))
    })
    const h = codexHarness({ script: { hold: true }, extra: { sessionLinks: links }, ...(setup ? { setup: (fake) => setup(fake) } : {}) })
    holder.manager = h.manager
    return h
  }

  it('the start with dynamicTools carries the reviewer', async () => {
    const h = linked()
    await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'thread/start')
    const first = h.fakes[0]!.threads.threadStarts[0]!
    expect(first).toHaveProperty('dynamicTools')
    expect(first['approvalsReviewer']).toBe('user')
  })

  it('the second start, after Codex refused dynamicTools, carries it too', async () => {
    const starts: Array<Record<string, unknown>> = []
    const h = linked((fake) =>
      fake.on('thread/start', (params) => {
        starts.push(params as Record<string, unknown>)
        if ((params as Record<string, unknown>)['dynamicTools'] !== undefined) throw new RpcError(-32600, 'dynamicTools are not supported')
        return { thread: { id: 'thr-1' }, model: 'fake-codex-model' }
      })
    )
    await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => starts.length === 2, 'the second thread/start')
    expect(starts[1]).not.toHaveProperty('dynamicTools')
    expect(starts[1]!['approvalsReviewer']).toBe('user')
  })
})

describe('B3: Codex reviewing by itself anyway', () => {
  const methods = ['item/autoApprovalReview/started', 'item/autoApprovalReview/completed', 'item/autoApprovalReview/started']

  it('warns once per runner and makes no event', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('hello'))
    await until(() => r.first().threads.activeTurnId() !== null, 'the turn')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const before = r.log.appended.length
    for (const method of methods) r.first().fake.notify(method, { threadId: 'thr-1', turnId: 'turn-1', reviewId: 'rv1' })
    await until(() => r.log.notices.length > 0, 'the notice')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.log.notices).toEqual([{ level: 'warn', text: AUTO_REVIEW_NOTICE }])
    expect(r.log.appended).toHaveLength(before)
    await r.runner.close()
  })

  it('a notification of another thread is dropped without a notice', async () => {
    const r = rig({ script: { hold: true } })
    await r.runner.send(text('hello'))
    r.first().fake.notify('item/autoApprovalReview/started', { threadId: 'other' })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(r.log.notices).toEqual([])
    await r.runner.close()
  })
})
