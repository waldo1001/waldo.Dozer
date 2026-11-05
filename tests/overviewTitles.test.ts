import { describe, expect, it, vi } from 'vitest'
import { buildTitlePrompt, cleanTitle, generateTitle, shouldGenerateTitle, TitleService, TITLE_INSTRUCTION } from '../src/main/overview/titles'
import { assistantText, createFakeSdk, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

describe('title prompt and rules (decision 25)', () => {
  it('asks for a 3 to 6 word title without quotes and includes the first exchange', () => {
    expect(TITLE_INSTRUCTION).toBe('Reply with a 3 to 6 word title for this conversation, no quotes')
    const prompt = buildTitlePrompt('Fix the build', 'I fixed it.')
    expect(prompt.startsWith(TITLE_INSTRUCTION)).toBe(true)
    expect(prompt).toContain('Fix the build')
    expect(prompt).toContain('I fixed it.')
  })

  it('truncates very long messages in the prompt', () => {
    expect(buildTitlePrompt('x'.repeat(50_000), 'y'.repeat(50_000)).length).toBeLessThan(5000)
  })

  it('only generates for sessions still titled by their first message', () => {
    expect(shouldGenerateTitle({ titleSource: 'first_message' })).toBe(true)
    expect(shouldGenerateTitle({ titleSource: 'generated' })).toBe(false)
    expect(shouldGenerateTitle({ titleSource: 'manual' })).toBe(false)
  })

  it('cleans the model reply: first line, no quotes or trailing dot, bounded length, empty becomes null', () => {
    expect(cleanTitle('"Fix the broken build."\n\nSure!')).toBe('Fix the broken build')
    expect(cleanTitle("  'Refactor billing module'  ")).toBe('Refactor billing module')
    expect(cleanTitle('Title: Debug login flow')).toBe('Debug login flow')
    expect(cleanTitle('   ')).toBeNull()
    expect(cleanTitle('word '.repeat(100))!.length).toBeLessThanOrEqual(80)
  })
})

describe('generateTitle', () => {
  const base = (sdk: ReturnType<typeof createFakeSdk>['client'], profile = makeProfile()) => ({ sdk, profile, account: makeAccount(), claudePath: '/opt/claude', projectPath: '/work/p', loginShellPath: async () => '/usr/bin' })

  it('runs ONE one-turn query under the profile: maxTurns 1, dontAsk, no tools, nothing persisted, haiku by default', async () => {
    const { client, runs } = createFakeSdk()
    const pending = generateTitle(base(client), 'Fix the build', 'Done.')
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    const run = runs[0]!
    const o = run.options
    expect(o).toMatchObject({ maxTurns: 1, permissionMode: 'dontAsk', tools: [], model: 'claude-haiku-5-5', persistSession: false, settingSources: [], pathToClaudeCodeExecutable: '/opt/claude', cwd: '/work/p' })
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    run.emit(systemInit('t'))
    run.emit(assistantText('t', '"Fix the build"'))
    run.emit(resultSuccess('t'))
    expect(await pending).toBe('Fix the build')
    expect(run.closed).toBe(true)
    expect(JSON.stringify(run.sentPrompts[0])).toContain('Fix the build')
  })

  it('uses the profile default model when it has one', async () => {
    const { client, runs } = createFakeSdk()
    const pending = generateTitle(base(client, makeProfile({ defaultModel: 'claude-opus-4-7' })), 'a', 'b')
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]!.options.model).toBe('claude-opus-4-7')
    runs[0]!.emit(assistantText('t', 'A title here'))
    runs[0]!.emit(resultSuccess('t'))
    await pending
  })

  it('resolves null on an error result or an empty reply, and never throws', async () => {
    const failing = createFakeSdk()
    const p1 = generateTitle(base(failing.client), 'a', 'b')
    await vi.waitFor(() => expect(failing.runs).toHaveLength(1))
    failing.runs[0]!.emit(resultError('t'))
    expect(await p1).toBeNull()

    const throwing = { start: () => { throw new Error('spawn failed') } }
    expect(await generateTitle(base(throwing), 'a', 'b')).toBeNull()
  })
})

describe('TitleService', () => {
  function setup(current: ReturnType<typeof summary>) {
    const { client, runs } = createFakeSdk()
    const applied: Array<[string, string]> = []
    const service = new TitleService({
      sdk: () => client,
      getProfile: () => makeProfile(),
      getAccount: () => makeAccount(),
      claudePath: '/opt/claude',
      loginShellPath: async () => undefined,
      apply: (id, title) => {
        applied.push([id, title])
      }
    })
    return { service, runs, applied, current }
  }
  const finish = async (runs: ReturnType<typeof createFakeSdk>['runs'], reply: string) => {
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    runs[0]!.emit(assistantText('t', reply))
    runs[0]!.emit(resultSuccess('t'))
    await vi.waitFor(() => expect(runs[0]!.closed).toBe(true))
  }

  it('generates after the first turn and applies the title', async () => {
    const { service, runs, applied } = setup(summary())
    service.onTurnFinished({ summary: summary({ titleSource: 'first_message', turns: 1 }), firstMessage: 'Fix it', firstReply: 'Fixed' })
    await finish(runs, 'Fixing the build')
    await vi.waitFor(() => expect(applied).toEqual([['s1', 'Fixing the build']]))
  })

  it('does nothing for a renamed or already generated session', async () => {
    const { service, runs, applied } = setup(summary())
    service.onTurnFinished({ summary: summary({ titleSource: 'manual', turns: 1 }), firstMessage: 'a', firstReply: 'b' })
    service.onTurnFinished({ summary: summary({ titleSource: 'generated', turns: 1 }), firstMessage: 'a', firstReply: 'b' })
    await new Promise((r) => setTimeout(r, 10))
    expect(runs).toHaveLength(0)
    expect(applied).toEqual([])
  })

  it('ignores a failed generation (logged, no title applied)', async () => {
    const { service, runs, applied } = setup(summary())
    service.onTurnFinished({ summary: summary({ turns: 1 }), firstMessage: 'a', firstReply: 'b' })
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    runs[0]!.emit(resultError('t'))
    await new Promise((r) => setTimeout(r, 10))
    expect(applied).toEqual([])
  })
})
