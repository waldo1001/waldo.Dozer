import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from '../src/main/platform/log'
import { CHROME_SKIPPED_TEXT, chromeNotConnectedText } from '../src/main/sessions/chrome'
import type { SessionManagerDeps } from '../src/main/sessions/manager'
import type { ChatEvent } from '../src/shared/contracts'
import { resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile, mcpServersOf, type FakeRun } from './fakes/sessionsHarness'

vi.mock('../src/main/platform/log', () => ({ log: vi.fn() }))

// Slice 63a, B1-B5: the manager passes --chrome to real sessions of an enabled profile in the installed app, and says so once when it is not there.
const EMAIL = 'chrome@example.com'
const SERVER = { type: 'stdio', command: 'fx-server', args: [] }
const CONNECTED = { name: 'claude-in-chrome', status: 'connected' } as unknown as McpServerStatus

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(log).mockClear()
})

function setup(opts: { chromeEnabled?: boolean; extra?: Partial<SessionManagerDeps> } = {}) {
  const chat = join(realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chrome-mgr-'))), 'chat-cwd')
  mkdirSync(chat)
  const profile = makeProfile({ id: 'p1', chromeEnabled: opts.chromeEnabled ?? true, mcpServerNames: ['srv'] })
  const account = makeAccount({ id: 'a1', lastAccountEmail: EMAIL })
  const h = createHarness([profile], [account], { chatFolder: () => chat, chromeAllowed: true, ...(opts.extra ?? {}) })
  h.mcp['srv'] = SERVER
  return h
}
type H = ReturnType<typeof setup>

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await flush()
}
const notices = (h: H, id: string): Extract<ChatEvent, { type: 'notice' }>[] => h.events(id).flatMap((e) => (e.type === 'notice' ? [e] : []))
const chromeNotices = (h: H, id: string, text: string) => notices(h, id).filter((n) => n.text === text)
const start = (h: H) => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
const endTurn = async (h: H, id: string, run: FakeRun): Promise<void> => {
  run.emit(resultSuccess(id))
  await settle()
}
const NOT_CONNECTED = chromeNotConnectedText()

describe('the flag at launch (B1, B2, B4)', () => {
  it('a real session of an enabled profile gets extraArgs.chrome === null and keeps its MCP servers', async () => {
    const h = setup()
    await start(h)
    const options = h.runs[0]!.options
    expect(options.extraArgs?.['chrome']).toBeNull()
    expect('chrome' in (options.extraArgs ?? {})).toBe(true)
    expect(mcpServersOf(options)).toMatchObject({ srv: SERVER })
  })

  it('a profile with the switch off has no chrome key', async () => {
    const h = setup({ chromeEnabled: false })
    await start(h)
    expect('chrome' in (h.runs[0]!.options.extraArgs ?? {})).toBe(false)
    expect(mcpServersOf(h.runs[0]!.options)).toMatchObject({ srv: SERVER })
  })

  it('a chat on the same account has no chrome key', async () => {
    const h = setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect('chrome' in (h.runs.at(-1)!.options.extraArgs ?? {})).toBe(false)
  })

  it('without chromeAllowed: no chrome key, and one notice with CHROME_SKIPPED_TEXT', async () => {
    const h = setup({ extra: { chromeAllowed: undefined } })
    const s = await start(h)
    expect('chrome' in (h.runs[0]!.options.extraArgs ?? {})).toBe(false)
    expect(chromeNotices(h, s.id, CHROME_SKIPPED_TEXT)).toHaveLength(1)
    expect(chromeNotices(h, s.id, CHROME_SKIPPED_TEXT)[0]!.level).toBe('info')
  })

  it('a switch that is off shows no skipped notice, allowed or not', async () => {
    const h = setup({ chromeEnabled: false, extra: { chromeAllowed: undefined } })
    const s = await start(h)
    expect(chromeNotices(h, s.id, CHROME_SKIPPED_TEXT)).toHaveLength(0)
  })

  it('a nested child on an enabled profile has chrome: null', async () => {
    const h = setup()
    const parent = await start(h)
    const promise = h.manager.startNested(parent.id, { title: 'Child', prompt: 'do it' })
    await settle()
    const card = h.requests(parent.id).at(-1)!
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    const run = h.runs.find((r) => r.options.sessionId === child.id)!
    expect(run.options.extraArgs?.['chrome']).toBeNull()
  })

  it('the command-list run of that profile has no chrome key', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a' }) // empty session: no process yet
    expect(h.runs).toHaveLength(0)
    await h.manager.commands(s.id, true)
    await settle()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.persistSession).toBe(false)
    expect('chrome' in (h.runs[0]!.options.extraArgs ?? {})).toBe(false)
  })
})

describe('the not connected notice (B5)', () => {
  it('no chrome server after the first turn: one notice; a second turn asks nothing and says nothing', async () => {
    const h = setup()
    const s = await start(h)
    const run = h.runs[0]!
    run.mcpStatuses = []
    await endTurn(h, s.id, run)
    expect(chromeNotices(h, s.id, NOT_CONNECTED)).toHaveLength(1)
    expect(chromeNotices(h, s.id, NOT_CONNECTED)[0]!.level).toBe('info')
    expect(chromeNotices(h, s.id, NOT_CONNECTED)[0]!.text).not.toContain(EMAIL) // decision 616: no account is named
    expect(run.calls.filter((c) => c === 'mcpServerStatus')).toHaveLength(1)

    await h.manager.send(s.id, 'again')
    await endTurn(h, s.id, run)
    expect(run.calls.filter((c) => c === 'mcpServerStatus')).toHaveLength(1)
    expect(chromeNotices(h, s.id, NOT_CONNECTED)).toHaveLength(1)
  })

  it('a failed first turn also checks once', async () => {
    const h = setup()
    const s = await start(h)
    h.runs[0]!.mcpStatuses = [{ name: 'claude-in-chrome', status: 'failed' } as unknown as McpServerStatus]
    h.runs[0]!.emit({ ...(resultSuccess(s.id) as unknown as Record<string, unknown>), subtype: 'error_during_execution', is_error: true, errors: ['boom'] } as never)
    await settle()
    expect(chromeNotices(h, s.id, NOT_CONNECTED)).toHaveLength(1)
  })

  it('connected: no notice', async () => {
    const h = setup()
    const s = await start(h)
    h.runs[0]!.mcpStatuses = [CONNECTED]
    await endTurn(h, s.id, h.runs[0]!)
    expect(h.runs[0]!.calls.filter((c) => c === 'mcpServerStatus')).toHaveLength(1)
    expect(notices(h, s.id).filter((n) => n.text.includes('Claude in Chrome'))).toHaveLength(0)
  })

  it('a profile with the switch off never reads the status', async () => {
    const h = setup({ chromeEnabled: false })
    const s = await start(h)
    await endTurn(h, s.id, h.runs[0]!)
    expect(h.runs[0]!.calls).not.toContain('mcpServerStatus')
  })

  it('a copy that is not the installed app never reads the status', async () => {
    const h = setup({ extra: { chromeAllowed: false } })
    const s = await start(h)
    await endTurn(h, s.id, h.runs[0]!)
    expect(h.runs[0]!.calls).not.toContain('mcpServerStatus')
  })

  it('a status call that never answers: no notice after 10,000 ms, and the turn still ends', async () => {
    const h = setup()
    const s = await start(h)
    const run = h.runs[0]!
    run.mcpServerStatus = () => new Promise<McpServerStatus[]>(() => {})
    vi.useFakeTimers()
    run.emit(resultSuccess(s.id))
    await vi.advanceTimersByTimeAsync(9_999)
    expect(vi.mocked(log).mock.calls.some((c) => c[2] === 'chrome status unavailable')).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    // the timeout (10,000 ms) ended the wait: the warn line is written, and nothing is shown to the user
    expect(vi.mocked(log).mock.calls.filter((c) => c[0] === 'warn' && c[2] === 'chrome status unavailable')).toHaveLength(1)
    expect(chromeNotices(h, s.id, NOT_CONNECTED)).toHaveLength(0)
    expect(h.manager.list().find((x) => x.id === s.id)!.status).toBe('idle')
    expect(h.events(s.id).some((e) => e.type === 'turn_result')).toBe(true)
  })
})
