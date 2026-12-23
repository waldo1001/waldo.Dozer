import { isAbsolute } from 'node:path'
import type { Profile, SessionSummary, Space } from '../../shared/contracts'
import type { ProjectRecord } from '../db/repositories'
import { buildSpaces } from './buildSpaces'
import type { FolderClass } from './folderClass'

export interface SpacesDeps {
  sessions: { list(): SessionSummary[] }
  projects: {
    touch(path: string, at?: string, profileId?: string): void
    list(): ProjectRecord[]
    setHidden(path: string, at: string | null): void
    setDefaultProfile(path: string, profileId: string | null): void
    setFavorite(path: string, at: string | null): void
  }
  profiles(): Pick<Profile, 'id' | 'deletedAt'>[]
  /** Decision 112: what a folder is. Required, so forgetting it is a type error. */
  classifyFolder(path: string): FolderClass
  /** Slice 45, B9: whether a folder is the chat folder, which is never a space. */
  isChat?: (path: string) => boolean
  /** Slice 210 (B4): whether a folder is an operator's, which is never a space. */
  isOperatorHome?: (path: string) => boolean
  /** Slice 56: the branch of a space folder; omitted in tests that do not care (branch is then null). */
  readBranch?: (path: string) => string | null
  /** Slice 134a: the normalised origin of a space folder's repo; omitted in tests that do not care (originKey is then null). */
  readOrigin?: (path: string) => string | null
  now?: () => Date
}

export function assertFolder(path: unknown): string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 4000 || !isAbsolute(path)) throw new Error('The space path must be an absolute folder path')
  return path
}

/** Decisions 77, 78: reads spaces from the database, hides and shows them, and records which profile started a session where. */
export function createSpacesService(deps: SpacesDeps) {
  const now = (): Date => (deps.now ?? (() => new Date()))()
  return {
    list(): Space[] {
      const spaces = buildSpaces(deps.sessions.list(), deps.projects.list(), deps.profiles(), { classify: deps.classifyFolder, isChat: deps.isChat, isOperatorHome: deps.isOperatorHome })
      return spaces.map((space) => ({ ...space, branch: deps.readBranch?.(space.path) ?? null, originKey: deps.readOrigin?.(space.path) ?? null }))
    },
    hide(path: string): void {
      const folder = assertFolder(path)
      deps.projects.setHidden(folder, now().toISOString())
      deps.projects.setFavorite(folder, null) // slice 102 (P5): a hidden space is no favorite
    },
    unhide(path: string): void {
      deps.projects.setHidden(assertFolder(path), null)
    },
    /** Decision 88: pins a profile as the default of a folder (null clears it). Unknown or deleted profiles are refused. */
    setDefaultProfile(path: string, profileId: string | null): void {
      const folder = assertFolder(path)
      if (profileId !== null && !deps.profiles().some((p) => p.id === profileId && p.deletedAt === null)) {
        throw new Error('Unknown profile: it cannot be the default of a space')
      }
      deps.projects.setDefaultProfile(folder, profileId)
    },
    /** Slice 102: adds or removes a favorite. A hidden space cannot become one (P11.1); taking the flag away always works. */
    setFavorite(path: string, favorite: boolean): void {
      const folder = assertFolder(path)
      if (typeof favorite !== 'boolean') throw new Error('Favorite must be true or false')
      if (favorite && deps.projects.list().some((p) => p.path === folder && p.hiddenAt !== null)) throw new Error('Unhide the space first')
      deps.projects.setFavorite(folder, favorite ? now().toISOString() : null)
    },
    /** Whenever a session starts: the folder becomes recent and its remembered profile is the one that started it. */
    recordStart(start: { projectPath: string; profileId: string }): void {
      deps.projects.touch(start.projectPath, now().toISOString(), start.profileId)
    }
  }
}

export type SpacesService = ReturnType<typeof createSpacesService>
