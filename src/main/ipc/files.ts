import { ipcMain } from 'electron'
import { filesService, spaceFolderActions } from '../files/instance'
import type { SpaceFolderActions } from '../files/spaceFolder'
import type { FilesService } from '../files/service'
import { parseId } from '../sessions/validate'
import type { ClaunesApi } from '../../shared/contracts'
import { channelFor } from '../../shared/ipc'
import { registerGroup } from './registry'

/** A path from the renderer: a non-empty string without NUL, resolved and checked by the service. */
function parsePath(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096 || value.includes('\0')) throw new Error('Invalid path')
  return value
}

/** The renderer is untrusted input: every argument is validated here, the service never sees a raw value. */
export function filesHandlers(service: () => FilesService, spaceFolder: () => SpaceFolderActions = spaceFolderActions): ClaunesApi['files'] {
  return {
    list: async (sessionId, dir) => service().list(parseId(sessionId, 'id'), parsePath(dir)),
    read: async (sessionId, path) => service().read(parseId(sessionId, 'id'), parsePath(path)),
    open: async (sessionId, path) => service().open(parseId(sessionId, 'id'), parsePath(path)),
    reveal: async (sessionId, path) => service().reveal(parseId(sessionId, 'id'), parsePath(path)),
    openInVsCode: async (sessionId) => service().openInVsCode(parseId(sessionId, 'id')),
    revealSpace: async (path) => spaceFolder().reveal(path),
    openSpaceInVsCode: async (path) => spaceFolder().openInVsCode(path),
    watch: async (sessionId, path) => service().watch(parseId(sessionId, 'id'), path === null ? null : parsePath(path))
  }
}

export function panelEnvironmentHandler(service: () => FilesService): ClaunesApi['panel']['environment'] {
  return async (id) => service().environment(parseId(id, 'id'))
}

/**
 * Registers `files` and the one `panel` method of this slice. `panel.environment` lives here (not in `ipc/panel.ts`, slice 17c's) because it is
 * 17b's Environment section and reads the same service; 17c registers its other `panel` methods itself (a second `ipcMain.handle` on `panel:environment` would throw, so it must leave that one out).
 */
export function registerFiles(): void {
  registerGroup('files', filesHandlers(filesService))
  ipcMain.handle(channelFor('panel', 'environment'), (_event, id: unknown) => panelEnvironmentHandler(filesService)(id as string))
}
