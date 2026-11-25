import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import type { ChatEvent, PermissionRequest } from '../src/shared/contracts'
import type { FakeRun } from './fakes/fakeSdk'
import { createHarness, fakeSetupDeps, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 111 (B3, B4, B7, B13): "Allow for this session" and "Always allow" on a connector tool (mcp__*), through the real
// canUseTool of the manager with the fake SDK. The SDK suggestion carries destination localSettings (the shape that hid the bug).

const TOOL = 'mcp__x__search'

/** Calls the manager's canUseTool as the SDK does for a connector tool: one suggestion, destination localSettings. */
function ask(run: FakeRun, toolName: string, input: Record<string, unknown> = { q: 'a' }): Promise<PermissionResult | null> {
  const canUseTool = run.options.canUseTool!
  return canUseTool(toolName, input, {
    signal: new AbortController().signal,
    toolUseID: `toolu_${Math.random().toString(36).slice(2)}`,
    suggestions: [{ type: 'addRules', rules: [{ toolName }], behavior: 'allow', destination: 'localSettings' }]
  } as Parameters<NonNullable<typeof run.options.canUseTool>>[2])
}

const pendingOf = (h: { manager: SessionManager }, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)

function setup(accountOver: Parameters<typeof makeAccount>[0] = {}) {
  const addAlwaysAllowedTool = vi.fn()
  const account = makeAccount({ label: 'Dynex', ...accountOver })
  const chat = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-grants-')))
  const chatDir = join(chat, 'chat-cwd')
  mkdirSync(chatDir)
  const h = createHarness([makeProfile()], [account], { addAlwaysAllowedTool, chatFolder: () => chatDir })
  return { ...h, account, addAlwaysAllowedTool }
}
type H = ReturnType<typeof setup>

async function started(h: H) {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
  return { id: s.id, run: h.runs[h.runs.length - 1]! }
}

describe('session grants on a connector tool', () => {
  it('T6: the card offers the session and always buttons; allow_session holds for the next call with no new card', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const first = ask(run, TOOL)
    await flush()
    expect(h.requests(id)).toHaveLength(1)
    expect(h.requests(id)[0]).toMatchObject({ toolName: TOOL, offersSession: true, alwaysOn: 'Dynex' })
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_session' })
    await expect(first).resolves.toMatchObject({ behavior: 'allow' })
    await expect(ask(run, TOOL, { q: 'b' })).resolves.toEqual({ behavior: 'allow', updatedInput: { q: 'b' } })
    expect(h.requests(id)).toHaveLength(1)
    expect(h.events(id).filter((e) => e.type === 'permission_resolved')).toHaveLength(1)
  })

  it('T7: the grant is for the exact tool name', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const first = ask(run, TOOL)
    await flush()
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_session' })
    await first
    void ask(run, 'mcp__x__send')
    await flush()
    expect(h.requests(id)).toHaveLength(2)
    expect(h.requests(id)[1]!.toolName).toBe('mcp__x__send')
  })

  it('T8: answering one of two waiting cards of the same tool resolves both', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const a = ask(run, TOOL, { q: '1' })
    const b = ask(run, TOOL, { q: '2' })
    await flush()
    expect(h.requests(id)).toHaveLength(2)
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_session' })
    await expect(a).resolves.toMatchObject({ behavior: 'allow' })
    await expect(b).resolves.toMatchObject({ behavior: 'allow' })
    const resolved = h.events(id).filter((e): e is Extract<ChatEvent, { type: 'permission_resolved' }> => e.type === 'permission_resolved')
    expect(resolved).toHaveLength(2)
    expect(resolved.every((e) => e.answer.kind === 'allow_session')).toBe(true)
    expect(pendingOf(h, id)).toHaveLength(0)
  })

  it('T8b: a waiting card of another tool is left alone', async () => {
    const h = setup()
    const { id, run } = await started(h)
    void ask(run, TOOL)
    void ask(run, 'mcp__x__send')
    await flush()
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_session' })
    expect(pendingOf(h, id).map((r) => r.toolName)).toEqual(['mcp__x__send'])
  })

  it('T12: a session grant survives a stop and a relaunch of the same session', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const first = ask(run, TOOL)
    await flush()
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_session' })
    await first
    await h.manager.stop(id)
    run.end()
    await flush()
    await h.manager.send(id, 'again')
    await flush()
    const latest = h.runs[h.runs.length - 1]!
    await expect(ask(latest, TOOL)).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(id)).toHaveLength(1)
  })

  it('T13: a plain chat on the account offers always and holds the session grant', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const run = h.runs[h.runs.length - 1]!
    const first = ask(run, TOOL)
    await flush()
    expect(h.requests(s.id)[0]).toMatchObject({ offersSession: true, alwaysOn: 'Dynex' })
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_session' })
    await first
    await expect(ask(run, TOOL)).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(1)
  })

  it('T14: a Bash card with only a localSettings suggestion offers neither the session nor always', async () => {
    const h = setup()
    const { id, run } = await started(h)
    void ask(run, 'Bash', { command: 'ls' })
    await flush()
    const card = h.requests(id)[0]!
    expect(card.hasSuggestions).toBe(true)
    expect(card.offersSession).toBeUndefined()
    expect(card.alwaysOn).toBeUndefined()
  })
})

describe('always allow on the account', () => {
  it('T9: allow_always stores the grant once, and a new session on the account asks no more', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const first = ask(run, TOOL)
    await flush()
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_always' })
    await expect(first).resolves.toEqual({ behavior: 'allow', updatedInput: { q: 'a' } })
    expect(h.addAlwaysAllowedTool).toHaveBeenCalledTimes(1)
    expect(h.addAlwaysAllowedTool).toHaveBeenCalledWith('a1', TOOL)
    h.account.alwaysAllowedTools = [TOOL] // what the real store holds after the call
    const second = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/other', firstMessage: 'go' })
    const run2 = h.runs[h.runs.length - 1]!
    await expect(ask(run2, TOOL)).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(second.id)).toHaveLength(0)
    expect(h.events(second.id).some((e) => e.type === 'permission_request' || e.type === 'permission_resolved')).toBe(false)
  })

  it('T9b: allow_always resolves the other waiting cards of the same tool too', async () => {
    const h = setup()
    const { id, run } = await started(h)
    const a = ask(run, TOOL)
    const b = ask(run, TOOL)
    await flush()
    await h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_always' })
    await expect(a).resolves.toMatchObject({ behavior: 'allow' })
    await expect(b).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.addAlwaysAllowedTool).toHaveBeenCalledTimes(1)
  })

  it('T10: allow_always on a Bash card throws and leaves the card pending', async () => {
    const h = setup()
    const { id, run } = await started(h)
    void ask(run, 'Bash', { command: 'ls' })
    await flush()
    await expect(h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_always' })).rejects.toThrow('Always allow is only offered for connector tools.')
    expect(pendingOf(h, id)).toHaveLength(1)
    expect(h.addAlwaysAllowedTool).not.toHaveBeenCalled()
  })

  it('T11: a failing store call rethrows and leaves the card pending', async () => {
    const h = setup()
    h.addAlwaysAllowedTool.mockImplementation(() => {
      throw new Error('boom')
    })
    const { id, run } = await started(h)
    void ask(run, TOOL)
    await flush()
    await expect(h.manager.answer(id, h.requests(id)[0]!.id, { kind: 'allow_always' })).rejects.toThrow('boom')
    expect(pendingOf(h, id)).toHaveLength(1)
    expect(h.events(id).some((e) => e.type === 'permission_resolved')).toBe(false)
  })

  it('without the dep, allow_always throws that it is not available', async () => {
    const account = makeAccount({ label: 'Dynex' })
    const h = createHarness([makeProfile()], [account])
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
    void ask(h.runs[0]!, TOOL)
    await flush()
    await expect(h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_always' })).rejects.toThrow('Always allow is not available.')
    expect(pendingOf(h, s.id)).toHaveLength(1)
  })

  it('T15: a grant removed from the account between two calls makes the next call ask again', async () => {
    const h = setup({ alwaysAllowedTools: [TOOL] })
    const { id, run } = await started(h)
    await expect(ask(run, TOOL)).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(id)).toHaveLength(0)
    delete h.account.alwaysAllowedTools
    void ask(run, TOOL)
    await flush()
    expect(h.requests(id)).toHaveLength(1)
  })

  it('an account grant does not apply to another tool or another account', async () => {
    const h = setup({ alwaysAllowedTools: [TOOL] })
    const { id, run } = await started(h)
    void ask(run, 'mcp__x__send')
    void ask(run, 'Bash', { command: 'ls' })
    await flush()
    expect(h.requests(id).map((r) => r.toolName)).toEqual(['mcp__x__send', 'Bash'])
  })
})

describe('dev fake SDK connector turn (B13)', () => {
  it('T15b: a message with "connector" asks for mcp__fake_docs__search with a localSettings suggestion', async () => {
    const events: ChatEvent[] = []
    const seen: { toolName: string; destinations: (string | undefined)[] }[] = []
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const wrapped = {
      ...sdk,
      start: (params: Parameters<typeof sdk.start>[0]) => {
        const original = params.options.canUseTool!
        params.options.canUseTool = (toolName, input, opts) => {
          seen.push({ toolName, destinations: (opts.suggestions ?? []).map((u) => u.destination) })
          return original(toolName, input, opts)
        }
        return sdk.start(params)
      }
    }
    const manager = new SessionManager({
      sdk: wrapped as typeof sdk,
      getProfile: (id) => makeProfile({ id }),
      ...fakeSetupDeps().deps,
      repository: new InMemorySessionRepository(),
      emit: (event, payload) => {
        if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
      },
      loginShellPath: async () => undefined,
      claudePath: '/never/spawned'
    })
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'search the connector please' })
    await vi.waitFor(() => expect(manager.list().find((x) => x.id === s.id)!.status).toBe('waiting'), { timeout: 20_000 })
    expect(seen).toEqual([{ toolName: 'mcp__fake_docs__search', destinations: ['localSettings'] }])
    const card = events.flatMap((e) => (e.type === 'permission_request' ? [e.request] : [])).at(-1)!
    expect(card).toMatchObject({ toolName: 'mcp__fake_docs__search', offersSession: true })
    await manager.answer(s.id, card.id, { kind: 'allow_once' })
    await vi.waitFor(() => expect(manager.list().find((x) => x.id === s.id)!.status).toBe('idle'), { timeout: 20_000 })
    expect(events.some((e) => e.type === 'tool_result' && JSON.stringify(e).includes('3 fake results'))).toBe(true)
  })
})
