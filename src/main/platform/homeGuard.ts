import { realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'

/**
 * Slice 40: a test copy or a launch from an agent session must never run on the user's real data. Without a safe
 * CLAUNES_HOME the app refuses to start (src/main/index.ts). Pure apart from the default `realpath`; no Electron import.
 */

const REAL_FOLDERS = ['.claunes', '.claude', '.clauth'] as const

function defaultRealpath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    return resolve(path) // the folder does not exist yet
  }
}

/** Null when the launch may go on; otherwise the reason of rule 2 of the spec. */
export function homeRefusal(
  env: Record<string, string | undefined>,
  home: string,
  realpath: (path: string) => string = defaultRealpath
): string | null {
  if (!isTestCopy(env) && env['CLAUNES_AGENTS_SESSION'] !== '1') return null
  const value = env['CLAUNES_HOME']
  if (value === undefined) return 'CLAUNES_HOME is not set'
  if (value.trim() === '') return 'CLAUNES_HOME is empty'
  // Lowercased: macOS volumes are usually case-insensitive.
  const candidate = realpath(resolve(value)).toLowerCase()
  for (const name of REAL_FOLDERS) {
    const real = realpath(join(home, name)).toLowerCase()
    const overlaps =
      candidate === real || candidate.startsWith(real + sep) || candidate === sep || real.startsWith(candidate + sep)
    if (overlaps) return `CLAUNES_HOME overlaps ~/${name}`
  }
  return null
}
