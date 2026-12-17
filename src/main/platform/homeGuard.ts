import { realpathSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, join, parse, resolve, sep } from 'node:path'
import type { PlatformPath } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'

/**
 * Slice 40: a test copy or a launch from an agent session must never run on the user's real data. Without a safe
 * CLAUNES_HOME the app refuses to start (src/main/index.ts). Pure apart from the default `realpath`; no Electron import.
 */

/**
 * `lowered` is a file system root: `/` on POSIX, a drive root such as `c:\\` on Windows (where `sep` alone would miss it).
 * `flavour` is only for tests, so the Windows rule runs on the Mac.
 */
export function isFilesystemRoot(lowered: string, flavour: Pick<PlatformPath, 'parse'> = { parse }): boolean {
  return lowered === flavour.parse(lowered).root.toLowerCase()
}

// Slice 190b: `.dozer` is the data folder of Dozer (P1); the others are the old data folder, the setup source and the login store.
const REAL_FOLDERS = ['.claunes', '.dozer', '.claude', '.clauth'] as const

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

/**
 * `resolve()` the path and put the deepest existing ancestor through `realpath` (which throws for a missing path), then
 * append the missing tail again: `/x/link/new` resolves through `/x/link`, and `/tmp/a` becomes `/private/tmp/a`.
 */
export function resolveDeep(path: string, realpath: (path: string) => string): string {
  const absolute = resolve(path)
  const tail: string[] = []
  let current = absolute
  for (;;) {
    try {
      return join(realpath(current), ...tail.reverse())
    } catch {
      const parent = dirname(current)
      if (parent === current) return absolute
      tail.push(basename(current))
      current = parent
    }
  }
}

/** Null when the launch may go on; otherwise the reason of rule 2 of the spec. */
export function homeRefusal(
  env: Record<string, string | undefined>,
  homes: string[],
  realpath: (path: string) => string = realpathSync.native
): string | null {
  if (!isTestCopy(env) && env['CLAUNES_AGENTS_SESSION'] !== '1') return null
  const value = env['CLAUNES_HOME']
  if (value === undefined) return 'CLAUNES_HOME is not set'
  if (value.trim() === '') return 'CLAUNES_HOME is empty'
  // Lowercased: macOS volumes are usually case-insensitive.
  const candidate = resolveDeep(value, realpath).toLowerCase()
  for (const home of homes) {
    for (const name of REAL_FOLDERS) {
      const real = resolveDeep(join(home, name), realpath).toLowerCase()
      const overlaps =
        candidate === real || candidate.startsWith(real + sep) || isFilesystemRoot(candidate) || real.startsWith(candidate.endsWith(sep) ? candidate : candidate + sep)
      if (overlaps) return `CLAUNES_HOME overlaps ~/${name}`
    }
  }
  return null
}
