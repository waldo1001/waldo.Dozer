import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Account, ClaunesEvents, UsageWindow } from '../src/shared/contracts'
import { createRunFiles } from '../src/main/setups/runFiles'
import { codexWindows, mergeRateLimits, windowLabel } from '../src/main/sessions/codex/usage'
import { UsageMeter } from '../src/main/usage/meter'
import { askUsageOnce } from '../src/main/usage/usageRun'
import { createFakeCodex } from './fakes/fakeCodex'
import { GO_RATE_LIMITS, scriptThreads, type ThreadScript } from './fakes/fakeCodexThreads'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createCodexAuth } from '../src/main/codex/auth'
import { codexHandshake, createRpcPeer } from '../src/main/codex/rpc'
import { codexHarness, until } from './fakes/codexHarness'
import { createFakeSdk } from './fakes/fakeSdk'
import { makeAccount } from './fakes/sessionsHarness'

// Slice 76a, B1 (decisions 799-802): the usage windows of a Codex account. Fixtures and the fake Codex only.
const codex: Account = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
const copilot: Account = makeAccount({ id: 'g1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/g1/copilot', provider: 'copilot' })

describe('codexWindows', () => {
  it('the Go snapshot of L-3 is one Monthly window with its percent and the ISO reset', () => {
    const windows = codexWindows({ primary: { usedPercent: 2, windowDurationMins: 43200, resetsAt: 1795000000 }, secondary: {} })
    expect(windows).toEqual([{ key: 'codex_primary', label: 'Monthly', percent: 2, resetsAt: new Date(1795000000 * 1000).toISOString() }])
  })

  it('a secondary window follows the primary; a window without usedPercent or an unreadable snapshot gives none', () => {
    const windows = codexWindows({ primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1 }, secondary: { usedPercent: 9, windowDurationMins: 10080 } })
    expect(windows.map((w) => [w.key, w.label, w.resetsAt === null])).toEqual([['codex_primary', '5-hour', false], ['codex_secondary', 'Weekly', true]])
    expect(codexWindows({ primary: { windowDurationMins: 300 } })).toEqual([])
    expect(codexWindows(null)).toEqual([])
    expect(codexWindows('x')).toEqual([])
  })

  it('the `rateLimits` of a whole `account/rateLimits/read` answer is read too', () => {
    expect(codexWindows({ rateLimits: GO_RATE_LIMITS, rateLimitsByLimitId: {} })).toHaveLength(1)
  })
})

describe('windowLabel', () => {
  it('names the known windows and counts days and whole hours otherwise', () => {
    expect(windowLabel(300)).toBe('5-hour')
    expect(windowLabel(1440)).toBe('Daily')
    expect(windowLabel(10080)).toBe('Weekly')
    expect(windowLabel(43200)).toBe('Monthly')
    expect(windowLabel(4320)).toBe('3-day')
    expect(windowLabel(120)).toBe('2-hour')
    expect(windowLabel(90)).toBe('1-hour')
    expect(windowLabel(5)).toBe('1-hour')
  })
})

describe('mergeRateLimits', () => {
  it('keeps primary when an update holds only secondary, and keeps the fields an update leaves out', () => {
    const prev = { primary: { usedPercent: 2, windowDurationMins: 43200, resetsAt: 7 }, credits: { unlimited: false } }
    const merged = mergeRateLimits(prev, { secondary: { usedPercent: 5, windowDurationMins: 10080 } }) as Record<string, unknown>
    expect(merged['primary']).toEqual(prev.primary)
    expect(merged['secondary']).toEqual({ usedPercent: 5, windowDurationMins: 10080 })
    expect(merged['credits']).toEqual({ unlimited: false })
    const again = mergeRateLimits(merged, { primary: { usedPercent: 3 } }) as { primary: Record<string, unknown> }
    expect(again.primary).toEqual({ usedPercent: 3, windowDurationMins: 43200, resetsAt: 7 })
  })

  it('an unreadable previous value is replaced by the update', () => {
    expect(mergeRateLimits(undefined, { primary: { usedPercent: 1 } })).toEqual({ primary: { usedPercent: 1 } })
  })
})

describe('askUsageOnce on a Codex account', () => {
  function ask(script: Partial<ThreadScript>, account: Account = codex) {
    const root = mkdtempSync(join(tmpdir(), 'claunes-codexusage-run-'))
    const fakes: Array<{ fake: ReturnType<typeof createFakeCodex>; stopped: boolean }> = []
    const { client, runs } = createFakeSdk()
    const run = askUsageOnce(
      {
        sdk: client,
        claudePath: '/opt/claude',
        getAccount: (id) => (id === account.id ? account : undefined),
        runFiles: createRunFiles({ root }),
        cwd: () => '/fixture/chat-cwd',
        connectCodex: () => {
          const fake = createFakeCodex()
          scriptThreads(fake, script)
          const entry = { fake, stopped: false }
          fakes.push(entry)
          return { transport: fake.transport, stop: async () => void (entry.stopped = true, fake.end('exit 0')) }
        },
        appVersion: '1.0.0'
      },
      account.id
    )
    return { run, fakes, runs, done: () => rmSync(root, { recursive: true, force: true }) }
  }

  it('answers the windows of account/rateLimits/read and stops the process', async () => {
    const t = ask({})
    try {
      const outcome = await t.run
      expect(outcome).toEqual({ kind: 'windows', windows: [{ key: 'codex_primary', label: 'Monthly', percent: 2, resetsAt: new Date(1795000000 * 1000).toISOString() }] })
      expect(t.fakes).toHaveLength(1)
      expect(t.fakes[0]!.stopped).toBe(true)
      expect(t.runs).toHaveLength(0) // no claude process
    } finally {
      t.done()
    }
  })

  it('a logged-out answer (-32600) is failed, and the process is stopped', async () => {
    const t = ask({ rateLimits: null })
    try {
      expect(await t.run).toEqual({ kind: 'failed' })
      expect(t.fakes[0]!.stopped).toBe(true)
    } finally {
      t.done()
    }
  })

  it('an unlimited login has no plan limits (the existing unavailable path)', async () => {
    const t = ask({ rateLimits: { ...GO_RATE_LIMITS, credits: { hasCredits: true, unlimited: true, balance: null } } })
    try {
      expect(await t.run).toEqual({ kind: 'value', value: { rate_limits_available: false } })
    } finally {
      t.done()
    }
  })

  it('a Copilot account stays failed and starts nothing', async () => {
    const t = ask({}, copilot)
    try {
      expect(await t.run).toEqual({ kind: 'failed' })
      expect(t.fakes).toHaveLength(0)
      expect(t.runs).toHaveLength(0)
    } finally {
      t.done()
    }
  })
})

describe('the meter takes parsed windows', () => {
  const monthly: UsageWindow = { key: 'codex_primary', label: 'Monthly', percent: 2, resetsAt: null }

  it('ingest publishes figures for the account without any call', () => {
    const emits: ClaunesEvents['usage:changed'][] = []
    let asked = 0
    const meter = new UsageMeter({ enabled: true, emit: (p) => emits.push(p), emitStatus: () => undefined, askWithoutRun: async () => (asked++, { kind: 'failed' }) })
    meter.ingest('x1', [monthly])
    expect(asked).toBe(0)
    expect(meter.get('x1')?.windows).toEqual([monthly])
    expect(meter.status('x1')).toMatchObject({ kind: 'figures', usage: { windows: [monthly] } })
    expect(emits).toHaveLength(1)
    meter.ingest('x1', [monthly]) // unchanged: not emitted again
    expect(emits).toHaveLength(1)
    meter.ingest('x1', [{ ...monthly, percent: 3 }])
    expect(emits).toHaveLength(2)
    meter.dispose()
  })

  it('a fetch(open) right after an ingest is throttled like any recent figure (60 s); a refresh is not skipped', async () => {
    let asked = 0
    let clock = 1_000_000
    const meter = new UsageMeter({ enabled: true, emit: () => undefined, emitStatus: () => undefined, now: () => clock, askWithoutRun: async () => (asked++, { kind: 'windows', windows: [monthly] }) })
    meter.ingest('x1', [monthly])
    meter.fetch('x1', 'open')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(asked).toBe(0)
    clock += 61_000
    meter.fetch('x1', 'open')
    await until(() => asked === 1, 'the ask after 60 s')
    meter.dispose()
  })

  it('ingest of nothing, or while the meter is off, changes nothing', () => {
    const meter = new UsageMeter({ enabled: false, emit: () => undefined, emitStatus: () => undefined })
    meter.ingest('x1', [monthly])
    expect(meter.get('x1')).toBeNull()
    meter.setEnabled(true)
    meter.ingest('x1', [])
    expect(meter.get('x1')).toBeNull()
  })

  it('a runless ask that answers windows is taken as already parsed', async () => {
    const meter = new UsageMeter({ enabled: true, emit: () => undefined, emitStatus: () => undefined, askWithoutRun: async () => ({ kind: 'windows', windows: [monthly] }) })
    meter.fetch('x1', 'refresh')
    await until(() => meter.get('x1') !== null, 'the windows')
    expect(meter.get('x1')?.windows).toEqual([monthly])
    expect(meter.status('x1')).toMatchObject({ kind: 'figures', lastRefreshFailed: false })
    meter.dispose()
  })
})

describe('a running Codex session feeds the meter', () => {
  it('every account/rateLimits/updated of a turn is merged and ingested; no extra process', async () => {
    const ingested: Array<{ accountId: string; windows: UsageWindow[] }> = []
    const h = codexHarness({
      script: { reportUsage: { total: 1000, window: 10000, rateLimits: { primary: { usedPercent: 7, windowDurationMins: 43200, resetsAt: 1795000000 } } } },
      extra: { usage: { runStarted: () => undefined, runEnded: () => undefined, refresh: () => undefined, ingest: (accountId, windows) => void ingested.push({ accountId, windows }) } }
    })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hi' })
    await until(() => ingested.length > 0, 'the ingest')
    expect(ingested[0]).toMatchObject({ accountId: 'x1', windows: [{ key: 'codex_primary', label: 'Monthly', percent: 7 }] })
    expect(h.fakes).toHaveLength(1)
    expect(s.id).toBeTruthy()
  })
})

describe('the dev fake Codex (smoke) answers usage like Go', () => {
  it('logged out the read fails (-32600); after the fake login it is the Monthly window, and a turn raises it by one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'claunes-codexusage-dev-'))
    try {
      const dev = createDevFakeCodex({ loginMs: 5, env: { CLAUNES_HOME: root } })
      const run = (): ReturnType<typeof askUsageOnce> =>
        askUsageOnce({ sdk: createFakeSdk().client, claudePath: '/opt/claude', getAccount: () => codex, runFiles: createRunFiles({ root: join(root, 'run') }), connectCodex: dev.connect }, 'x1')
      expect(await run()).toEqual({ kind: 'failed' })
      await createCodexAuth({ connect: dev.connect, openUrl: () => undefined, version: '1', log: () => undefined }).startLogin(codex, () => undefined).done
      const first = await run()
      expect(first).toMatchObject({ kind: 'windows', windows: [{ key: 'codex_primary', label: 'Monthly', percent: 2 }] })
      // One turn through the fake: the used percent of the account rises by one.
      const connection = dev.connect(codex)
      const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: 5000 })
      const completed = new Promise<void>((resolve) => peer.onNotification((method) => method === 'turn/completed' && resolve()))
      await codexHandshake(peer, { version: '1', experimentalApi: true })
      const thread = await peer.request<{ thread: { id: string } }>('thread/start', {})
      await peer.request('turn/start', { threadId: thread.thread.id, input: [{ type: 'text', text: 'hi', text_elements: [] }] })
      await completed
      await connection.stop()
      expect(await run()).toMatchObject({ kind: 'windows', windows: [{ percent: 3 }] })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
