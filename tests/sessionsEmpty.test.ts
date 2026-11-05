import { describe, expect, it, vi } from 'vitest'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent } from '../src/shared/contracts'
import { needsMeList } from '../src/main/overview/needsMe'
import { SqliteSessionRepository } from '../src/main/sessions/sqliteRepository'
import { parseNewSessionRequest } from '../src/main/sessions/validate'
import { assistantText, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, fakeSetupDeps, flush, makeProfile, settingsOf } from './fakes/sessionsHarness'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { openDatabase } from '../src/main/db'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { summary } from './overviewHelpers'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const startEmpty = (h = createHarness(), extra: Record<string, unknown> = {}) =>
  h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', ...extra })

describe('start without a first message (decision 76)', () => {
  it('creates an idle, read, not-needing-me record and starts no SDK process', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await flush()
    expect(h.runs).toHaveLength(0)
    expect(s.id).toMatch(UUID)
    expect(s).toMatchObject({ profileId: 'p1', accountId: 'a1', projectPath: '/tmp/project', title: 'New session', titleSource: 'first_message', origin: 'claunes', status: 'idle', waitingKind: null, unread: false, needsMeSince: null, turns: 0, started: false })
    expect(h.repository.get(s.id)).toMatchObject({ status: 'idle', started: false })
    expect(h.summaries(s.id).at(-1)).toMatchObject({ id: s.id, status: 'idle' })
    expect(h.manager.events(s.id).some((e) => e.type === 'user_message')).toBe(false)
  })

  it('still refuses early without a live account and refuses bypassPermissions', async () => {
    const h = createHarness([], [])
    await expect(startEmpty(h)).rejects.toThrow()
    const h2 = createHarness()
    await expect(startEmpty(h2, { permissionMode: 'bypassPermissions' })).rejects.toThrow(/bypassPermissions/)
    expect(h2.manager.list()).toHaveLength(0)
  })

  it('refuses a resume without a message (nothing to resume into)', async () => {
    const h = createHarness()
    await expect(startEmpty(h, { resumeSessionId: '11111111-1111-4111-8111-111111111111' })).rejects.toThrow(/message/)
    expect(h.runs).toHaveLength(0)
  })

  it('the first send launches with sessionId (not resume) and the usual setup options, then runs the turn', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.send(s.id, 'Fix the build\nplease')
    await flush()
    expect(h.runs).toHaveLength(1)
    const o = h.runs[0]!.options
    expect(o.sessionId).toBe(s.id)
    expect(o.resume).toBeUndefined()
    expect(o.cwd).toBe('/tmp/project')
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(o.includePartialMessages).toBe(true)
    expect(settingsOf(o)).toBeUndefined() // the harness profile keeps telemetry on, nothing shared: no settings at all
    expect(h.runs[0]!.sentPrompts[0]).toMatchObject({ session_id: s.id, message: { role: 'user', content: 'Fix the build\nplease' } })
    const now = h.manager.list().find((x) => x.id === s.id)!
    expect(now).toMatchObject({ status: 'working', title: 'Fix the build please', titleSource: 'first_message' })
    expect(now.started).not.toBe(false)
  })

  it('the first turn finishes like any first turn (unread, turns 1); the second send resumes', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.send(s.id, 'Say pong')
    const run = h.runs[0]!
    run.emit(systemInit(s.id))
    run.emit(assistantText(s.id, 'pong', 'msg_1'))
    run.emit(resultSuccess(s.id))
    await flush()
    expect(h.manager.list().find((x) => x.id === s.id)).toMatchObject({ status: 'idle', unread: true, turns: 1 })
    // the run ends (the CLI process exits after a turn); the next send relaunches with resume, since a transcript exists now
    run.end()
    await flush()
    await h.manager.send(s.id, 'again')
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options.resume).toBe(s.id)
    expect(h.runs[1]!.options.sessionId).toBeUndefined()
  })

  it('a generated title applies after the first turn as before', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.send(s.id, 'Say pong')
    expect(h.manager.setGeneratedTitle(s.id, 'Pong test')).toBe(true)
    expect(h.manager.list().find((x) => x.id === s.id)).toMatchObject({ title: 'Pong test', titleSource: 'generated' })
  })

  it('a renamed empty session keeps its name when the first message arrives', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.rename(s.id, 'My name')
    await h.manager.send(s.id, 'hello')
    expect(h.manager.list().find((x) => x.id === s.id)).toMatchObject({ title: 'My name', titleSource: 'manual' })
  })

  it('pickers on an empty session are stored on the summary, never reach the SDK, and are used at launch', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.setModel(s.id, 'opus')
    await h.manager.setPermissionMode(s.id, 'plan')
    expect(h.runs).toHaveLength(0)
    expect(h.repository.get(s.id)).toMatchObject({ model: 'opus', permissionMode: 'plan' })
    await h.manager.send(s.id, 'plan this')
    expect(h.runs[0]!.options).toMatchObject({ model: 'opus', permissionMode: 'plan', sessionId: s.id })
    expect(h.runs[0]!.calls).toEqual([])
  })

  it('the request model and mode seed the empty session', async () => {
    const h = createHarness()
    const s = await startEmpty(h, { model: 'm-req', permissionMode: 'acceptEdits' })
    expect(s).toMatchObject({ model: 'm-req', permissionMode: 'acceptEdits' })
  })

  it('after an app restart the row is still idle and empty, and sending starts fresh (sessionId), not with resume', async () => {
    const before = createHarness()
    const s = await startEmpty(before)
    const after = createHarness()
    after.repository.upsert(before.repository.get(s.id)!) // the previous run's database row
    expect(after.manager.list().find((x) => x.id === s.id)).toMatchObject({ status: 'idle', started: false })
    expect(after.manager.events(s.id).some((e) => e.type === 'notice')).toBe(false)
    await after.manager.send(s.id, 'hello after restart')
    expect(after.runs[0]!.options.sessionId).toBe(s.id)
    expect(after.runs[0]!.options.resume).toBeUndefined()
  })

  it('an empty session can be marked done without touching the SDK', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    await h.manager.markDone(s.id)
    expect(h.manager.list().find((x) => x.id === s.id)).toMatchObject({ status: 'done', needsMeSince: null, unread: false })
    expect(h.runs).toHaveLength(0)
    // sending to a done empty session still starts fresh
    await h.manager.send(s.id, 'reopen')
    expect(h.runs[0]!.options.sessionId).toBe(s.id)
    expect(h.runs[0]!.options.resume).toBeUndefined()
  })

  it('an empty session that is never used is not in Needs me, even after markRead and a quit', async () => {
    const h = createHarness()
    const s = await startEmpty(h)
    expect(needsMeList(h.manager.list())).toEqual([])
    await h.manager.markRead(s.id)
    await h.manager.quitAll()
    expect(needsMeList(h.manager.list())).toEqual([])
    expect(h.manager.list().find((x) => x.id === s.id)).toMatchObject({ status: 'idle', started: false })
  })
})

describe('start with a first message is unchanged', () => {
  it('launches at once with sessionId, the first message as title, working, and no started flag', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'Reply with pong' })
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options).toMatchObject({ sessionId: s.id })
    expect(h.runs[0]!.options.resume).toBeUndefined()
    expect(s).toMatchObject({ title: 'Reply with pong', status: 'working' })
    expect(s.started).toBeUndefined()
  })

  it('the resume path still passes resume', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x', resumeSessionId: '11111111-1111-4111-8111-111111111111' })
    expect(h.runs[0]!.options.resume).toBe(s.id)
  })
})

describe('persistence and validation', () => {
  it('the sqlite repository keeps started=false and defaults old rows to started', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-empty-'))
    const cdb = openDatabase(join(dir, 'claunes.db'))
    try {
      const repo = new SqliteSessionRepository(makeSessionsRepo(cdb))
      repo.upsert(summary({ id: 'empty', started: false }))
      repo.upsert(summary({ id: 'normal' }))
      expect(repo.get('empty')?.started).toBe(false)
      expect(repo.get('normal')?.started).toBeUndefined()
      repo.upsert({ ...summary({ id: 'empty' }) }) // once it ran, the flag is gone again
      expect(repo.get('empty')?.started).toBeUndefined()
    } finally {
      cdb.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the request parser accepts a missing first message and still validates a present one', () => {
    expect(parseNewSessionRequest({ profileId: 'p1', projectPath: '/tmp/a' })).toEqual({ profileId: 'p1', projectPath: '/tmp/a' })
    expect(parseNewSessionRequest({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'hi' })).toMatchObject({ firstMessage: 'hi' })
    expect(() => parseNewSessionRequest({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 5 })).toThrow()
  })
})

describe('with the dev fake SDK (CLAUNES_FAKE_SDK=1)', () => {
  function fakeSetup() {
    const events: ChatEvent[] = []
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const manager = new SessionManager({
      sdk,
      getProfile: (id) => makeProfile({ id }),
      ...fakeSetupDeps().deps,
      repository: new InMemorySessionRepository(),
      emit: (event, payload) => {
        if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
      },
      loginShellPath: async () => undefined,
      claudePath: '/never/spawned'
    })
    return { sdk, manager, events }
  }
  const statusOf = (m: SessionManager, id: string) => m.list().find((x) => x.id === id)!

  it('a session started empty starts no run; the first send runs, replies, finishes and keeps its first-message title', async () => {
    const { sdk, manager } = fakeSetup()
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp' })
    await flush()
    expect(sdk.started).toHaveLength(0)
    await manager.send(s.id, 'Say hello')
    await vi.waitFor(() => expect(statusOf(manager, s.id).status).toBe('idle'), { timeout: 20_000 })
    expect(sdk.started.map((x) => x.sessionId)).toEqual([s.id])
    expect(statusOf(manager, s.id)).toMatchObject({ turns: 1, title: 'Say hello', unread: true })
  })

  it('plan mode chosen before the first prompt is the mode of the run: the fake asks to leave plan mode', async () => {
    const { manager, events } = fakeSetup()
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp' })
    await manager.setPermissionMode(s.id, 'plan')
    await manager.send(s.id, 'Look around')
    await vi.waitFor(() => expect(events.some((e) => e.type === 'permission_request' && e.request.toolName === 'ExitPlanMode')).toBe(true), { timeout: 20_000 })
    expect(statusOf(manager, s.id).permissionMode).toBe('plan')
  })
})
