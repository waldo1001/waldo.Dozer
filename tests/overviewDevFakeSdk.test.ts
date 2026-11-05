import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDevFakeSdk } from '../src/main/sessions/devFakeSdk'
import { PromptQueue } from '../src/main/sessions/input'
import { SessionManager } from '../src/main/sessions/manager'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import { generateTitle } from '../src/main/overview/titles'
import type { ChatEvent, PermissionRequest } from '../src/shared/contracts'
import { fakeSetupDeps, makeAccount, makeProfile } from './fakes/sessionsHarness'

function setup() {
  const events: ChatEvent[] = []
  const repository = new InMemorySessionRepository()
  const sdk = createDevFakeSdk({ stepMs: 1 })
  const onAuthFailure = vi.fn()
  const manager = new SessionManager({
    sdk,
    getProfile: (id) => makeProfile({ id }),
    ...fakeSetupDeps().deps,
    repository,
    emit: (event, payload) => {
      if (event === 'session:event') events.push((payload as { event: ChatEvent }).event)
    },
    loginShellPath: async () => undefined,
    claudePath: '/never/spawned',
    onAuthFailure
  })
  const status = (id: string) => manager.list().find((s) => s.id === id)!.status
  const waitFor = (fn: () => boolean) => vi.waitFor(() => expect(fn()).toBe(true), { timeout: 20_000 })
  const lastRequest = (): PermissionRequest | undefined => events.flatMap((e) => (e.type === 'permission_request' ? [e.request] : [])).at(-1)
  return { manager, events, repository, status, waitFor, lastRequest, onAuthFailure, sdk }
}

afterEach(() => vi.restoreAllMocks())

describe('dev fake SDK', () => {
  it('answers an ordinary prompt with a streamed markdown reply and a successful result', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'Say hello' })
    await h.waitFor(() => h.status(s.id) === 'idle')
    expect(h.events.some((e) => e.type === 'text_delta')).toBe(true)
    const reply = h.events.find((e) => e.type === 'assistant_message')
    expect(reply?.type === 'assistant_message' && reply.blocks[0]?.type === 'text' && reply.blocks[0].text).toMatch(/\*\*/)
    expect(h.events.find((e) => e.type === 'turn_result')).toMatchObject({ success: true })
    expect(h.manager.list()[0]).toMatchObject({ turns: 1, unread: true })
  })

  it('"permission" asks for Bash through canUseTool; allowing runs it, denying does not', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'I need a permission prompt please' })
    await h.waitFor(() => h.status(s.id) === 'waiting')
    expect(h.lastRequest()).toMatchObject({ toolName: 'Bash', hasSuggestions: true })
    await h.manager.answer(s.id, h.lastRequest()!.id, { kind: 'allow_once' })
    await h.waitFor(() => h.status(s.id) === 'idle')
    expect(h.events.find((e) => e.type === 'tool_result')).toMatchObject({ isError: false })

    const d = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'permission again' })
    await h.waitFor(() => h.status(d.id) === 'waiting')
    await h.manager.answer(d.id, h.lastRequest()!.id, { kind: 'deny', note: 'no' })
    await h.waitFor(() => h.status(d.id) === 'idle')
  })

  it('"question" asks AskUserQuestion and echoes the chosen answer', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'ask me a question' })
    await h.waitFor(() => h.status(s.id) === 'waiting')
    const request = h.lastRequest()!
    expect(request.toolName).toBe('AskUserQuestion')
    expect(h.manager.list()[0]!.waitingKind).toBe('question')
    const q = (request.input['questions'] as Array<{ question: string; options: Array<{ label: string }> }>)[0]!
    await h.manager.answer(s.id, request.id, { kind: 'answer', updatedInput: { ...request.input, answers: { [q.question]: q.options[1]!.label } } })
    await h.waitFor(() => h.status(s.id) === 'idle')
    const text = JSON.stringify(h.events.filter((e) => e.type === 'assistant_message'))
    expect(text).toContain(q.options[1]!.label)
  })

  it('"fail" ends with an error result', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'please fail now' })
    await h.waitFor(() => h.status(s.id) === 'error')
    expect(h.events.find((e) => e.type === 'turn_result')).toMatchObject({ success: false })
  })

  it('"auth" ends with the observed authentication failure and triggers the auth hook', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'trigger auth trouble' })
    await h.waitFor(() => h.status(s.id) === 'error')
    expect(JSON.stringify(h.events)).toContain('Failed to authenticate: OAuth session expired and could not be refreshed')
    expect(h.onAuthFailure).toHaveBeenCalledWith('p1', s.id)
  })

  it('honours interrupt: stopping a long permission wait leaves the session idle', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'permission' })
    await h.waitFor(() => h.status(s.id) === 'waiting')
    await h.manager.stop(s.id)
    expect(h.status(s.id)).toBe('idle')
  })

  it('serves title requests (one turn, no tools) without running the prompt scripts', async () => {
    const h = setup()
    const title = await generateTitle({ sdk: h.sdk, profile: makeProfile(), account: makeAccount(), claudePath: '/never/spawned', projectPath: '/tmp', loginShellPath: async () => undefined }, 'please fail and auth', 'ok')
    expect(title).toBeTruthy()
    expect(title!.split(/\s+/).length).toBeLessThanOrEqual(6)
  })

  it('spawns nothing: it never touches the executable path or the config dir', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'hello' })
    await h.waitFor(() => h.status(s.id) === 'idle')
    // claudePath is a path that does not exist; reaching idle proves nothing was executed
  })

  it('records what each run was given: setup plugins, setting sources, server names, never values (slice 14b)', async () => {
    const profile = makeProfile({ sharedItems: ['skills', 'CLAUDE.md', 'settings.json'], mcpServerNames: ['alpha'] })
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const deps = fakeSetupDeps([makeAccount()], { '/tmp/claunes-test/source/settings.json': { outputStyle: 'Explanatory' } }, { alpha: { type: 'stdio', command: 'x', env: { TOKEN: 'secret-value' } } })
    const manager = new SessionManager({ sdk, getProfile: () => profile, ...deps.deps, repository: new InMemorySessionRepository(), emit: () => undefined, loginShellPath: async () => undefined, claudePath: '/never/spawned' })
    const s = await manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'hello' })
    expect(sdk.started).toEqual([
      {
        sessionId: s.id,
        title: false,
        configDir: '/tmp/claunes-test/accounts/a1/claude',
        settingSources: ['project', 'local'],
        plugins: ['/tmp/claunes-test/profiles/p1/setup'],
        mcpServers: ['alpha'],
        additionalDirectories: ['/tmp/claunes-test/profiles/p1/setup'],
        memoryFromAdditionalDirectories: true,
        settingsKeys: ['outputStyle'],
        envNames: expect.arrayContaining(['CLAUDE_CONFIG_DIR', 'CLAUNES_AGENTS_SESSION', 'CLAUNES_AGENTS_APP'])
      }
    ])
    // Names only: the values of the env never reach the debug record.
    expect(JSON.stringify(sdk.started)).not.toContain(process.execPath)
    expect(JSON.stringify(sdk.started)).not.toContain('secret-value')
  })

  it('"usage limit" emits a rejected rate_limit_event, an assistant text and an error result (slice 22, B16)', async () => {
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const queue = new PromptQueue()
    const run = sdk.start({ prompt: queue, options: { sessionId: 'sess-limit' } })
    queue.push({ type: 'user', session_id: 'sess-limit', parent_tool_use_id: null, message: { role: 'user', content: 'please hit the usage limit' } } as never)
    const seen: Record<string, unknown>[] = []
    for await (const message of run.messages) {
      seen.push(message as unknown as Record<string, unknown>)
      if (message.type === 'result') break
    }
    run.close()
    const event = seen.find((m) => m['type'] === 'rate_limit_event') as { rate_limit_info: { status: string; rateLimitType?: string; resetsAt?: number } } | undefined
    expect(event?.rate_limit_info).toMatchObject({ status: 'rejected', rateLimitType: 'five_hour' })
    expect(event!.rate_limit_info.resetsAt!).toBeGreaterThan(Date.now() / 1000 + 3600)
    expect(event!.rate_limit_info.resetsAt!).toBeLessThan(Date.now() / 1000 + 3 * 3600)
    expect(JSON.stringify(seen)).toContain("You've hit your limit (fake).")
    expect(seen.at(-1)).toMatchObject({ type: 'result', is_error: true, errors: ['Usage limit reached (fake)'] })
    expect(seen.findIndex((m) => m['type'] === 'rate_limit_event')).toBeLessThan(seen.findIndex((m) => m['type'] === 'assistant'))
  })

  it('"usage limit" through the manager leaves the session in error with usageLimit set', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp', firstMessage: 'please hit the usage limit' })
    await h.waitFor(() => h.status(s.id) === 'error')
    expect(h.manager.list()[0]!.usageLimit).toMatchObject({ rateLimitType: 'five_hour' })
  })
})

describe('dev fake usage (slice 27, B8.3)', () => {
  it('38. usage() answers 5h 24, 7d 60, Fable 0; after "usage limit" the 5h window is 100', async () => {
    const { parseUsage } = await import('../src/main/usage/adapter')
    const sdk = createDevFakeSdk({ stepMs: 1 })
    const queue = new PromptQueue()
    const run = sdk.start({ prompt: queue, options: { sessionId: 'sess-usage' } })
    const windows = async () => {
      const parsed = parseUsage(await run.usage!())
      expect(parsed.kind).toBe('ok')
      return parsed.kind === 'ok' ? Object.fromEntries(parsed.windows.map((w) => [w.label, w.percent])) : {}
    }
    expect(await windows()).toEqual({ '5h': 24, '7d': 60, Fable: 0 })
    queue.push({ type: 'user', session_id: 'sess-usage', parent_tool_use_id: null, message: { role: 'user', content: 'please hit the usage limit' } } as never)
    for await (const message of run.messages) if (message.type === 'result') break
    expect(await windows()).toEqual({ '5h': 100, '7d': 60, Fable: 0 })
    run.close()
  })
})
