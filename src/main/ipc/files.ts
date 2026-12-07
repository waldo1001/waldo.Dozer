import { filesService, spaceFolderActions } from '../files/instance'
import type { SpaceFolderActions } from '../files/spaceFolder'
import type { FilesService } from '../files/service'
import { parseId } from '../sessions/validate'
import type { ClaunesApi, FileWriteBase } from '../../shared/contracts'
import { registerGroup, registerMethod } from './registry'

/** A path from the renderer: a non-empty string without NUL, resolved and checked by the service. */
function parsePath(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096 || value.includes('\0')) throw new Error('Invalid path')
  return value
}

/** Slice 153: the text of a file to write, at most 1 MiB of characters. */
function parseText(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1_048_576) throw new Error('Invalid text')
  return value
}

/** Slice 153: what the editor started from. */
function parseWriteBase(value: unknown): FileWriteBase {
  const v = value as Record<string, unknown> | null
  if (
    typeof v !== 'object' ||
    v === null ||
    typeof v.version !== 'string' ||
    v.version.length > 64 ||
    !/^\d+:\d+(\.\d+)?$/.test(v.version) ||
    (v.eol !== 'lf' && v.eol !== 'crlf') ||
    typeof v.bom !== 'boolean' ||
    typeof v.overwrite !== 'boolean'
  ) {
    throw new Error('Invalid write')
  }
  return { version: v.version, eol: v.eol, bom: v.bom, overwrite: v.overwrite }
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
    watch: async (sessionId, path) => service().watch(parseId(sessionId, 'id'), path === null ? null : parsePath(path)),
    write: async (sessionId, path, text, base) => service().write(parseId(sessionId, 'id'), parsePath(path), parseText(text), parseWriteBase(base))
  }
}

export function panelEnvironmentHandler(service: () => FilesService): ClaunesApi['panel']['environment'] {
  return async (id) => service().environment(parseId(id, 'id'))
}

/**
 * Registers `files` and the one `panel` method of this slice. `panel.environment` lives here (not in `ipc/panel.ts`, slice 17c's) because it is
 * 17b's Environment section and reads the same service; 17c registers its other `panel` methods itself (a second registration of `panel:environment` would throw, so it must leave that one out).
 */
export function registerFiles(): void {
  registerGroup('files', filesHandlers(filesService))
  registerMethod('panel', 'environment', (id) => panelEnvironmentHandler(filesService)(id as string))
}
