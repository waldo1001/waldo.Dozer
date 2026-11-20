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
  }
  profiles(): Pick<Profile, 'id' | 'deletedAt'>[]
  /** Decision 112: what a folder is. Required, so forgetting it is a type error. */
  classifyFolder(path: string): FolderClass
  /** Slice 45, B9: whether a folder is the chat folder, which is never a space. */
  isChat?: (path: string) => boolean
  /** Slice 56: the branch of a space folder; omitted in tests that do not care (branch is then null). */
  readBranch?: (path: string) => string | null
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
      const spaces = buildSpaces(deps.sessions.list(), deps.projects.list(), deps.profiles(), { classify: deps.classifyFolder, isChat: deps.isChat })
      return spaces.map((space) => ({ ...space, branch: deps.readBranch?.(space.path) ?? null }))
    },
    hide(path: string): void {
      deps.projects.setHidden(assertFolder(path), now().toISOString())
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
    /** Whenever a session starts: the folder becomes recent and its remembered profile is the one that started it. */
    recordStart(start: { projectPath: string; profileId: string }): void {
      deps.projects.touch(start.projectPath, now().toISOString(), start.profileId)
    }
  }
}

export type SpacesService = ReturnType<typeof createSpacesService>
