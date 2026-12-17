import { describe, expect, it } from 'vitest'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { argvExposure } from '../src/main/setups/argv'
import type { ScheduleRecord } from '../src/main/schedules/store'
import type { PermissionRequest } from '../src/shared/contracts'
import type { FakeRun } from './fakes/fakeSdk'
import { createHarness, flush, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/**
 * Slice 188: in Auto, an action Claude Code cannot safety-check goes to `canUseTool` (option `askWhenAutoModeCannotCheck`) and becomes a
 * normal permission card, in every kind of session. The fake SDK has no safety check: the committed probe proves the CLI side.
 */

const REASON = "Auto mode can't check actions in this session, so this one needs your approval"

async function started(permissionMode: 'default' | 'auto' = 'auto') {
  const h = createHarness()
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go', permissionMode })
  return { ...h, id: s.id, run: h.runs[h.runs.length - 1]! }
}

/** An unchecked call as the SDK makes it: `autoModeUnchecked` and the reason of the CLI, no suggestions. */
function unchecked(run: FakeRun, toolName: string, input: Record<string, unknown>): Promise<PermissionResult | null> {
  return run.options.canUseTool!(toolName, input, {
    signal: new AbortController().signal,
    toolUseID: `toolu_${Math.random().toString(36).slice(2)}`,
    autoModeUnchecked: true,
    decisionReason: REASON
  } as unknown as Parameters<NonNullable<typeof run.options.canUseTool>>[2])
}

const schedule = (): ScheduleRecord => ({
  id: 'sch1',
  name: 'Sweep',
  prompt: 'check things',
  cron: '0 8 * * *',
  permissionMode: 'auto',
  model: null,
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z'
})

describe('askWhenAutoModeCannotCheck (slice 188)', () => {
  it('T1: a session in auto sets the option', async () => {
    const { run } = await started('auto')
    expect(run.options.askWhenAutoModeCannotCheck).toBe(true)
  })

  it('T2: a session in default sets it too (the mode can change later)', async () => {
    const { run } = await started('default')
    expect(run.options.askWhenAutoModeCannotCheck).toBe(true)
  })

  it('T3: a stored session that is resumed sets it', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], undefined, { loadHistory: async () => ({ kind: 'missing' }) })
    h.repository.upsert(summary({ id: 'old', accountId: 'a1', status: 'idle' }))
    await h.manager.send('old', 'carry on')
    await flush()
    expect(h.runs[0]!.options.resume).toBe('old')
    expect(h.runs[0]!.options.askWhenAutoModeCannotCheck).toBe(true)
  })

  it('T4: a scheduled run in auto sets it and keeps the mode auto', async () => {
    const h = createHarness()
    const run = await h.manager.startScheduledRun(schedule(), null, new Date(2026, 11, 15, 8, 0))
    await flush()
    const sdkRun = h.runs[h.runs.length - 1]!
    expect(run.permissionMode).toBe('auto')
    expect(sdkRun.options.permissionMode).toBe('auto')
    expect(sdkRun.options.askWhenAutoModeCannotCheck).toBe(true)
  })

  it('T5: the option is not an argument of the claude command line', async () => {
    const { run } = await started('auto')
    const args = argvExposure(run.options)
    expect(args.some((a) => /auto-?mode/i.test(a))).toBe(false)
  })

  it('T6: an unchecked Bash call is a card with the reason of the CLI and only the once buttons; allow_once lets it run', async () => {
    const h = await started('auto')
    const input = { command: 'sh proof.sh' }
    const call = unchecked(h.run, 'Bash', input)
    await flush()
    const asked: PermissionRequest[] = h.requests(h.id)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ toolName: 'Bash', decisionReason: REASON })
    expect(asked[0]!.offersSession).toBeFalsy()
    expect(asked[0]!.alwaysOn).toBeUndefined()
    await h.manager.answer(h.id, asked[0]!.id, { kind: 'allow_once' })
    await expect(call).resolves.toEqual({ behavior: 'allow', updatedInput: input })
  })

  it('T7: an unchecked Bash call that the user denies is a plain denial', async () => {
    const h = await started('auto')
    const call = unchecked(h.run, 'Bash', { command: 'sh proof.sh' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'deny' })
    await expect(call).resolves.toEqual({ behavior: 'deny', message: 'Denied by the user' })
  })

  it('T8: an unchecked connector call allowed for the session is not asked again, also when unchecked', async () => {
    const h = await started('auto')
    const first = unchecked(h.run, 'mcp__x__search', { q: 'a' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(1)
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_session' })
    await first
    await expect(unchecked(h.run, 'mcp__x__search', { q: 'b' })).resolves.toEqual({ behavior: 'allow', updatedInput: { q: 'b' } })
    expect(h.requests(h.id)).toHaveLength(1)
  })
})
