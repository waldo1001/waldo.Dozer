import { homedir } from 'node:os'
import { join } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'
import { moveDataFolder, type MoveDeps, type MoveResult } from './dataMove'
import type { LegacyOption } from './legacyPath'

/**
 * Slice 190e (rule 5): which folders the start may move, and the move run so that it never throws. `src/main/index.ts` asks these before it opens
 * the log or the database. Pure apart from the move itself; the caller passes the home folder and the Electron `appData` folder.
 */
export interface MoveContext {
  /** `~/.claunes`, or `DOZER_TEST_OLD_HOME` in a test copy. */
  oldHome: string
  /** `~/.dozer`, or `DOZER_HOME` in a test copy. */
  newHome: string
  /** The app data folder of the old app (`waldo-claunes-agents`): its `SingletonLock` names the pid of a running old app; its `Local Storage` is the layout. */
  oldAppData: string
}

/**
 * A real launch (no `DOZER_HOME`) moves `~/.claunes`. With `DOZER_HOME` set nothing moves, except in a test copy that also sets `DOZER_TEST_OLD_HOME`
 * (a folder next to `DOZER_HOME`, checked by `testOldHomeRefusal`): that folder moves to `DOZER_HOME`, and its old app data is `<folder>.user-data`.
 */
export function moveContext(env: NodeJS.ProcessEnv, where: { home: string; appData: string }): MoveContext | null {
  const dozerHome = env['DOZER_HOME']
  if (dozerHome === undefined) {
    return { oldHome: join(where.home, '.claunes'), newHome: join(where.home, '.dozer'), oldAppData: join(where.appData, 'waldo-claunes-agents') }
  }
  const old = env['DOZER_TEST_OLD_HOME']
  if (old !== undefined && isTestCopy(env)) return { oldHome: old, newHome: dozerHome, oldAppData: `${old}.user-data` }
  return null
}

/** The `legacy` option of `deleteAccount`, `deleteProfile` and the archive indexer: the same two folders, or none when nothing moves. */
export function legacyOption(ctx: MoveContext | null): LegacyOption | undefined {
  return ctx === null ? undefined : { oldHome: ctx.oldHome, newHome: ctx.newHome }
}

/** `legacyOption` for the running process. No Electron needed: only the two data folders are used. */
export function currentLegacy(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): LegacyOption | undefined {
  return legacyOption(moveContext(env, { home, appData: '' }))
}

/**
 * `moveDataFolder`, except that an unexpected error in steps 5 to 8 (it is not caught there: the next start finishes the job) becomes a refusal,
 * so the start shows the error box "Dozer did not start" and exits with 78 like every other refusal, never a crash before a window.
 */
export function runStartMove(ctx: MoveContext, deps: Pick<MoveDeps, 'platform' | 'isAlive' | 'now' | 'inject'>): MoveResult {
  try {
    return moveDataFolder({ oldHome: ctx.oldHome, newHome: ctx.newHome, oldAppData: ctx.oldAppData, ...deps })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    // P23, decision 2198: this is the text of an unexpected error in steps 5 to 8 of the move; the start stops with exit 78 and the box "Dozer did not start".
    return { kind: 'refused', text: `The data folder could not be moved: ${reason}. Dozer tries again at the next start.` }
  }
}
