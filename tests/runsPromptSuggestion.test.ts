import { describe, expect, it } from 'vitest'
import type { ScheduleRecord } from '../src/main/schedules/store'
import type { Account, ChatEvent } from '../src/shared/contracts'
import { promptSuggestion, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 246: a scheduled Claude run asks for message suggestions like any other Claude session (decisions 2701-2703, amends 1657). Fake SDK only.

const ENV = 'CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION'
const on = { promptSuggestions: () => true }
type Extra = NonNullable<Parameters<typeof createHarness>[2]>

const schedule = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 'sch1',
  name: 'Sweep',
  prompt: 'check the pull requests',
  cron: '0 8 * * *',
  permissionMode: 'acceptEdits',
  model: null,
  profileId: 'p1',
  projectPath: '/tmp/project',
  sourceSessionId: null,
  paused: false,
  deletedAt: null,
  lastSlotAt: null,
  attention: null,
  createdAt: '2026-12-27T00:00:00.000Z',
  updatedAt: '2026-12-27T00:00:00.000Z',
  ...over
})

async function startRun(extra: Extra = on, account?: Account) {
  const h = createHarness(account ? [makeProfile({ accountId: account.id })] : undefined, account ? [account] : undefined, extra)
  const run = await h.manager.startScheduledRun(schedule(), null, new Date(2026, 11, 27, 8, 0))
  await flush()
  return { ...h, id: run.id }
}
type Started = Awaited<ReturnType<typeof startRun>>

const statusOf = (h: Started) => h.manager.list().find((s) => s.id === h.id)!.status
const suggestions = (events: readonly ChatEvent[]) => events.filter((e) => e.type === 'prompt_suggestion')

/** A run that reported no news closes itself at the end of its first turn. */
async function closeQuietly(h: Started): Promise<void> {
  expect(h.manager.setRunReport(h.id, false, null)).toBe(true)
  h.runs[0]!.emit(resultSuccess(h.id))
  await flush()
  expect(statusOf(h)).toBe('done')
}

describe('message suggestions in a scheduled run (slice 246)', () => {
  it('R1 a fresh run asks: the option and the env var, beside the account config dir', async () => {
    const h = await startRun()
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
    expect(h.runs[0]!.options.env?.[ENV]).toBe('true')
    expect(h.runs[0]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/dozer-test/accounts/a1/claude')
  })

  it('R2 switched off in settings: neither the option nor the env var', async () => {
    const h = await startRun({ promptSuggestions: () => false })
    expect('promptSuggestions' in h.runs[0]!.options).toBe(false)
    expect(h.runs[0]!.options.env?.[ENV]).toBeUndefined()
  })

  it('R3 a run with news, then a chat: the suggestion after the answer is kept', async () => {
    const h = await startRun()
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
    expect(h.manager.setRunReport(h.id, true, 'Found it')).toBe(true)
    h.runs[0]!.emit(resultSuccess(h.id))
    await flush()
    await h.manager.send(h.id, 'what is it?')
    h.runs[0]!.emit(resultSuccess(h.id))
    await flush()
    h.runs[0]!.emit(promptSuggestion(h.id, 'Fix it', 'u1'))
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.manager.events(h.id).at(-1)).toMatchObject({ type: 'prompt_suggestion', text: 'Fix it' })
  })

  it('R4 a quiet run: a suggestion after the closing result is dropped', async () => {
    const h = await startRun()
    expect(h.manager.setRunReport(h.id, false, null)).toBe(true)
    h.runs[0]!.emit(resultSuccess(h.id))
    h.runs[0]!.emit(promptSuggestion(h.id, 'Too late', 'u1'))
    await flush()
    expect(statusOf(h)).toBe('done')
    expect(suggestions(h.manager.events(h.id))).toHaveLength(0)
  })

  it('R5 a reopened run asks again when its process starts', async () => {
    const h = await startRun()
    await closeQuietly(h)
    await h.manager.reopenRun(h.id)
    await h.manager.send(h.id, 'look again')
    await flush()
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options.resume).toBe(h.id)
    expect(h.runs[1]!.options.promptSuggestions).toBe(true)
  })

  it('R6 a run on a local account never asks (decision 2099)', async () => {
    const local = makeAccount({ id: 'l1', provider: 'local', local: { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-local-1', contextWindow: 65536 } })
    const h = await startRun(on, local)
    expect(h.runs).toHaveLength(1)
    expect('promptSuggestions' in h.runs[0]!.options).toBe(false)
    expect(h.runs[0]!.options.env?.[ENV]).toBeUndefined()
  })
})
