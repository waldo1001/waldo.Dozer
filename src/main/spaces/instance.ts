import { homedir, tmpdir } from 'node:os'
import { projectsRepo, sessionsRepo } from '../db'
import { isChatPath } from '../../shared/chat'
import { getProfileStore } from '../profiles/instance'
import { chatFolder } from '../sessions/chat'
import { spaceBranch } from './branch'
import { classifyFolder, defaultTempRoots, hasGitDirectory } from './folderClass'
import { createSpacesService, type SpacesService } from './service'

let instance: SpacesService | undefined

/** The one spaces service of the running app, on the default repositories. Tests build their own with `createSpacesService`. */
export function spacesService(): SpacesService {
  const tempRoots = defaultTempRoots(tmpdir(), homedir())
  instance ??= createSpacesService({
    sessions: sessionsRepo,
    projects: projectsRepo,
    profiles: () => getProfileStore().list(),
    readBranch: spaceBranch,
    isChat: (path) => isChatPath(path, chatFolder()),
    classifyFolder: (path) => classifyFolder(path, { hasGitDir: hasGitDirectory, tempRoots })
  })
  return instance
}
