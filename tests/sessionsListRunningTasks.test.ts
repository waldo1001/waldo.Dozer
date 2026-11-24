import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { busySessions } from '../src/main/overview/quitGuard'
import { createSpacesService } from '../src/main/spaces/service'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

const frame = (subtype: string, over: Record<string, unknown>): SDKMessage => ({ type: 'system', subtype, uuid: 'u', session_id: 's', ...over }) as unknown as SDKMessage

// A folder outside the temp roots (temp folders are not spaces); nothing is ever created there.
const PROJECT = '/w/slice101-project'

let dir: string | undefined
let cdb: ClaunesDb | undefined

// The stored rows come from the real SQLite repository, as in the app: `runningTasks` is not a column, so it is lost on a write.
// (The harness's in-memory repository spreads the whole summary, which would hide the bug.)
async function started() {
  dir = mkdtempSync(join(tmpdir(), 'claunes-list101-'))
  cdb = openDatabase(join(dir, 'claunes.db'))
  const h = createHarness([makeProfile()], [makeAccount()], { repository: makeSessionsRepo(cdb) })
  const summary = await h.manager.start({ profileId: 'p1', projectPath: PROJECT, firstMessage: 'hi' })
  const run = h.runs[h.runs.length - 1]!
  run.emit(systemInit(summary.id))
  await flush()
  return { ...h, id: summary.id, run }
}

const subagent = (id: string): SDKMessage => frame('task_started', { task_id: id, description: 'inner', task_type: 'local_agent', subagent_type: 'inner' })
const shell = (id: string): SDKMessage => frame('task_started', { task_id: id, description: 'sleep', task_type: 'local_bash' })

type Started = Awaited<ReturnType<typeof started>>
const row = (h: Started) => h.manager.list().find((s) => s.id === h.id)!

afterEach(() => {
  cdb?.close()
  cdb = undefined
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

describe('slice 101: SessionManager.list() carries runningTasks of the open session', () => {
  it('an idle session with a running subagent: runningTasks 1', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(row(h)).toMatchObject({ status: 'idle', runningTasks: 1 })
  })

  it('a running shell task counts too: 2', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(shell('B'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(row(h)).toMatchObject({ status: 'idle', runningTasks: 2 })
  })

  it('a completed task_notification brings the list row back to 0', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(frame('task_notification', { task_id: 'A', status: 'completed', summary: 'done', output_file: '/x' }))
    await flush()
    expect(row(h)).toMatchObject({ runningTasks: 0 })
  })

  it('a session without task frames has no runningTasks key', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect('runningTasks' in row(h)).toBe(false)
  })

  it('list() writes nothing: the stored row still has no runningTasks', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(row(h).runningTasks).toBe(1)
    const stored = makeSessionsRepo(cdb!).list().find((s) => s.id === h.id)!
    expect('runningTasks' in stored).toBe(false)
  })

  it('the spaces service built over the manager shows runningTasks 1 on the session in Space.active', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    const spaces = createSpacesService({
      sessions: h.manager,
      projects: makeProjectsRepo(cdb!),
      profiles: () => h.profiles,
      classifyFolder: () => ({ kind: 'repo' }),
      now: () => new Date('2026-11-05T12:00:00.000Z')
    })
    const space = spaces.list().find((s) => s.path === PROJECT)
    expect(space).toBeDefined()
    expect(space!.active[0]).toMatchObject({ id: h.id, runningTasks: 1 })
  })

  it('busySessions(manager.list()) contains the idle session with a running subagent', async () => {
    const h = await started()
    h.run.emit(subagent('A'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(busySessions(h.manager.list()).map((s) => s.id)).toEqual([h.id])
  })
})
