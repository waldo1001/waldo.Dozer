import { describe, expect, it } from 'vitest'
import { validateSchedule, type ScheduleInput } from '../src/main/schedules/validate'

const now = new Date(2026, 10, 18, 10, 0)
const good: ScheduleInput = { name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', permissionMode: 'default', model: null }
const run = (over: Partial<ScheduleInput> = {}, ctx: { activeCount?: number; isUpdate?: boolean } = {}) =>
  validateSchedule({ ...good, ...over }, { activeCount: 0, isUpdate: false, now, ...ctx })

describe('validateSchedule', () => {
  it('accepts a good input and returns the trimmed value', () => {
    expect(run({ name: '  Watch ', prompt: ' say hi ', cron: ' 0  8 * * * ' })).toEqual({ ok: true, value: good })
  })

  it('rule 1: name', () => {
    const text = 'The name must be 1 to 60 characters.'
    expect(run({ name: '   ' })).toEqual({ ok: false, error: text })
    expect(run({ name: 'x'.repeat(61) })).toEqual({ ok: false, error: text })
    expect(run({ name: 'x'.repeat(60) }).ok).toBe(true)
  })

  it('rule 2: prompt', () => {
    const text = 'The prompt must be 1 to 20,000 characters.'
    expect(run({ prompt: '  ' })).toEqual({ ok: false, error: text })
    expect(run({ prompt: 'x'.repeat(20_001) })).toEqual({ ok: false, error: text })
    expect(run({ prompt: 'x'.repeat(20_000) }).ok).toBe(true)
  })

  it('rule 3: the cron must parse', () => {
    expect(run({ cron: '* * *' })).toEqual({ ok: false, error: 'The timing is not a valid cron expression: expected 5 fields, got 3.' })
  })

  it('rule 4: the timing must run', () => {
    expect(run({ cron: '0 0 31 2 *' })).toEqual({ ok: false, error: 'This timing never runs.' })
  })

  it('rule 5: at most every 30 minutes', () => {
    expect(run({ cron: '*/15 * * * *' })).toEqual({
      ok: false,
      error: 'Schedules run at most every 30 minutes; this timing runs every 15 minutes.'
    })
    expect(run({ cron: '*/30 * * * *' }).ok).toBe(true)
  })

  it('rule 6: mode', () => {
    const text = 'The mode must be one of default, acceptEdits, auto, dontAsk.'
    expect(run({ permissionMode: 'plan' })).toEqual({ ok: false, error: text })
    expect(run({ permissionMode: 'bypassPermissions' })).toEqual({ ok: false, error: text })
    for (const m of ['default', 'acceptEdits', 'auto', 'dontAsk']) expect(run({ permissionMode: m }).ok).toBe(true)
  })

  it('rule 7: model', () => {
    expect(run({ model: 'has space' })).toEqual({ ok: false, error: 'The model is not valid.' })
    expect(run({ model: '' })).toEqual({ ok: false, error: 'The model is not valid.' })
    expect(run({ model: 'x'.repeat(101) })).toEqual({ ok: false, error: 'The model is not valid.' })
    expect(run({ model: 'claude-sonnet-5-5' }).ok).toBe(true)
    expect(run({ model: 'opus[1m]' }).ok).toBe(true)
  })

  it('rule 8: at most 20 schedules on create', () => {
    expect(run({}, { activeCount: 20 })).toEqual({ ok: false, error: 'There are already 20 schedules. Delete one first.' })
    expect(run({}, { activeCount: 19 }).ok).toBe(true)
  })

  it('an update with 20 schedules passes rule 8', () => {
    expect(run({}, { activeCount: 20, isUpdate: true }).ok).toBe(true)
  })

  it('the first failing rule wins: an empty name beats a bad cron', () => {
    expect(run({ name: '', cron: 'nope' })).toEqual({ ok: false, error: 'The name must be 1 to 60 characters.' })
    expect(run({ prompt: '', cron: 'nope' })).toEqual({ ok: false, error: 'The prompt must be 1 to 20,000 characters.' })
    expect(run({ cron: '*/10 * * * *', permissionMode: 'plan' }).ok).toBe(false)
    expect(run({ cron: '*/10 * * * *', permissionMode: 'plan' })).toMatchObject({ error: expect.stringContaining('every 10 minutes') })
    expect(run({ permissionMode: 'plan', model: 'a b' }, { activeCount: 20 })).toMatchObject({ error: expect.stringContaining('The mode') })
  })
})
