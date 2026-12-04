import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpSdkServerConfigWithInstance, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HelpPort } from '../src/main/help/server'
import type { ScheduleRecord } from '../src/main/schedules/store'
import { isGrantableTool } from '../src/main/sessions/toolGrants'
import type { PermissionRequest } from '../src/shared/contracts'
import { HELP_SERVER, HELP_TOOLS } from '../src/shared/help'
import type { FakeRun } from './fakes/fakeSdk'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 152b (B9, T-b9): who gets the claunes-help server at launch.

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-sessions-help-')))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const CONFIG = { type: 'sdk', name: HELP_SERVER, instance: {} } as unknown as McpSdkServerConfigWithInstance

function setup(opts: { port?: HelpPort | 'none' } = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' })]
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const serverFor = vi.fn<HelpPort['serverFor']>(() => CONFIG)
  const port: HelpPort = opts.port && opts.port !== 'none' ? opts.port : { serverFor }
  const h = createHarness(profiles, accounts, { chatFolder: () => chat, ...(opts.port === 'none' ? {} : { help: port }) })
  return { ...h, serverFor }
}
type H = ReturnType<typeof setup>

const startProject = (h: H) => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
const SCHEDULE: ScheduleRecord = {
  id: 'sch1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 */2 * * *',
  permissionMode: 'default',
  model: null,
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-11-18T00:00:00.000Z',
  updatedAt: '2026-11-18T00:00:00.000Z'
}

function ask(run: FakeRun, toolName: string): Promise<PermissionResult | null> {
  return run.options.canUseTool!(toolName, { query: 'x' }, { signal: new AbortController().signal, toolUseID: 'toolu_x', suggestions: [] } as unknown as Parameters<NonNullable<typeof run.options.canUseTool>>[2]) as Promise<PermissionResult | null>
}
const pending = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)

describe('the help server at launch (B9)', () => {
  it('a project session gets the server, the three names in allowedTools, and canUseTool allows them with no card (T-b9)', async () => {
    const h = setup()
    const s = await startProject(h)
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBe(CONFIG)
    expect(h.serverFor).toHaveBeenCalledWith({ assistant: false })
    for (const name of HELP_TOOLS) expect(options.allowedTools).toContain(name)
    for (const name of HELP_TOOLS) {
      expect(await ask(h.runs[0]!, name)).toEqual({ behavior: 'allow', updatedInput: { query: 'x' } })
    }
    expect(pending(h, s.id)).toHaveLength(0)
  })

  it('a chat has neither the server nor the names, and a scheduled run neither', async () => {
    const h = setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const chatOptions = h.runs[0]!.options
    expect(chatOptions.mcpServers?.[HELP_SERVER]).toBeUndefined()
    for (const name of HELP_TOOLS) expect(chatOptions.allowedTools ?? []).not.toContain(name)

    await h.manager.startScheduledRun(SCHEDULE, null, new Date(2026, 10, 18, 10, 7))
    const runOptions = h.runs[1]!.options
    expect(runOptions.mcpServers?.[HELP_SERVER]).toBeUndefined()
    for (const name of HELP_TOOLS) expect(runOptions.allowedTools ?? []).not.toContain(name)
    expect(h.serverFor).not.toHaveBeenCalled()
  })

  it('a port that returns undefined adds nothing', async () => {
    const h = setup({ port: { serverFor: () => undefined } })
    await startProject(h)
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[HELP_SERVER]).toBeUndefined()
    for (const name of HELP_TOOLS) expect(options.allowedTools ?? []).not.toContain(name)
  })

  it('without a port a launch is unchanged', async () => {
    const h = setup({ port: 'none' })
    await startProject(h)
    expect(h.runs[0]!.options.mcpServers?.[HELP_SERVER]).toBeUndefined()
  })
})

describe('isGrantableTool (B9)', () => {
  it('refuses the claunes-help prefix, and still grants a connector tool', () => {
    expect(isGrantableTool('mcp__claunes-help__read_doc')).toBe(false)
    expect(isGrantableTool('mcp__claunes-help__search_docs')).toBe(false)
    expect(isGrantableTool('mcp__other__thing')).toBe(true)
  })
})
