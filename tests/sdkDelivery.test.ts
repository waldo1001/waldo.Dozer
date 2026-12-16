import { describe, expect, it, vi } from 'vitest'
import { argvExposure, SDK_DELIVERY } from '../src/main/setups/argv'
import { generateTitle } from '../src/main/overview/titles'
import type { SdkClient } from '../src/main/sessions/sdkClient'
import { createRunFiles } from '../src/main/setups/runFiles'
import { askUsageOnce } from '../src/main/usage/usageRun'
import { createFakeSdk, resultSuccess, usageResponse, type FakeRun } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Slice 183b (decisions 2062, 2063, 2068): the SDK's delivery options are set explicitly on every Options builder, and
// argvExposure models the new mcpServersDelivery default. Fixtures and the fake SDK only.

const stdio = { x: { type: 'stdio' as const, command: 'c', env: { T: 'FAKE-SECRET-MCP' } } }
const delivery = { settingsDelivery: 'argv', mcpServersDelivery: 'initialize' }

// The stub of the real SDK entry point: `query` returns a handle whose setPermissionMode answers with the new `{ mode }`.
const { queryStub } = vi.hoisted(() => ({
  queryStub: vi.fn(() => ({ setPermissionMode: async () => ({ mode: 'plan' }) }))
}))
vi.mock('@anthropic-ai/claude-agent-sdk', async (importOriginal) => ({ ...(await importOriginal<object>()), query: queryStub }))

describe('SDK_DELIVERY and argvExposure', () => {
  it('SDK_DELIVERY is settingsDelivery argv and mcpServersDelivery initialize', () => {
    expect(SDK_DELIVERY).toEqual({ settingsDelivery: 'argv', mcpServersDelivery: 'initialize' })
  })

  it('argvExposure with SDK_DELIVERY contains no --mcp-config and no FAKE', () => {
    const args = argvExposure({ ...SDK_DELIVERY, mcpServers: stdio })
    expect(args.join(' ')).not.toContain('--mcp-config')
    expect(args.join(' ')).not.toContain('FAKE')
  })

  it('argvExposure with mcpServersDelivery argv still models the old --mcp-config path', () => {
    const args = argvExposure({ mcpServersDelivery: 'argv', mcpServers: stdio })
    expect(args).toContain('--mcp-config')
    expect(args.join(' ')).toContain('FAKE-SECRET-MCP')
  })

  it('argvExposure with SDK_DELIVERY keeps a settings file path as --settings', () => {
    const args = argvExposure({ ...SDK_DELIVERY, settings: '/run/s.json' })
    expect(args).toContain('--settings')
    expect(args).toContain('/run/s.json')
  })

  it('both delivery options are classified: neither throws', () => {
    expect(() => argvExposure({ settingsDelivery: 'argv' })).not.toThrow()
    expect(() => argvExposure({ mcpServersDelivery: 'initialize' })).not.toThrow()
  })
})

describe('the Options builders pass both delivery options', () => {
  it('the session start and the resume (manager)', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    expect(h.runs[0]!.options).toMatchObject(delivery)
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    await h.manager.send(s.id, 'again') // a done session resumes on a second run
    await flush()
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options.resume).toBe(s.id)
    expect(h.runs[1]!.options).toMatchObject(delivery)
  })

  it('the command-list run (a cmdlist-* process started for a session that has none)', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a' }) // empty: no process yet
    await h.manager.commands(s.id, true)
    for (let i = 0; i < 5; i++) await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.sessionId).toBeUndefined() // not a session run: the list-only process (persistSession false, no session id)
    expect(h.runs[0]!.options.persistSession).toBe(false)
    expect(h.runs[0]!.options).toMatchObject(delivery)
  })

  it('the usage run', async () => {
    const { client, runs } = createFakeSdk()
    const wrapped: SdkClient = {
      start(params) {
        const run = client.start(params) as FakeRun
        run.usageResponse = usageResponse({ five_hour: { utilization: 24, resets_at: '2026-11-07T12:00:00.000Z' } })
        return run
      }
    }
    const account = makeAccount({ id: 'a1', configDir: '/fixture/home/accounts/a1/claude' })
    await askUsageOnce(
      {
        sdk: wrapped,
        claudePath: '/opt/claude',
        getAccount: () => account,
        loginShellPath: async () => '/usr/bin',
        runFiles: createRunFiles({ root: join(mkdtempSync(join(tmpdir(), 'claunes-sdkdelivery-')), 'run') }),
        cwd: () => '/fixture/chat-cwd'
      },
      'a1'
    )
    expect(runs[0]!.options).toMatchObject(delivery)
  })

  it('the title query', async () => {
    const { client, runs } = createFakeSdk()
    const pending = generateTitle({ sdk: client, profile: makeProfile(), account: makeAccount(), claudePath: '/opt/claude', projectPath: '/work/p', loginShellPath: async () => '/usr/bin' }, 'a', 'b')
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]!.options).toMatchObject(delivery)
    runs[0]!.close()
    await pending.catch(() => undefined)
  })
})

describe('realSdkClient.setPermissionMode', () => {
  it('resolves to undefined although the SDK now answers { mode }', async () => {
    const { realSdkClient } = await import('../src/main/sessions/sdkClient')
    const handle = realSdkClient.start({ prompt: (async function* () {})(), options: {} })
    await expect(handle.setPermissionMode('plan')).resolves.toBeUndefined()
  })
})
