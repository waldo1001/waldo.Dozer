import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { createScheduleApi } from '../src/main/schedules/instance'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import type { AccountProvider } from '../src/shared/contracts'

// Slice 213a (B2.1, B2.5): the column `provider_mode`, and what the screen's update does with `providerMode`.
let dir: string
let cdb: DozerDb
let store: ScheduleStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dozer-sched-provider-'))
  cdb = openDatabase(join(dir, 'c.db'))
  store = createScheduleStore(cdb.db)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const NOW = new Date(2026, 10, 18, 10, 7, 0)
const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => ({
  id: 's-1',
  name: 'Watch',
  prompt: 'check the build',
  cron: '0 8 * * *',
  permissionMode: 'default',
  model: null,
  providerMode: null,
  profileId: 'pc',
  projectPath: dir,
  sourceSessionId: 'src',
  paused: false,
  deletedAt: null,
  lastSlotAt: '2026-11-18T05:00:00.000Z',
  attention: null,
  createdAt: '2026-11-17T09:00:00.000Z',
  updatedAt: '2026-11-17T09:00:00.000Z',
  ...over
})

const providers: Record<string, AccountProvider> = { pc: 'claude', px: 'codex', pk: 'copilot' }
const api = () =>
  createScheduleApi({
    store,
    now: () => NOW,
    summaryOf: () => undefined,
    runNow: async () => ({ ok: true, sessionId: 'run9' }),
    reopen: async () => undefined,
    onChanged: () => undefined,
    providerOfProfile: (id) => providers[id] ?? 'claude'
  }).api

describe('the migration', () => {
  it('adds provider_mode once, however often it runs', () => {
    const migration = ALL_MIGRATIONS.find((m) => m.name === 'schedule_provider_mode')!
    expect(migration).toBeDefined()
    migration.up(cdb.db)
    migration.up(cdb.db)
    const columns = (cdb.db.prepare('PRAGMA table_info(schedules)').all() as { name: string }[]).filter((c) => c.name === 'provider_mode')
    expect(columns).toHaveLength(1)
    expect(ALL_MIGRATIONS.map((m) => m.version)).toEqual([...ALL_MIGRATIONS.map((m) => m.version)].sort((a, b) => a - b))
  })
})

describe('the store', () => {
  it('keeps the provider mode, null for a Claude schedule', () => {
    store.insert(record())
    store.insert(record({ id: 's-2', profileId: 'px', providerMode: 'readOnly' }))
    expect(store.get('s-1')!.providerMode).toBeNull()
    expect(store.get('s-2')!.providerMode).toBe('readOnly')
    expect(store.patch('s-2', { providerMode: 'workspace' }).providerMode).toBe('workspace')
  })
})

describe('schedules.update with providerMode', () => {
  it('saves a mode of the provider on a Codex and a Copilot schedule and shows it in the view', async () => {
    store.insert(record({ id: 's-x', profileId: 'px', providerMode: 'workspace' }))
    store.insert(record({ id: 's-k', profileId: 'pk', providerMode: 'ask' }))
    expect(await api().update('s-x', { providerMode: 'readOnly' })).toMatchObject({ ok: true, schedule: { providerMode: 'readOnly', permissionMode: 'default' } })
    expect(await api().update('s-k', { providerMode: 'autopilot' })).toMatchObject({ ok: true, schedule: { providerMode: 'autopilot' } })
    expect(store.get('s-x')!.providerMode).toBe('readOnly')
  })

  it('refuses a mode that is not in the list of the provider, with the text of B2.2', async () => {
    store.insert(record({ id: 's-x', profileId: 'px', providerMode: 'workspace' }))
    store.insert(record({ id: 's-k', profileId: 'pk', providerMode: 'ask' }))
    expect(await api().update('s-x', { providerMode: 'plan' })).toEqual({ ok: false, error: 'The mode must be one of workspace, readOnly.' })
    expect(await api().update('s-k', { providerMode: 'plan' })).toEqual({ ok: false, error: 'The mode must be one of ask, acceptEdits, autopilot.' })
    expect(store.get('s-x')!.providerMode).toBe('workspace')
  })

  it('refuses the key on a Claude schedule', async () => {
    store.insert(record())
    expect(await api().update('s-1', { providerMode: 'workspace' })).toEqual({ ok: false, error: 'This schedule has no provider mode.' })
  })

  it('a Codex schedule changes its name without touching the provider mode', async () => {
    store.insert(record({ id: 's-x', profileId: 'px', providerMode: 'readOnly' }))
    expect(await api().update('s-x', { name: 'Renamed' })).toMatchObject({ ok: true, schedule: { name: 'Renamed', providerMode: 'readOnly' } })
  })
})
