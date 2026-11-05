import { projectsRepo, sessionsRepo } from '../db'
import { getProfileStore } from '../profiles/instance'
import { createSpacesService, type SpacesService } from './service'

let instance: SpacesService | undefined

/** The one spaces service of the running app, on the default repositories. Tests build their own with `createSpacesService`. */
export function spacesService(): SpacesService {
  instance ??= createSpacesService({ sessions: sessionsRepo, projects: projectsRepo, profiles: () => getProfileStore().list() })
  return instance
}
