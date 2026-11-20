import { describe, expect, it, vi } from 'vitest'
import { FOLDER_GONE, NOT_A_SPACE, createSpaceFolderActions, type SpaceFolderDeps } from '../src/main/files/spaceFolder'
import { filesHandlers } from '../src/main/ipc/files'
import type { FilesService } from '../src/main/files/service'
import { API_GROUPS } from '../src/shared/ipc'

function setup(over: Partial<SpaceFolderDeps> = {}) {
  const deps = {
    spaces: () => [{ path: '/s/alpha' }],
    isDirectory: vi.fn(() => true),
    showItemInFolder: vi.fn(),
    openFolderInVsCode: vi.fn(async () => {}),
    ...over
  }
  return { deps, actions: createSpaceFolderActions(deps) }
}

const BAD: unknown[] = ['/s/other', '/s/alpha/', '/s/alpha/../alpha', 42, undefined]

describe('space folder actions (slice 89)', () => {
  it('reveal resolves and shows the folder, nothing else', async () => {
    const { deps, actions } = setup()
    await expect(actions.reveal('/s/alpha')).resolves.toBeUndefined()
    expect(deps.showItemInFolder).toHaveBeenCalledTimes(1)
    expect(deps.showItemInFolder).toHaveBeenCalledWith('/s/alpha')
    expect(deps.openFolderInVsCode).not.toHaveBeenCalled()
  })

  it('openInVsCode resolves and opens the folder, nothing else', async () => {
    const { deps, actions } = setup()
    await expect(actions.openInVsCode('/s/alpha')).resolves.toBeUndefined()
    expect(deps.openFolderInVsCode).toHaveBeenCalledTimes(1)
    expect(deps.openFolderInVsCode).toHaveBeenCalledWith('/s/alpha')
    expect(deps.showItemInFolder).not.toHaveBeenCalled()
  })

  it.each(BAD)('reveal(%j) is not a space', async (bad) => {
    const { deps, actions } = setup()
    await expect(actions.reveal(bad)).rejects.toThrow(NOT_A_SPACE)
    expect(deps.isDirectory).not.toHaveBeenCalled()
    expect(deps.showItemInFolder).not.toHaveBeenCalled()
  })

  it.each(BAD)('openInVsCode(%j) is not a space', async (bad) => {
    const { deps, actions } = setup()
    await expect(actions.openInVsCode(bad)).rejects.toThrow(NOT_A_SPACE)
    expect(deps.isDirectory).not.toHaveBeenCalled()
    expect(deps.openFolderInVsCode).not.toHaveBeenCalled()
  })

  it('a missing folder rejects FOLDER_GONE and calls nothing', async () => {
    const { deps, actions } = setup({ isDirectory: vi.fn(() => false) })
    await expect(actions.reveal('/s/alpha')).rejects.toThrow(FOLDER_GONE)
    await expect(actions.openInVsCode('/s/alpha')).rejects.toThrow(FOLDER_GONE)
    expect(deps.showItemInFolder).not.toHaveBeenCalled()
    expect(deps.openFolderInVsCode).not.toHaveBeenCalled()
  })

  it('the VS Code text passes through', async () => {
    const { actions } = setup({ openFolderInVsCode: vi.fn(async () => Promise.reject(new Error('VS Code is not installed.'))) })
    await expect(actions.openInVsCode('/s/alpha')).rejects.toThrow('VS Code is not installed.')
  })
})

describe('files IPC for spaces (slice 89)', () => {
  it('forwards to the space folder actions', async () => {
    const actions = { reveal: vi.fn(async () => undefined), openInVsCode: vi.fn(async () => undefined) }
    const handlers = filesHandlers(() => ({}) as unknown as FilesService, () => actions)
    await handlers.revealSpace('/x')
    await handlers.openSpaceInVsCode('/x')
    expect(actions.reveal).toHaveBeenCalledWith('/x')
    expect(actions.openInVsCode).toHaveBeenCalledWith('/x')
  })

  it('the group stays and one-argument handlers have both methods', () => {
    expect(API_GROUPS).toContain('files')
    const handlers = filesHandlers(() => ({}) as unknown as FilesService)
    expect(typeof handlers.revealSpace).toBe('function')
    expect(typeof handlers.openSpaceInVsCode).toBe('function')
  })
})
