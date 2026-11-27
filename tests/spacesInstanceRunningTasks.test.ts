import { describe, expect, it, vi } from 'vitest'
import { summary } from './overviewHelpers'

// Slice 101 hotfix: the app's own `spacesService()` must read the session manager (which overlays the live `runningTasks`), not the
// stored repository. The slice 101 tests built their own service over the manager, so they never saw the real wiring.

const stored = summary({ id: 's1', projectPath: '/work/alpha', status: 'idle' })

vi.mock('../src/main/sessions/singleton', () => ({
  sessionManager: () => ({ list: () => [{ ...stored, runningTasks: 1 }] })
}))

vi.mock('../src/main/db', () => ({
  getDb: () => {
    throw new Error('not in this test')
  },
  sessionsRepo: { list: () => [stored] },
  projectsRepo: { list: () => [], touch: () => undefined, setHidden: () => undefined, setDefaultProfile: () => undefined, setFavorite: () => undefined }
}))

vi.mock('../src/main/profiles/instance', () => ({ getProfileStore: () => ({ list: () => [] }) }))
vi.mock('../src/main/spaces/branch', () => ({ spaceBranch: () => null }))

describe('spacesService() of the running app', () => {
  it('shows runningTasks of an idle session with a running subagent in Space.active', async () => {
    const { spacesService } = await import('../src/main/spaces/instance')
    const space = spacesService()
      .list()
      .find((s) => s.path === '/work/alpha')
    expect(space?.active.map((s) => [s.id, s.status, s.runningTasks])).toEqual([['s1', 'idle', 1]])
  })
})
