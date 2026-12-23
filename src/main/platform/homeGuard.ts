import { realpathSync, statSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, join, parse, resolve, sep } from 'node:path'
import type { PlatformPath } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'

/**
 * Slice 40: a test copy or a launch from an agent session must never run on the user's real data. Without a safe
 * DOZER_HOME the app refuses to start (src/main/index.ts). Pure apart from the default `realpath` and `idOf`; no Electron import.
 * Slice 220a: on macOS a /System/Volumes/Data spelling is the same folder as the plain path (a firmlink); resolveDeep drops the prefix when both have the same device and inode.
 */

/**
 * `lowered` is a file system root: `/` on POSIX, a drive root such as `c:\\` on Windows (where `sep` alone would miss it).
 * `flavour` is only for tests, so the Windows rule runs on the Mac.
 */
export function isFilesystemRoot(lowered: string, flavour: Pick<PlatformPath, 'parse'> = { parse }): boolean {
  return lowered === flavour.parse(lowered).root.toLowerCase()
}

// Slice 190e (P1): `.dozer` is the data folder of Dozer; `.claunes` is the old one, which stays as a link to it; the others are the setup source and the login store.
const REAL_FOLDERS = ['.dozer', '.claunes', '.claude', '.clauth'] as const

/** os.homedir() (reads HOME) and os.userInfo().homedir (the passwd entry), without empty values and duplicates. */
export function loginHomes(): string[] {
  const homes: string[] = []
  const add = (home: string): void => {
    if (home !== '' && !homes.includes(home)) homes.push(home)
  }
  add(homedir())
  try {
    add(userInfo().homedir)
  } catch {
    // no passwd entry: HOME alone
  }
  return homes
}

/** macOS mounts the Data volume here; a firmlink makes a folder under it the same folder as the plain path, and `realpath` keeps either spelling. */
export const FIRMLINK_DATA = '/System/Volumes/Data'

/** An identity of the folder or file at `path`, or undefined when there is none. */
export type IdOf = (path: string) => string | undefined

/** Device and inode of `path`, links followed. */
export function defaultIdOf(path: string): string | undefined {
  try {
    const st = statSync(path)
    return `${st.dev}:${st.ino}`
  } catch {
    return undefined
  }
}

/** Slice 220a: on macOS drop a leading `/System/Volumes/Data` as long as the shorter path has the same identity (at most 4 rounds). */
export function stripFirmlink(path: string, idOf: IdOf = defaultIdOf, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'darwin') return path
  const prefix = `${FIRMLINK_DATA.toLowerCase()}/`
  for (let round = 0; round < 4 && path.toLowerCase().startsWith(prefix); round++) {
    const shorter = path.slice(FIRMLINK_DATA.length)
    const id = idOf(path)
    if (id === undefined || id !== idOf(shorter)) break
    path = shorter
  }
  return path
}

/**
 * `resolve()` the path and put the deepest existing ancestor through `realpath` (which throws for a missing path), then
 * append the missing tail again: `/x/link/new` resolves through `/x/link`, and `/tmp/a` becomes `/private/tmp/a`.
 */
export function resolveDeep(path: string, realpath: (path: string) => string, idOf: IdOf = defaultIdOf, platform: NodeJS.Platform = process.platform): string {
  const absolute = resolve(path)
  const tail: string[] = []
  let current = absolute
  for (;;) {
    try {
      return join(stripFirmlink(realpath(current), idOf, platform), ...tail.reverse())
    } catch {
      const parent = dirname(current)
      if (parent === current) return absolute
      tail.push(basename(current))
      current = parent
    }
  }
}

/** Slice 190e (rule 4, P14): the four variables of the old name. A launch that sets one of them, without `DOZER_HOME`, never opens real data. */
const OLD_VARIABLES = ['CLAUNES_HOME', 'CLAUNES_TEST_COPY', 'CLAUNES_FAKE_SDK', 'CLAUNES_AGENTS_SESSION'] as const

/** The line `src/main/index.ts` writes to stderr (then exit 78) for rule 4. */
export const OLD_VARIABLES_REFUSAL = 'Refused: this launch uses the old CLAUNES_ variables. Use DOZER_HOME and DOZER_TEST_COPY. Nothing was started.'

/** Slice 190e (rule 4): the refusal text when `DOZER_HOME` is not set and any old variable is (whatever its value), else null. */
export function oldVariablesRefusal(env: Record<string, string | undefined>): string | null {
  if (env['DOZER_HOME'] !== undefined) return null
  return OLD_VARIABLES.some((name) => env[name] !== undefined) ? OLD_VARIABLES_REFUSAL : null
}

/**
 * Slice 190e (rule 5): a test copy may name the old data folder to move in `DOZER_TEST_OLD_HOME`. It must be a folder next to `DOZER_HOME` and
 * never a real folder, so a test copy can never move the real data. Null when it is not set or the launch is not a test copy (the move never reads it then).
 */
export function testOldHomeRefusal(
  env: Record<string, string | undefined>,
  homes: string[],
  realpath: (path: string) => string = realpathSync.native,
  idOf: IdOf = defaultIdOf,
  platform: NodeJS.Platform = process.platform
): string | null {
  const value = env['DOZER_TEST_OLD_HOME']
  if (value === undefined || !isTestCopy(env)) return null
  if (value.trim() === '') return 'DOZER_TEST_OLD_HOME is empty'
  const candidate = resolveDeep(value, realpath, idOf, platform).toLowerCase()
  for (const home of homes) {
    for (const name of REAL_FOLDERS) {
      const real = resolveDeep(join(home, name), realpath, idOf, platform).toLowerCase()
      const overlaps =
        candidate === real || candidate.startsWith(real + sep) || isFilesystemRoot(candidate) || real.startsWith(candidate.endsWith(sep) ? candidate : candidate + sep)
      if (overlaps) return `DOZER_TEST_OLD_HOME overlaps ~/${name}`
    }
  }
  const dozerHome = env['DOZER_HOME']
  if (dozerHome === undefined) return 'DOZER_TEST_OLD_HOME must be a folder next to DOZER_HOME'
  // Next to each other means the same parent folder and another name. The old folder itself is not resolved: after a move it is a link to
  // DOZER_HOME, and a restart with the same variables must still be accepted (the move then finds its own link and does nothing).
  const oldPath = resolve(value)
  const newPath = resolve(dozerHome)
  if (oldPath === newPath || basename(oldPath) === basename(newPath) || resolveDeep(dirname(oldPath), realpath, idOf, platform) !== resolveDeep(dirname(newPath), realpath, idOf, platform)) {
    return 'DOZER_TEST_OLD_HOME must be a folder next to DOZER_HOME'
  }
  return null
}

/** Null when the launch may go on; otherwise the reason of rule 2 of the spec. */
export function homeRefusal(
  env: Record<string, string | undefined>,
  homes: string[],
  realpath: (path: string) => string = realpathSync.native,
  idOf: IdOf = defaultIdOf,
  platform: NodeJS.Platform = process.platform
): string | null {
  if (!isTestCopy(env) && env['DOZER_SESSION'] !== '1') return null
  const value = env['DOZER_HOME']
  if (value === undefined) return 'DOZER_HOME is not set'
  if (value.trim() === '') return 'DOZER_HOME is empty'
  // Lowercased: macOS volumes are usually case-insensitive.
  const candidate = resolveDeep(value, realpath, idOf, platform).toLowerCase()
  for (const home of homes) {
    for (const name of REAL_FOLDERS) {
      const real = resolveDeep(join(home, name), realpath, idOf, platform).toLowerCase()
      const overlaps =
        candidate === real || candidate.startsWith(real + sep) || isFilesystemRoot(candidate) || real.startsWith(candidate.endsWith(sep) ? candidate : candidate + sep)
      if (overlaps) return `DOZER_HOME overlaps ~/${name}`
    }
  }
  return null
}
