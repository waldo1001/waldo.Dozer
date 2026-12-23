import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { migration023 } from '../src/main/db/migrations/023_schedule_operator'
import { CALLER, makeWorld, type World } from './reachHelpers'

// Slice 212a (B5): the schedules of an operator, through its tools and the store.

let w: World
afterEach(() => w?.close())

const schedule = (over: Record<string, unknown> = {}) => ({ name: 'Daily', prompt: 'Say hi', cron: '0 9 * * *', ...over })

describe('schedule_prompt', () => {
  it('without space inserts a schedule with operatorId, the operator profile and its folder', async () => {
    w = await makeWorld()
    const out = await w.actions.schedulePrompt(CALLER, schedule())
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Scheduled "Daily" (id ')).toBe(true)
    const [row] = w.schedules.list()
    expect(row).toMatchObject({ operatorId: 'op1', profileId: 'p1', projectPath: w.work, sourceSessionId: CALLER, model: null, permissionMode: 'default', paused: false })
    expect(w.asked).toHaveLength(1)
    expect(w.asked[0]).toMatchObject({ toolName: 'mcp__dozer-operator__schedule_prompt' })
    expect(w.asked[0]!.decisionReason).toContain('Each run is a new session on the profile Test-Home-Profile (Test-Home), in its own folder, while Dozer is running.')
    expect(w.changed).toHaveBeenCalled()
  })

  it('with a listed space inserts the space profile and path', async () => {
    w = await makeWorld()
    await w.service.addSpace('op1', w.alpha)
    const out = await w.actions.schedulePrompt(CALLER, schedule({ space: w.alpha }))
    expect(out.isError).toBe(false)
    expect(w.schedules.list()[0]).toMatchObject({ operatorId: 'op1', profileId: 'pa', projectPath: w.alpha })
    expect(w.asked[0]!.decisionReason).toContain(`on the profile Test-Alpha-Profile (Test-Other), in ${w.alpha}, while Dozer is running.`)
  })

  it('a space that is not on the list is refused with no card', async () => {
    w = await makeWorld()
    const out = await w.actions.schedulePrompt(CALLER, schedule({ space: w.alpha }))
    expect(out).toEqual({ text: `${w.alpha} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`, isError: true })
    expect(w.asked).toHaveLength(0)
  })

  it('a space that is hidden or whose profile moved while the card waits inserts nothing', async () => {
    w = await makeWorld()
    await w.service.addSpace('op1', w.alpha)
    const hide = w.spaces.find((s) => s.path === w.alpha)!
    w.answers.push({ behavior: 'allow' })
    const original = w.asked.push.bind(w.asked)
    w.asked.push = (...items) => {
      hide.hidden = true // the user hides the space while the card is open
      return original(...items)
    }
    const hidden = await w.actions.schedulePrompt(CALLER, schedule({ space: w.alpha }))
    expect(hidden.isError).toBe(true)
    expect(w.schedules.list()).toHaveLength(0)
    hide.hidden = false
    w.asked.push = original
    w.asked.push = (...items) => {
      hide.defaultProfileId = 'pb' // another profile, on another account
      return original(...items)
    }
    const moved = await w.actions.schedulePrompt(CALLER, schedule({ space: w.alpha }))
    expect(moved).toEqual({ text: 'The profile changed while the card was open. Call list_profiles and try again.', isError: true })
    expect(w.schedules.list()).toHaveLength(0)
  })

  it('an always allowed space still raises the schedule card; Deny inserts nothing', async () => {
    w = await makeWorld()
    await w.service.addSpace('op1', w.alpha)
    await w.service.setAlwaysAllow('op1', w.alpha, true)
    w.answers.push({ behavior: 'deny', message: 'not now' })
    const out = await w.actions.schedulePrompt(CALLER, schedule({ space: w.alpha }))
    expect(w.asked).toHaveLength(1)
    expect(out).toEqual({ text: 'The user did not allow this schedule. Note: not now', isError: true })
    expect(w.schedules.list()).toHaveLength(0)
  })

  it('with operatorMaxSchedules 1 and one schedule the tool refuses; twenty schedules of no operator do not block the first', async () => {
    w = await makeWorld()
    for (let i = 0; i < 20; i++) w.schedules.insert(w.record())
    expect((await w.actions.schedulePrompt(CALLER, schedule())).isError).toBe(false)
    w.settings.operatorMaxSchedules = 1
    const out = await w.actions.schedulePrompt(CALLER, schedule({ name: 'Second' }))
    expect(out).toEqual({ text: 'Tank already has 1 schedules. Delete one first.', isError: true })
    expect(w.asked).toHaveLength(1) // refused before the card
  })

  it('a profile that is deleted says Profile not found.', async () => {
    w = await makeWorld()
    w.profiles.find((p) => p.id === 'p1')!.deletedAt = '2026-12-01T00:00:00.000Z'
    expect(await w.actions.schedulePrompt(CALLER, schedule())).toEqual({ text: 'Profile not found.', isError: true })
  })
})

describe('the store (B5.1, B5.2)', () => {
  it('activeCount ignores a schedule with operator_id and activeCountOf counts it', async () => {
    w = await makeWorld()
    w.schedules.insert(w.record({ operatorId: 'op1' }))
    w.schedules.insert(w.record({ operatorId: 'op1', deletedAt: '2026-12-01T00:00:00.000Z' }))
    w.schedules.insert(w.record())
    expect(w.schedules.activeCount()).toBe(1)
    expect(w.schedules.activeCountOf('op1')).toBe(1)
    expect(w.schedules.get('sch1')?.operatorId).toBe('op1')
    expect(w.schedules.get('sch3')?.operatorId ?? null).toBeNull()
  })

  it('migration 023 run twice leaves one column operator_id', () => {
    const db = new Database(':memory:')
    db.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY)')
    migration023.up(db)
    migration023.up(db)
    const columns = (db.prepare('PRAGMA table_info(schedules)').all() as { name: string }[]).filter((c) => c.name === 'operator_id')
    expect(columns).toHaveLength(1)
    db.close()
  })
})

describe('update_schedule and list_schedules', () => {
  it('only paused true raises no card and pauses; paused false raises one', async () => {
    w = await makeWorld()
    w.schedules.insert(w.record({ id: 's1', operatorId: 'op1' }))
    const paused = await w.actions.updateSchedule(CALLER, { id: 's1', paused: true })
    expect(paused).toEqual({ text: 'Paused "Job 1".', isError: false })
    expect(w.asked).toHaveLength(0)
    expect(w.schedules.get('s1')?.paused).toBe(true)
    const resumed = await w.actions.updateSchedule(CALLER, { id: 's1', paused: false })
    expect(resumed.isError).toBe(false)
    expect(w.asked).toHaveLength(1)
    expect(w.asked[0]!.toolName).toBe('mcp__dozer-operator__update_schedule')
    expect(w.schedules.get('s1')?.paused).toBe(false)
  })

  it('another change raises a card even beside paused true', async () => {
    w = await makeWorld()
    w.schedules.insert(w.record({ id: 's1', operatorId: 'op1' }))
    await w.actions.updateSchedule(CALLER, { id: 's1', paused: true, name: 'Renamed' })
    expect(w.asked).toHaveLength(1)
  })

  it('a schedule of another operator or of none returns No schedule of yours has that id. Call list_schedules.', async () => {
    w = await makeWorld()
    w.schedules.insert(w.record({ id: 'theirs', operatorId: 'other' }))
    w.schedules.insert(w.record({ id: 'none' }))
    const text = 'No schedule of yours has that id. Call list_schedules.'
    expect(await w.actions.updateSchedule(CALLER, { id: 'theirs', paused: true })).toEqual({ text, isError: true })
    expect(await w.actions.updateSchedule(CALLER, { id: 'none', paused: true })).toEqual({ text, isError: true })
    expect(w.schedules.get('theirs')?.paused).toBe(false)
  })

  it('list_schedules lists the operator schedules by name with the place, and says when there are none', async () => {
    w = await makeWorld()
    expect(await w.actions.listSchedules(CALLER)).toEqual({ text: 'You have no schedules.', isError: false })
    w.schedules.insert(w.record({ id: 'b', name: 'Beta job', operatorId: 'op1', projectPath: w.alpha, paused: true }))
    w.schedules.insert(w.record({ id: 'a', name: 'Alpha job', operatorId: 'op1' }))
    w.schedules.insert(w.record({ id: 'x', name: 'Not mine' }))
    const lines = (await w.actions.listSchedules(CALLER)).text.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^1\. Alpha job \| id a \| .* \| next run .* \| own folder$/)
    expect(lines[1]).toMatch(/^2\. Beta job \| id b \| .* \| paused \| alpha$/)
  })
})
