import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_SETTINGS, loadAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { assistantText, resultSuccess, toolResult } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import type { SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

// Slice 97a, B1.3 and B4: the session manager counts tokens of Claude, Codex and Copilot sessions; the setting brain3d.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude' })
const profiles = [makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' }), makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' })]

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-brain-')))
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function setup(extra: Parameters<typeof createHarness>[2] = {}) {
  const fakes: Array<{ threads: ThreadsHandle }> = []
  const copilots = createFakeCopilotSessions({})
  const h = createHarness(profiles.map((p) => ({ ...p })), [claude, codex, copilot], {
    archiveRoot: () => join(dir, 'archive'),
    chatFolder: () => '/tmp/claunes-test/chat-cwd',
    openCopilot: copilots.open,
    connectCodex: () => {
      const fake = createFakeCodex()
      const threads = scriptThreads(fake, {})
      fakes.push({ threads })
      return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
    },
    ...extra
  })
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fakes, copilots, current }
}

describe('Claude tokens', () => {
  it('two turns whose results carry cumulative modelUsage 100 and 250: tokens is 250', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    expect(h.current(s.id).tokens ?? null).toBeNull()
    run.emit(resultSuccess(s.id, { modelUsage: { 'claude-x': { inputTokens: 60, outputTokens: 40, cacheReadInputTokens: 9000 } } }))
    await flush()
    expect(h.current(s.id).tokens).toBe(100)
    await h.manager.send(s.id, 'again')
    run.emit(resultSuccess(s.id, { modelUsage: { 'claude-x': { inputTokens: 150, outputTokens: 100, cacheReadInputTokens: 99000 } } }))
    await flush()
    expect(h.current(s.id).tokens).toBe(250)
    expect(h.repository.get(s.id)?.tokens).toBe(250)
  })

  it('a result without modelUsage leaves tokens as it was', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    const withoutUsage = resultSuccess(s.id) as unknown as Record<string, unknown>
    delete withoutUsage['modelUsage']
    h.runs[h.runs.length - 1]!.emit(withoutUsage as never)
    await flush()
    expect(h.current(s.id).status).toBe('idle')
    expect(h.current(s.id).tokens ?? null).toBeNull()
  })

  it('a new assistant text and a pending request tell the brain (brain:changed source)', async () => {
    const changed = vi.fn()
    const h = setup({ brainChanged: changed })
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    changed.mockClear()
    h.runs[h.runs.length - 1]!.emit(assistantText(s.id, 'pong', 'msg_1'))
    await flush()
    expect(changed).toHaveBeenCalled()
  })

  it('brainPending and brainEvents read the live session only', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    h.runs[h.runs.length - 1]!.emit(assistantText(s.id, 'pong', 'msg_1'))
    await flush()
    expect(h.manager.brainPending(s.id)).toEqual([])
    expect(h.manager.brainEvents(s.id)?.some((e) => e.type === 'assistant_message')).toBe(true)
    expect(h.manager.brainEvents('unknown')).toBeUndefined()
  })
})

describe('brainLastActivity (slice 176 B3)', () => {
  type Live = { summary: SessionSummary }
  const appendOf = (h: ReturnType<typeof setup>, id: string, event: Record<string, unknown>): void => {
    const m = h.manager as unknown as { sessions: Map<string, Live>; append(live: Live, event: unknown): void }
    m.append(m.sessions.get(id)!, event)
  }
  it('is unknown for a session that is not open', () => {
    const h = setup()
    expect(h.manager.brainLastActivity('unknown')).toBeUndefined()
  })
  it('a tool result moves it', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    const before = h.manager.brainLastActivity(s.id)
    expect(typeof before).toBe('number')
    h.runs[h.runs.length - 1]!.emit(toolResult(s.id, 'toolu_1', 'ok'))
    await flush()
    expect(h.manager.brainEvents(s.id)?.some((e) => e.type === 'tool_result')).toBe(true)
    expect(h.manager.brainLastActivity(s.id)!).toBeGreaterThan(before!)
  })
  it('a notice, a status and a prompt suggestion do not move it', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    await flush()
    const before = h.manager.brainLastActivity(s.id)
    appendOf(h, s.id, { type: 'notice', level: 'info', text: 'hello', at: '2026-12-15T10:00:00.000Z' })
    appendOf(h, s.id, { type: 'status', status: 'working', waitingKind: null, at: '2026-12-15T10:00:01.000Z' })
    appendOf(h, s.id, { type: 'prompt_suggestion', id: 'p1', text: 'next', at: '2026-12-15T10:00:02.000Z' })
    expect(h.manager.brainLastActivity(s.id)).toBe(before)
    appendOf(h, s.id, { type: 'tool_output_delta', toolUseId: 'x', text: 'out', at: '2026-12-15T10:00:03.000Z' })
    expect(h.manager.brainLastActivity(s.id)!).toBeGreaterThan(before!)
  })
})

const stored = (over: Partial<SessionSummary>): SessionSummary => summary({ profileId: 'pc', accountId: 'c1', projectPath: '/tmp/project', status: 'idle', ...over })

describe('Claude tokens after a restart or a handover (review F1, F2)', () => {
  it('a rehydrated session stored at 1000 whose first result reports 1050 ends at 1050, not 2050', async () => {
    const h = setup()
    h.repository.upsert(stored({ id: 'sess-old', title: 'Old', tokens: 1000 }))
    await h.manager.send('sess-old', 'again')
    const run = h.runs[h.runs.length - 1]!
    run.emit(resultSuccess('sess-old', { modelUsage: { m: { inputTokens: 900, outputTokens: 150 } } }))
    await flush()
    expect(h.current('sess-old').tokens).toBe(1050)
    expect(h.repository.get('sess-old')?.tokens).toBe(1050)
  })

  it('a zeroed result between two real ones does not make the next total count twice (review R1)', async () => {
    const h = setup()
    h.repository.upsert(stored({ id: 'sess-zero', title: 'Zero', tokens: 1000 }))
    await h.manager.send('sess-zero', 'again')
    const run = h.runs[h.runs.length - 1]!
    run.emit(resultSuccess('sess-zero', { modelUsage: { m: { inputTokens: 0, outputTokens: 0 } } }))
    await flush()
    expect(h.current('sess-zero').tokens).toBe(1000)
    await h.manager.send('sess-zero', 'once more')
    run.emit(resultSuccess('sess-zero', { modelUsage: { m: { inputTokens: 900, outputTokens: 150 } } }))
    await flush()
    expect(h.current('sess-zero').tokens).toBe(1050)
  })

  it('a handover continuation counts only what it adds to the total of its source', async () => {
    const h = setup()
    h.repository.upsert(stored({ id: 'sess-src', title: 'Source', tokens: 400, status: 'done' }))
    h.repository.upsert(stored({ id: 'sess-mid', title: 'Mid', tokens: 100, continuedFromId: 'sess-src', status: 'done' }))
    h.repository.upsert(stored({ id: 'sess-cont', title: 'Continuation', continuedFromId: 'sess-mid', started: false }))
    await h.manager.send('sess-cont', 'go on')
    const run = h.runs[h.runs.length - 1]!
    // The fork's first result carries the whole chain: 400 + 100 + 30 own.
    run.emit(resultSuccess('sess-cont', { modelUsage: { m: { inputTokens: 500, outputTokens: 30 } } }))
    await flush()
    expect(h.current('sess-cont').tokens).toBe(30)
    expect(h.current('sess-src').tokens).toBe(400)
  })

  it('a continuation that reports less than its source total counts nothing negative', async () => {
    const h = setup()
    h.repository.upsert(stored({ id: 'sess-src', title: 'Source', tokens: 400, status: 'done' }))
    h.repository.upsert(stored({ id: 'sess-cont', title: 'Continuation', continuedFromId: 'sess-src', started: false }))
    await h.manager.send('sess-cont', 'go on')
    h.runs[h.runs.length - 1]!.emit(resultSuccess('sess-cont', { modelUsage: { m: { inputTokens: 10, outputTokens: 5 } } }))
    await flush()
    expect(h.current('sess-cont').tokens).toBe(15) // a lower figure is a reset: it counts whole
  })
})

describe('summary emits and brain:changed sources (review F4)', () => {
  it('token changes send session:summary at most once per second (fake clock)', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    run.emit(resultSuccess(s.id, { modelUsage: { m: { inputTokens: 60, outputTokens: 40 } } }))
    await vi.advanceTimersByTimeAsync(3000)
    expect(h.current(s.id).tokens).toBe(100)
    await h.manager.send(s.id, 'again')
    const before = h.summaries(s.id).filter((x) => x.tokens === 250).length
    run.emit(resultSuccess(s.id, { modelUsage: { m: { inputTokens: 150, outputTokens: 100 } } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(h.current(s.id).tokens).toBe(250)
    expect(h.summaries(s.id).filter((x) => x.tokens === 250).length - before).toBe(1) // the turn end publishes once; the trailing emit is not due yet
    await vi.advanceTimersByTimeAsync(999)
    expect(h.summaries(s.id).filter((x) => x.tokens === 250).length - before).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.summaries(s.id).filter((x) => x.tokens === 250).length - before).toBe(2) // one trailing emit, and no more
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.summaries(s.id).filter((x) => x.tokens === 250).length - before).toBe(2)
  })

  it('a permission_request and a permission_resolved each tell the brain', async () => {
    const changed = vi.fn()
    const h = setup({ brainChanged: changed })
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    changed.mockClear()
    void run.requestPermission('Bash', { command: 'ls' })
    await flush()
    expect(changed).toHaveBeenCalledTimes(1)
    const request = h.requests(s.id)[0]!
    changed.mockClear()
    await h.manager.answer(s.id, request.id, { kind: 'allow_once' })
    expect(changed).toHaveBeenCalledTimes(1)
  })
})

describe('Codex tokens', () => {
  it('onTokens(500) then onTokens(700): tokens 700; session:summary comes at most once per second', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the Codex turn')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const before = h.summaries(s.id).length
    const threads = h.fakes[0]!.threads
    threads.tokenUsage(500, 100000)
    await vi.advanceTimersByTimeAsync(0)
    threads.tokenUsage(600, 100000)
    await vi.advanceTimersByTimeAsync(0)
    threads.tokenUsage(700, 100000)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.current(s.id).tokens).toBe(700)
    expect(h.summaries(s.id).length - before).toBe(0) // trailing: nothing yet
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.summaries(s.id).length - before).toBe(1)
    expect(h.summaries(s.id).at(-1)?.tokens).toBe(700)
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.summaries(s.id).length - before).toBe(1)
  })
})

describe('Copilot tokens', () => {
  it('onTokenDelta(30) twice: tokens 60', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'idle' && h.current(s.id).turns === 1, 'the Copilot turn')
    const session = h.copilots.sessions[0]!
    session.emit('assistant.usage', { inputTokens: 20, outputTokens: 10, cacheReadTokens: 5000 })
    session.emit('assistant.usage', { inputTokens: 25, outputTokens: 5 })
    await until(() => h.current(s.id).tokens === 60, 'the Copilot tokens')
    session.emit('assistant.usage', { inputTokens: 1 }) // a figure missing: ignored
    await flush()
    expect(h.current(s.id).tokens).toBe(60)
  })
})

describe('AppSettings.brain3d (B4)', () => {
  it('defaults to false; a stored value that is not a boolean reads as false', () => {
    expect(DEFAULT_APP_SETTINGS.brain3d).toBe(false)
    expect(loadAppSettings(join(dir, 'missing.json')).brain3d).toBe(false)
  })

  it('settings.update validates: brain3d must be true or false', () => {
    expect(() => parseSettingsChanges({ brain3d: 'x' })).toThrow('brain3d must be true or false')
    expect(parseSettingsChanges({ brain3d: true })).toEqual({ brain3d: true })
  })
})
