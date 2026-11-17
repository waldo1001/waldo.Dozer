import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, SessionSummary, UsageWindow } from '../src/shared/contracts'
import type { CopilotAccountClient } from '../src/main/copilot/connection'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import { askCopilotUsage, copilotWindows, COPILOT_PREMIUM_KEY, isUnlimitedQuota } from '../src/main/sessions/copilot/usage'
import { askUsageOnce } from '../src/main/usage/usageRun'
import { createRunFiles } from '../src/main/setups/runFiles'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createFakeSdk } from './fakes/fakeSdk'

// Slice 81a, B1 and B2: the Copilot plan usage (`account.getQuota`) of an idle account and of a running session. Fakes only.
const NOW = Date.parse('2026-11-17T12:00:00.000Z')
const account = { id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot' } as Account

/** The L-4 shape of the probe: premium requests metered, chat unlimited. */
function l4(overrides: Record<string, unknown> = {}): unknown {
  return {
    quotaSnapshots: {
      premium_interactions: { isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 9, usageAllowedWithExhaustedQuota: false, remainingPercentage: 97, overage: 0, overageAllowedWithExhaustedQuota: false, ...overrides },
      chat: { isUnlimitedEntitlement: true, entitlementRequests: -1, usedRequests: 0, usageAllowedWithExhaustedQuota: true, remainingPercentage: 100, overage: 0, overageAllowedWithExhaustedQuota: false }
    }
  }
}

describe('copilotWindows (B1.1, P1, P2)', () => {
  it('the L-4 shape gives one premium window with the percent used and the reset', () => {
    const reset = new Date(NOW + 10 * 86_400_000).toISOString()
    expect(copilotWindows(l4({ resetDate: reset }), NOW)).toEqual([{ key: 'copilot_premium', label: 'Premium', percent: 3, resetsAt: reset }])
    expect(COPILOT_PREMIUM_KEY).toBe('copilot_premium')
  })

  it('a reset at or within 60 s of now is not shown; an exhausted quota with overage is 100 percent', () => {
    expect(copilotWindows(l4({ resetDate: new Date(NOW).toISOString() }), NOW)[0]!.resetsAt).toBeNull()
    expect(copilotWindows(l4({ resetDate: new Date(NOW + 30_000).toISOString() }), NOW)[0]!.resetsAt).toBeNull()
    expect(copilotWindows(l4({ resetDate: 'not a date' }), NOW)[0]!.resetsAt).toBeNull()
    expect(copilotWindows(l4({ remainingPercentage: 0, overage: 12 }), NOW)[0]!.percent).toBe(100)
  })

  it('no premium snapshot gives no window; a bare quotaSnapshots map is read too', () => {
    expect(copilotWindows({ quotaSnapshots: { chat: { remainingPercentage: 100 } } }, NOW)).toEqual([])
    expect(copilotWindows({}, NOW)).toEqual([])
    expect(copilotWindows(null, NOW)).toEqual([])
    expect(copilotWindows({ premium_interactions: { remainingPercentage: 40 } }, NOW)).toEqual([{ key: 'copilot_premium', label: 'Premium', percent: 60, resetsAt: null }])
    expect(copilotWindows({ quotaSnapshots: { premium_interactions: { remainingPercentage: 'x' } } }, NOW)).toEqual([])
  })
})

describe('isUnlimitedQuota (B1.2)', () => {
  it('is true for an unlimited entitlement flag and for -1 requests, false for the L-4 shape', () => {
    expect(isUnlimitedQuota(l4({ isUnlimitedEntitlement: true }))).toBe(true)
    expect(isUnlimitedQuota(l4({ entitlementRequests: -1 }))).toBe(true)
    expect(isUnlimitedQuota(l4())).toBe(false)
    expect(isUnlimitedQuota(null)).toBe(false)
  })
})

describe('askCopilotUsage (B1.3, P3)', () => {
  it('starts the client, asks getQuota once, stops it, and returns the window', async () => {
    const fake = createFakeCopilotSessions({ quota: l4() })
    const outcome = await askCopilotUsage(fake.open, account)
    expect(outcome).toMatchObject({ kind: 'windows', windows: [{ key: 'copilot_premium', percent: 3 }] })
    expect(fake.clientCalls).toEqual(['start', 'getQuota', 'stop'])
  })

  it('an unlimited answer is the no-plan-limits value', async () => {
    const fake = createFakeCopilotSessions({ quota: l4({ isUnlimitedEntitlement: true }) })
    expect(await askCopilotUsage(fake.open, account)).toEqual({ kind: 'value', value: { rate_limits_available: false } })
  })

  it('a rejecting getQuota is failed and still stops the client', async () => {
    const fake = createFakeCopilotSessions({ quota: new Error('Not signed in to Copilot.') })
    expect(await askCopilotUsage(fake.open, account)).toEqual({ kind: 'failed' })
    expect(fake.clientCalls).toContain('stop')
  })

  it('an answer without a premium snapshot is an empty window list (the meter says it could not be loaded)', async () => {
    const fake = createFakeCopilotSessions({ quota: { quotaSnapshots: {} } })
    expect(await askCopilotUsage(fake.open, account)).toEqual({ kind: 'windows', windows: [] })
  })

  it('a start that never resolves ends as timeout', async () => {
    let stops = 0
    const open = (): CopilotAccountClient =>
      ({
        start: () => new Promise<void>(() => undefined),
        stop: async () => {
          stops += 1
          return []
        },
        forceStop: async () => undefined,
        rpc: { account: { getQuota: async () => l4() } }
      }) as unknown as CopilotAccountClient
    expect(await askCopilotUsage(open, account, 20)).toEqual({ kind: 'timeout' })
    expect(stops).toBe(1)
  })

  it('an open that throws is failed', async () => {
    expect(
      await askCopilotUsage(() => {
        throw new Error('Copilot is not available.')
      }, account)
    ).toEqual({ kind: 'failed' })
  })
})

describe('askUsageOnce on a Copilot account (B1.4)', () => {
  function run(deps: { openCopilot?: (a: Account) => CopilotAccountClient }) {
    const { client, runs } = createFakeSdk()
    const root = mkdtempSync(join(tmpdir(), 'claunes-copilot-usage-run-'))
    const done = askUsageOnce({ sdk: client, claudePath: '/opt/claude', getAccount: (id) => (id === 'k1' ? account : undefined), runFiles: createRunFiles({ root }), cwd: () => '/fixture/chat-cwd', ...deps }, 'k1').finally(() => rmSync(root, { recursive: true, force: true }))
    return { done, runs }
  }

  it('with openCopilot it asks Copilot and starts no claude', async () => {
    const fake = createFakeCopilotSessions({ quota: l4() })
    const { done, runs } = run({ openCopilot: fake.open })
    expect(await done).toMatchObject({ kind: 'windows', windows: [{ key: 'copilot_premium', percent: 3 }] })
    expect(runs).toHaveLength(0)
  })

  it('without openCopilot it stays failed', async () => {
    const { done, runs } = run({})
    expect(await done).toEqual({ kind: 'failed' })
    expect(runs).toHaveLength(0)
  })
})

// ---- B2: the running session ----

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function rig(options: { quota?: unknown; withUsage?: boolean } = {}) {
  const fake = createFakeCopilotSessions({ quota: options.quota })
  const summary = { id: 's1', profileId: 'p1', accountId: 'k1', projectPath: '/tmp/p', title: 't', status: 'working', model: null, effort: null, copilotMode: 'ask' } as unknown as SessionSummary
  const results: Array<Extract<ChatEvent, { type: 'turn_result' }>> = []
  const usage: UsageWindow[][] = []
  let clock = NOW
  const host: CopilotHost = {
    summary: () => summary,
    append: () => undefined,
    turnResult: (event) => results.push(event),
    apply: () => undefined,
    notice: () => undefined,
    update: (changes) => {
      Object.assign(summary, changes)
    },
    requestPermission: () => Promise.resolve({ kind: 'allow_once' } as PermissionAnswer),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  const runner = createCopilotRunner({ host, account, open: fake.open, folder: '/tmp/p', run: () => 'ask', now: () => new Date(clock), ...(options.withUsage === false ? {} : { onUsage: (windows: UsageWindow[]) => usage.push(windows) }) })
  const quotaCalls = (): number => fake.clientCalls.filter((c) => c === 'getQuota').length
  return { fake, runner, results, usage, quotaCalls, advance: (ms: number) => (clock += ms) }
}

describe('the session checks the quota (B2, P5)', () => {
  it('the first send asks once and feeds the meter; a turn within 60 s asks nothing; 61 s later it asks again', async () => {
    const r = rig({ quota: l4() })
    await r.runner.send('one', [])
    await until(() => r.results.length === 1, 'turn one')
    await until(() => r.usage.length === 1, 'the first window')
    expect(r.quotaCalls()).toBe(1)
    expect(r.usage[0]).toMatchObject([{ key: 'copilot_premium', percent: 3 }])
    r.advance(30_000)
    await r.runner.send('two', [])
    await until(() => r.results.length === 2, 'turn two')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(r.quotaCalls()).toBe(1)
    r.advance(31_000) // 61 s after the first check
    await r.runner.send('three', [])
    await until(() => r.results.length === 3, 'turn three')
    await until(() => r.usage.length === 2, 'the second window')
    expect(r.quotaCalls()).toBe(2)
  })

  it('a rejecting getQuota never reaches the meter and the turn still succeeds', async () => {
    const r = rig({ quota: new Error('boom') })
    await r.runner.send('one', [])
    await until(() => r.results.length === 1, 'turn one')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(r.results[0]).toMatchObject({ success: true })
    expect(r.quotaCalls()).toBe(1)
    expect(r.usage).toEqual([])
  })

  it('an unlimited answer and an empty list feed nothing; without onUsage nothing is asked', async () => {
    const unlimited = rig({ quota: l4({ isUnlimitedEntitlement: true }) })
    await unlimited.runner.send('one', [])
    await until(() => unlimited.results.length === 1, 'turn one')
    await until(() => unlimited.quotaCalls() === 1, 'the check')
    expect(unlimited.usage).toEqual([])
    const without = rig({ quota: l4(), withUsage: false })
    await without.runner.send('one', [])
    await until(() => without.results.length === 1, 'turn one')
    expect(without.quotaCalls()).toBe(0)
  })
})
