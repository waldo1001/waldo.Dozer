import { renameSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { getDb, projectsRepo, sessionsRepo } from '../db'
import { isChatPath } from '../../shared/chat'
import { currentDataPath, isLinkSync, legacyHomes } from '../platform/legacyPath'
import { dozerHome, paths } from '../platform/paths'
import { isOperatorHomePath } from '../operators/home'
import { operatorStore } from '../operators/instance'
import { getProfileStore } from '../profiles/instance'
import { moveToTrash } from '../profiles/trash'
import { scheduleRuntime } from '../schedules/instance'
import { chatFolder } from '../sessions/chat'
import { sessionManager } from '../sessions/singleton'
import { spaceBranch } from './branch'
import { spaceOriginKey } from './origin'
import { createDeleteSpace, type DeleteSpace } from './deleteSpace'
import { trashRefusal } from './deleteGuard'
import { classifyFolder, defaultTempRoots, hasGitDirectory } from './folderClass'
import { createSpacesService, type SpacesService } from './service'

let instance: SpacesService | undefined

/** The one spaces service of the running app, on the default repositories. Tests build their own with `createSpacesService`. */
export function spacesService(): SpacesService {
  const tempRoots = defaultTempRoots(tmpdir(), homedir())
  instance ??= createSpacesService({
    // Slice 101 hotfix: the manager, not `sessionsRepo`. Only `SessionManager.list()` puts the live `runningTasks` on a stored row, so
    // reading the repository showed an idle session with a running subagent as ⚪ in the sidebar. Lazy, so module load order does not matter.
    sessions: { list: () => sessionManager().list() },
    projects: projectsRepo,
    profiles: () => getProfileStore().list(),
    readBranch: spaceBranch,
    readOrigin: spaceOriginKey,
    isChat: (path) => isChatPath(path, chatFolder()),
    // Slice 210 (B4): an operator's folder is never a space, nor is a folder under `<DOZER_HOME>/operators/`.
    isOperatorHome: (path) => isOperatorHomePath(operatorStore().list(), path, paths.operatorsDir()),
    classifyFolder: (path) => classifyFolder(path, { hasGitDir: hasGitDirectory, tempRoots })
  })
  return instance
}

let deleter: DeleteSpace | undefined

/**
 * Slice 90 (P17): the one trash function. In a test copy (`DOZER_TEST_COPY=1`) with `DOZER_TRASH_DIR` set to an absolute path, "the Trash" is that
 * folder (a rename), so a smoke run never touches the macOS Trash; in any other launch the variable is ignored.
 */
export function trashFunction(env: NodeJS.ProcessEnv = process.env, native: (path: string) => Promise<void> = moveToTrash): (path: string) => Promise<void> {
  const dir = env['DOZER_TRASH_DIR']
  if (env['DOZER_TEST_COPY'] === '1' && dir !== undefined && isAbsolute(dir)) return async (path) => renameSync(path, join(dir, basename(path)))
  return native
}

/** The one Remove/Trash service of the running app (slice 90). Tests build their own with `createDeleteSpace`. */
export function deleteSpace(): DeleteSpace {
  deleter ??= (() => {
    const files = getDb().db.prepare('SELECT DISTINCT archive_path FROM archive_files WHERE session_id = ?')
    return createDeleteSpace({
      spaces: spacesService(),
      sessions: sessionsRepo,
      projects: projectsRepo,
      schedules: () => scheduleRuntime().store.list(),
      archiveFilesOf: (id) => (files.all(id) as { archive_path: string }[]).map((row) => row.archive_path),
      transaction: (fn) => getDb().transaction(fn),
      archiveRoot: paths.archive(),
      stagingRoot: join(dozerHome(), 'trash-staging'),
      refusal: (path) =>
        trashRefusal(path, {
          home: homedir(),
          // Slice 190c (P1): both data folders, and the data folder where it really is while `~/.claunes` is a link to `~/.dozer`.
          protectedDirs: [dozerHome(), currentDataPath(dozerHome(), legacyHomes().oldHome, legacyHomes().newHome, isLinkSync), legacyHomes().oldHome, legacyHomes().newHome, join(homedir(), '.claude'), join(homedir(), '.codex'), join(homedir(), '.copilot'), join(homedir(), '.clauth'), chatFolder()],
          appPaths: [process.env['DOZER_APP'], process.execPath].filter((p): p is string => typeof p === 'string' && p !== '')
        }),
      moveToTrash: trashFunction()
    })
  })()
  return deleter
}
