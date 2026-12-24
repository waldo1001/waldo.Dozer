import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// The IPC handlers of `sessions` run against the manager of the test and a spy for `recordStart` (pattern of chatHandoverManager).
const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(), manager: null as unknown, recordStart: null as unknown }))
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => Promise<unknown>) => ipc.handlers.set(channel, (...args) => fn({}, ...args)) }, dialog: {} }))
vi.mock('../src/main/sessions/singleton', () => ({ sessionManager: () => ipc.manager }))
vi.mock('../src/main/spaces/instance', () => ({ spacesService: () => ({ recordStart: (...args: unknown[]) => (ipc.recordStart as (...a: unknown[]) => void)(...args) }) }))
vi.mock('../src/main/db', () => ({ projectsRepo: { recent: () => [] } }))

import type { HandoverCopyResult } from '../src/main/handover/copy'
import type { HandoverSource } from '../src/main/handover/source'
import { registerSessions } from '../src/main/ipc/sessions'
import type { HandoverDeps } from '../src/main/sessions/manager'
import { realOrGiven } from '../src/main/sessions/realPath'
import type { ScheduleRecord } from '../src/main/schedules/store'
import type { SessionSummary } from '../src/shared/contracts'
import { operatorOfPath } from '../src/shared/operators'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/** Slice 218 (B1): every session start stores the real path of its folder. */

const RESUME = '11111111-1111-4111-8111-111111111111'
const SOURCE_ID = '22222222-2222-4222-8222-222222222222'
const MISSING = '/no/such/folder-218'

// POSIX links: Windows needs a privilege to make a symlink.
describe.skipIf(process.platform === 'win32')('a folder reached through a link (slice 218)', () => {
  let root: string
  let work: string
  let link: string
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-realpath-')))
    work = join(root, 'work')
    link = join(root, 'link')
    mkdirSync(work)
    symlinkSync(work, link)
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('realOrGiven resolves a link and leaves a missing path as given', () => {
    expect(realOrGiven(link)).toBe(work)
    expect(realOrGiven(MISSING)).toBe(MISSING)
  })

  it('a start stores the real path and launches the CLI in it', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: link, firstMessage: 'x' })
    expect(s.projectPath).toBe(work)
    expect(h.repository.get(s.id)!.projectPath).toBe(work)
    expect(h.runs[0]!.options.cwd).toBe(work)
  })

  it('a folder that does not exist keeps the path as given', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: MISSING, firstMessage: 'x' })
    expect(h.repository.get(s.id)!.projectPath).toBe(MISSING)
  })

  it('a resume of a session stored with the link path stores the real path', async () => {
    const h = createHarness()
    h.repository.upsert(summary({ id: RESUME, profileId: 'p1', accountId: 'a1', projectPath: link, status: 'done' }))
    await h.manager.start({ profileId: 'p1', projectPath: link, resumeSessionId: RESUME, firstMessage: 'again' })
    expect(h.runs[0]!.options.resume).toBe(RESUME)
    expect(h.repository.get(RESUME)!.projectPath).toBe(work)
  })

  it('a scheduled run stores the real path', async () => {
    const h = createHarness()
    const schedule: ScheduleRecord = {
      id: 'sch1',
      name: 'Sweep',
      prompt: 'sweep',
      cron: '0 8 * * *',
      permissionMode: 'default',
      model: null,
      profileId: 'p1',
      projectPath: link,
      sourceSessionId: null,
      paused: false,
      deletedAt: null,
      lastSlotAt: null,
      attention: null,
      createdAt: '2026-12-15T00:00:00.000Z',
      updatedAt: '2026-12-15T00:00:00.000Z'
    }
    const run = await h.manager.startScheduledRun(schedule, null, new Date())
    expect(h.repository.get(run.id)!.projectPath).toBe(work)
  })

  it('a handover stores the real path of the source folder', async () => {
    const SOURCE: HandoverSource = { kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 2048 }], bytes: 2048 }
    const COPIED: HandoverCopyResult = { from: 'account', files: 1, reused: 0, bytes: 2048 }
    const accounts = [makeAccount({ id: 'a1', label: 'Alpha' }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/dozer-test/accounts/b1/claude' })]
    const profiles = [makeProfile({ id: 'p1', name: 'On Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })]
    const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => accounts, locate: async () => SOURCE, copy: async () => COPIED }
    const h = createHarness(profiles, accounts, { handover })
    h.repository.upsert(summary({ id: SOURCE_ID, profileId: 'p1', accountId: 'a1', projectPath: link, status: 'done' }))
    const created = await h.manager.continueOnAccount(SOURCE_ID, 'pb')
    expect(created.projectPath).toBe(work)
  })

  it('a session started through a link belongs to the operator of the real folder', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: link, firstMessage: 'x' })
    expect(operatorOfPath([{ homePath: work, removedAt: null }], s.projectPath)).toBeDefined()
  })

  it('the IPC start records the space with the real path', async () => {
    const h = createHarness()
    ipc.handlers.clear()
    registerSessions()
    ipc.manager = h.manager
    const recordStart = vi.fn()
    ipc.recordStart = recordStart
    const started = (await ipc.handlers.get('sessions:start')!({ profileId: 'p1', projectPath: link, firstMessage: 'x' })) as SessionSummary
    expect(started.projectPath).toBe(work)
    expect(recordStart).toHaveBeenCalledWith({ projectPath: work, profileId: 'p1' })
  })
})
