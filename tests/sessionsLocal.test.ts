import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HelpPort } from '../src/main/help/server'
import type { ScheduleRecord } from '../src/main/schedules/store'
import type { SessionLinksPort } from '../src/main/sessions/manager'
import { LINK_SERVER, LINK_TOOLS } from '../src/main/sessionLinks/server'
import { withProvider } from '../src/shared/provider'
import { createRunFiles } from '../src/main/setups/runFiles'
import { askUsageOnce } from '../src/main/usage/usageRun'
import type { LocalEndpoint } from '../src/shared/contracts'
import { HELP_SERVER, HELP_TOOLS } from '../src/shared/help'
import { createFakeSdk } from './fakes/fakeSdk'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

// Slice 186b, B7.1, B7.4, B7.5, B6.3: sessions on a local model account. Fake SDK, fixtures and a scratch folder only.
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-local-1', contextWindow: 65536 }
const MODEL_NAMES = ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-sessions-local-')))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const HELP_CONFIG = { type: 'sdk', name: HELP_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance
const LINK_CONFIG = { type: 'sdk', name: LINK_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance

function linksPort(): SessionLinksPort {
  return {
    recordLinks: () => [],
    copyGrants: () => undefined,
    serverFor: () => LINK_CONFIG,
    grantChild: () => undefined,
    grantRead: () => false
  }
}

function setup(extra: Parameters<typeof createHarness>[2] = {}, accountOver: Parameters<typeof makeAccount>[0] = {}) {
  const accounts = [
    makeAccount({ id: 'l1', label: 'Test-Local', provider: 'local', local: LOCAL, configDir: join(dir, 'accounts', 'l1', 'claude'), ...accountOver }),
    makeAccount({ id: 'a1', label: 'Test-Claude' })
  ]
  const profiles = [
    makeProfile({ id: 'pl', name: 'Test-Local-Profile', accountId: 'l1', defaultModel: 'claude-opus-5-5' }),
    makeProfile({ id: 'pl-off', name: 'Test-Local-Off', accountId: 'l1', claunesTools: false }),
    makeProfile({ id: 'pl-on', name: 'Test-Local-On', accountId: 'l1', claunesTools: true }),
    makeProfile({ id: 'pc', name: 'Test-Claude-Profile', accountId: 'a1' })
  ]
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  return createHarness(profiles, accounts, { chatFolder: () => chat, ...extra })
}

describe('a session on a local account (B7.1)', () => {
  it('runs against the account address and model, whatever the request or the profile says', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', model: 'claude-sonnet-5-5', firstMessage: 'go' })
    const options = h.runs[0]!.options
    expect(options.env?.['ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl)
    expect(options.env?.['ANTHROPIC_AUTH_TOKEN']).toBe(LOCAL.token)
    expect(options.env?.['ANTHROPIC_API_KEY']).toBeUndefined()
    for (const name of MODEL_NAMES) expect(options.env?.[name]).toBe(LOCAL.model)
    expect(options.model).toBe(LOCAL.model)
    expect(s.model).toBe(LOCAL.model)
  })

  it('an empty session takes the model too, and the profile model is ignored', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project' })
    expect(s.model).toBe(LOCAL.model)
  })

  it('a Claude session of the same harness has no local names and keeps its own model', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', model: 'claude-sonnet-5-5', firstMessage: 'go' })
    expect(h.runs[0]!.options.env?.['ANTHROPIC_BASE_URL']).toBeUndefined()
    expect(h.runs[0]!.options.model).toBe('claude-sonnet-5-5')
    expect(s.model).toBe('claude-sonnet-5-5')
  })

  it('a chat on a local account runs its model', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'l1', firstMessage: 'hi' })
    expect(s.model).toBe(LOCAL.model)
    expect(h.runs[0]!.options.model).toBe(LOCAL.model)
    expect(h.runs[0]!.options.env?.['ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl)
  })

  it('a scheduled run takes the model of the account, not the schedule', async () => {
    const h = setup()
    const schedule: ScheduleRecord = {
      id: 'sch1',
      name: 'Watch',
      prompt: 'check',
      cron: '0 */2 * * *',
      permissionMode: 'default',
      model: 'claude-opus-5-5',
      profileId: 'pl',
      projectPath: '/tmp/project',
      sourceSessionId: null,
      paused: false,
      deletedAt: null,
      lastSlotAt: null,
      attention: null,
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z'
    }
    const run = await h.manager.startScheduledRun(schedule, null, new Date('2026-12-16T10:00:00Z'))
    expect(run.model).toBe(LOCAL.model)
    expect(h.runs[0]!.options.model).toBe(LOCAL.model)
  })

  it('a nested child takes the model of the account even when the parent row holds another one', async () => {
    const h = setup({}, { nestWithoutAsking: true })
    h.repository.upsert(summary({ id: 'parent', profileId: 'pl', accountId: 'l1', model: 'claude-opus-5-5', projectPath: '/tmp/project' }))
    const result = await h.manager.startNested('parent', { title: 'Child', prompt: 'do it' })
    expect(result.isError).toBe(false)
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.model).toBe(LOCAL.model)
    expect(h.runs[0]!.options.env?.['ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl)
  })

  it('setModel to another value throws the B7.1 text; the account model is accepted', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go' })
    await expect(h.manager.setModel(s.id, 'claude-opus-5-5')).rejects.toThrow(`A local model account runs only ${LOCAL.model}.`)
    await expect(h.manager.setModel(s.id, null)).rejects.toThrow(`A local model account runs only ${LOCAL.model}.`)
    expect(h.runs[0]!.calls).not.toContain('setModel:claude-opus-5-5')
    await h.manager.setModel(s.id, LOCAL.model)
    expect(h.runs[0]!.calls).toContain(`setModel:${LOCAL.model}`)
  })

  it('setModel on a Claude session still works', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'go' })
    await h.manager.setModel(s.id, 'claude-opus-5-5')
    expect(h.runs[0]!.calls).toContain('setModel:claude-opus-5-5')
  })
})

describe('how a local session shows (B7.7, P23)', () => {
  it('is marked provider local for another Mac, and is read here as a Claude session', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go' })
    expect(withProvider(s, makeAccount({ provider: 'local', local: LOCAL })).provider).toBe('local')
    expect(h.manager.linkSubject(s.id)?.provider).toBe('claude')
  })
})

describe('prompt suggestions (B7.4, P15)', () => {
  const on = { promptSuggestions: () => true }

  it('never on a local account, whatever the app setting', async () => {
    const h = setup(on)
    await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go' })
    const options = h.runs[0]!.options
    expect('promptSuggestions' in options).toBe(false)
    expect(options.env?.['CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION']).toBeUndefined()
    expect(options.env?.['ANTHROPIC_BASE_URL']).toBe(LOCAL.baseUrl) // the endpoint env is intact
  })

  it('still on for a Claude account of the same app', async () => {
    const h = setup(on)
    await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'go' })
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
    expect(h.runs[0]!.options.env?.['CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION']).toBe('true')
  })
})

describe('Claunes tools (B6.3, P8)', () => {
  const ports = (): { help: HelpPort; sessionLinks: SessionLinksPort } => ({ help: { serverFor: vi.fn(() => HELP_CONFIG) }, sessionLinks: linksPort() })

  it('a profile with claunesTools false gets no help and no links server and none of their tools', async () => {
    const h = setup(ports())
    await h.manager.start({ profileId: 'pl-off', projectPath: '/tmp/project', firstMessage: 'go' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBeUndefined()
    expect(options.mcpServers?.[LINK_SERVER]).toBeUndefined()
    for (const name of [...HELP_TOOLS, ...LINK_TOOLS]) expect(options.allowedTools ?? []).not.toContain(name)
  })

  it('a profile without the field gets both (unchanged), on a Claude account', async () => {
    const h = setup(ports())
    await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'go' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBe(HELP_CONFIG)
    expect(options.mcpServers?.[LINK_SERVER]).toBe(LINK_CONFIG)
    for (const name of [...HELP_TOOLS, ...LINK_TOOLS]) expect(options.allowedTools).toContain(name)
  })

  it('a local profile with the switch on gets both', async () => {
    const h = setup(ports())
    await h.manager.start({ profileId: 'pl-on', projectPath: '/tmp/project', firstMessage: 'go' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBe(HELP_CONFIG)
    expect(options.mcpServers?.[LINK_SERVER]).toBe(LINK_CONFIG)
  })

  it('a chat on a local account gets neither', async () => {
    const h = setup(ports())
    await h.manager.startChat({ accountId: 'l1', firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBeUndefined()
    expect(options.mcpServers?.[LINK_SERVER]).toBeUndefined()
  })

  it('a chat on a Claude account keeps its link server (unchanged)', async () => {
    const h = setup(ports())
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.runs[0]!.options.mcpServers?.[LINK_SERVER]).toBe(LINK_CONFIG)
  })

  it('the Assistant on a local account keeps both', async () => {
    const h = setup(ports())
    await h.manager.startChat({ accountId: 'l1', firstMessage: 'hi' }, { assistant: true })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBe(HELP_CONFIG)
    expect(options.mcpServers?.[LINK_SERVER]).toBe(LINK_CONFIG)
  })
})

describe('typed links without Claunes tools (B6.3)', () => {
  /** A link port that counts `recordLinks` calls and says every link is a new read of a session on another account. */
  function counting() {
    const calls: string[] = []
    const target = summary({ id: 'other', title: 'Other session', accountId: 'elsewhere' })
    const port: SessionLinksPort = { ...linksPort(), recordLinks: (_reader, text) => (calls.push(text), [{ target, isNew: true }]) }
    return { calls, port }
  }
  const readNotices = (events: ReturnType<ReturnType<typeof setup>['events']>): string[] =>
    events.flatMap((e) => (e.type === 'notice' && e.text.includes('can now read') ? [e.text] : []))

  it('a profile with claunesTools false records no link and shows no "can now read" notice', async () => {
    const { calls, port } = counting()
    const h = setup({ sessionLinks: port })
    const s = await h.manager.start({ profileId: 'pl-off', projectPath: '/tmp/project', firstMessage: 'look at claunes://session/other' })
    expect(calls).toEqual([])
    expect(readNotices(h.events(s.id))).toEqual([])
  })

  it('a chat on a local account records no link either', async () => {
    const { calls, port } = counting()
    const h = setup({ sessionLinks: port })
    const s = await h.manager.startChat({ accountId: 'l1', firstMessage: 'look at claunes://session/other' })
    expect(calls).toEqual([])
    expect(readNotices(h.events(s.id))).toEqual([])
  })

  it('a session with the tools (a Claude profile) still records the link and says so (unchanged)', async () => {
    const { calls, port } = counting()
    const h = setup({ sessionLinks: port })
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'look at claunes://session/other' })
    expect(calls).toHaveLength(1)
    expect(readNotices(h.events(s.id))).toHaveLength(1)
  })

  it('a local profile with the switch on records it too', async () => {
    const { calls, port } = counting()
    const h = setup({ sessionLinks: port })
    await h.manager.start({ profileId: 'pl-on', projectPath: '/tmp/project', firstMessage: 'look at claunes://session/other' })
    expect(calls).toHaveLength(1)
  })
})

describe('usage (B7.5)', () => {
  it('askUsageOnce on a local account fails at once and starts no process', async () => {
    const { client, runs } = createFakeSdk()
    const root = mkdtempSync(join(tmpdir(), 'claunes-local-usage-'))
    try {
      const account = makeAccount({ id: 'l1', provider: 'local', local: LOCAL })
      const outcome = await askUsageOnce({ sdk: client, claudePath: '/opt/claude', getAccount: (id) => (id === 'l1' ? account : undefined), runFiles: createRunFiles({ root }), cwd: () => '/fixture/chat-cwd' }, 'l1')
      expect(outcome).toEqual({ kind: 'failed' })
      expect(runs).toHaveLength(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
