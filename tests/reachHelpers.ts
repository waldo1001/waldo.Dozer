import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { createReachActions, type ReachActions } from '../src/main/operators/reach/actions'
import { pauseOperatorSchedules } from '../src/main/operators/reach/pause'
import { createOperatorService } from '../src/main/operators/service'
import { OperatorStore } from '../src/main/operators/store'
import { createScheduleStore, type ScheduleRecord, type ScheduleStore } from '../src/main/schedules/store'
import type { Account, DozerApi, Operator, Profile, SessionSummary, Space } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

/** Slice 212a: a temp world for the reach tests: operator store and service, schedule store, spaces, profiles, a scripted card. Temp dirs and Test-* names only. */

export const NOW = new Date(2026, 11, 15, 8, 0)

export const space = (path: string, name: string, defaultProfileId: string | null, hidden = false): Space => ({
  path,
  name,
  lastActivityAt: '2026-12-15T10:00:00.000Z',
  lastProfileId: null,
  defaultProfileId,
  active: [],
  done: [],
  historyCount: 0,
  hidden
})

export interface World {
  root: string
  home: string
  work: string
  alpha: string
  beta: string
  hidden: string
  cdb: DozerDb
  schedules: ScheduleStore
  store: OperatorStore
  service: DozerApi['operators']
  operator: Operator
  spaces: Space[]
  profiles: Profile[]
  accounts: Account[]
  targets: TargetDeps
  emitted: Operator[][]
  /** The answers the next cards get, in order; an empty queue answers allow. */
  answers: Array<{ behavior: 'allow' | 'deny'; message?: string }>
  asked: Array<{ sessionId: string; toolName: string; input: Record<string, unknown>; decisionReason?: string }>
  settings: { operatorMaxOpen: number; operatorMaxSchedules: number }
  changed: ReturnType<typeof vi.fn>
  startFromOperator: ReturnType<typeof vi.fn>
  openStarted: { n: number }
  actions: ReachActions
  /** A schedule record to insert by hand. */
  record(over?: Partial<ScheduleRecord>): ScheduleRecord
  /** Re-reads the operator from the store. */
  current(): Operator
  close(): void
}

export const CALLER = 'conv1'

export async function makeWorld(): Promise<World> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-reach-')))
  const home = join(root, 'home')
  mkdirSync(join(home, 'chat-cwd'), { recursive: true })
  const work = join(root, 'tank')
  const alpha = join(root, 'alpha')
  const beta = join(root, 'beta')
  const hidden = join(root, 'hid')
  for (const dir of [work, alpha, beta, hidden]) mkdirSync(dir)
  const cdb = openDatabase(join(root, 'dozer.db'))
  const schedules = createScheduleStore(cdb.db)
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Home' }), makeAccount({ id: 'a2', label: 'Test-Other', configDir: '/tmp/dozer-test/accounts/a2/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-Home-Profile', accountId: 'a1' }), makeProfile({ id: 'pa', name: 'Test-Alpha-Profile', accountId: 'a2' }), makeProfile({ id: 'pb', name: 'Test-Beta-Profile', accountId: 'a1' })]
  const spaces = [space(alpha, 'alpha', 'pa'), space(beta, 'beta', 'pb'), space(hidden, 'hid', 'pa', true)]
  const targets: TargetDeps = { spaces: () => spaces, profiles: () => profiles, getAccount: (id) => accounts.find((a) => a.id === id), isDirectory: () => true }
  const emitted: Operator[][] = []
  const store = new OperatorStore(join(home, 'operators.json'))
  const service = createOperatorService({
    store,
    getProfile: (id) => profiles.find((p) => p.id === id),
    getAccount: (id) => accounts.find((a) => a.id === id),
    sessions: { list: () => [] as SessionSummary[], start: async () => ({}) as SessionSummary },
    chatFolder: () => join(home, 'chat-cwd'),
    dozerHome: () => home,
    makeHome: () => work,
    emit: (list) => emitted.push(list),
    spaces: () => spaces,
    pauseSchedules: (id) => pauseOperatorSchedules(schedules, id, () => NOW),
    now: () => NOW,
    newId: () => 'op1'
  })
  const made = await service.create({ name: 'Tank', profileId: 'p1', existingFolder: work })
  if (!made.ok) throw new Error(made.error)
  emitted.length = 0
  const answers: World['answers'] = []
  const asked: World['asked'] = []
  const settings = { operatorMaxOpen: 5, operatorMaxSchedules: 20 }
  const changed = vi.fn()
  const startFromOperator = vi.fn(async () => ({ text: 'started', isError: false }))
  const openStarted = { n: 0 }
  const current = (): Operator => store.get('op1')!
  const actions = createReachActions({
    operators: { ofSession: () => (current().removedAt === null ? current() : undefined), service },
    targets,
    store: schedules,
    now: () => NOW,
    summaryOf: (id) => ({ id, projectPath: work, profileId: 'p1', origin: 'dozer', status: 'idle' }) as SessionSummary,
    ask: async (sessionId, toolName, input, opts) => {
      asked.push({ sessionId, toolName, input, ...(opts.decisionReason !== undefined ? { decisionReason: opts.decisionReason } : {}) })
      return answers.shift() ?? { behavior: 'allow' }
    },
    onSchedulesChanged: changed,
    settings: () => settings,
    openStarted: () => openStarted.n,
    startFromOperator
  })
  let n = 0
  const record = (over: Partial<ScheduleRecord> = {}): ScheduleRecord => {
    n += 1
    return {
      id: `sch${n}`,
      name: `Job ${n}`,
      prompt: 'Say hi',
      cron: '0 9 * * *',
      permissionMode: 'default',
      model: null,
      profileId: 'p1',
      projectPath: work,
      sourceSessionId: null,
      paused: false,
      deletedAt: null,
      lastSlotAt: null,
      attention: null,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      ...over
    }
  }
  return { root, home, work, alpha, beta, hidden, cdb, schedules, store, service, operator: made.operator, spaces, profiles, accounts, targets, emitted, answers, asked, settings, changed, startFromOperator, openStarted, actions, record, current, close: () => (cdb.close(), rmSync(root, { recursive: true, force: true })) }
}
