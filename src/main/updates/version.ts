import { realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve, win32 } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'

/** Slice 50 (decisions 406-421). */
export const UPDATE_REPO = 'waldo1001/waldo.Claunes.Agents'
export const UPDATE_TEAM = '92A2K3Q7NH'
export const APP_TARGET = '/Applications/Claunes Agents.app'

const APP_EXE_PREFIX = `${APP_TARGET}/Contents/MacOS/`
const VERSION = /^\d+\.\d+\.\d+$/

/** B1: only the packaged copy in /Applications that is not a test copy updates itself. */
export function updatesAllowed(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv; platform: NodeJS.Platform }): boolean {
  if (input.platform === 'darwin') return input.isPackaged && input.exePath.startsWith(APP_EXE_PREFIX) && !isTestCopy(input.env)
  if (input.platform === 'win32') {
    // Slice 118 B8 (P4): only the packaged, non-test copy inside %LOCALAPPDATA%\Programs\Claunes Agents (case-insensitive).
    const dir = windowsInstallDir(input.env)
    if (!input.isPackaged || isTestCopy(input.env) || dir === null) return false
    return win32.normalize(input.exePath).toLowerCase().startsWith(`${dir.toLowerCase()}\\`)
  }
  return false
}

/** Slice 118 B8: `<LOCALAPPDATA>\Programs\Claunes Agents`; null when LOCALAPPDATA is missing or empty. */
export function windowsInstallDir(env: NodeJS.ProcessEnv): string | null {
  const local = env['LOCALAPPDATA']
  return local ? win32.join(local, 'Programs', 'Claunes Agents') : null
}

/** B2: both `X.Y.Z` (digits only); true only when the candidate is numerically greater. Anything else is not an update. */
export function isNewer(candidate: string, current: string): boolean {
  if (!VERSION.test(candidate) || !VERSION.test(current)) return false
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!
  }
  return false
}

/** `v1.2.3` gives `1.2.3`; anything else is null. */
export function tagVersion(tag: string): string | null {
  const match = /^v(\d+\.\d+\.\d+)$/.exec(tag)
  return match ? match[1]! : null
}

export interface UpdateSeams {
  target?: string
  gh?: string
  team?: string
  skipGatekeeper: boolean
  noOpen: boolean
  firstMs?: number
  version?: string
}

/** The environment variables of B15, for the warning log. */
export const SEAM_VARIABLES = [
  'CLAUNES_UPDATE_TARGET',
  'CLAUNES_UPDATE_GH',
  'CLAUNES_UPDATE_TEAM',
  'CLAUNES_UPDATE_SKIP_GATEKEEPER',
  'CLAUNES_UPDATE_NO_OPEN',
  'CLAUNES_UPDATE_FIRST_MS',
  'CLAUNES_UPDATE_VERSION'
] as const

function identity(path: string): string | undefined {
  try {
    const stat = statSync(path)
    return stat.isDirectory() ? `${stat.dev}:${stat.ino}` : undefined
  } catch {
    return undefined
  }
}

/**
 * True only for an existing folder that is not /Applications or ~/Applications under any name. The names are not enough: on APFS
 * `/applications` and `/System/Volumes/Data/Applications` are the same folder (same device and inode) and `realpath` leaves
 * the second form as it is. So: the folder must exist, must not sit below a symbolic link (its resolved path equals the given
 * one) and must not share device and inode with either place. Only stats; nothing is created or written.
 */
function isScratchFolder(folder: string, home: string): boolean {
  const mine = identity(folder)
  if (mine === undefined) return false
  try {
    if (realpathSync.native(folder) !== folder) return false
  } catch {
    return false
  }
  if (folder === '/Applications' || folder === resolve(home, 'Applications')) return false
  return mine !== identity('/Applications') && mine !== identity(join(home, 'Applications'))
}

/**
 * B15: the test seams are honoured only for a test copy whose target folder is neither /Applications nor ~/Applications
 * (`home` is the user's home folder). With no CLAUNES_UPDATE_TARGET the target is /Applications, so none is honoured.
 */
export function updateSeams(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): UpdateSeams {
  const none: UpdateSeams = { skipGatekeeper: false, noOpen: false }
  if (platform === 'win32') return none
  const target = env['CLAUNES_UPDATE_TARGET']
  if (!isTestCopy(env) || !target || !target.startsWith('/')) return none
  if (!isScratchFolder(dirname(resolve(target)), home)) return none
  const seams: UpdateSeams = { target: resolve(target), skipGatekeeper: env['CLAUNES_UPDATE_SKIP_GATEKEEPER'] === '1', noOpen: env['CLAUNES_UPDATE_NO_OPEN'] === '1' }
  if (env['CLAUNES_UPDATE_GH']) seams.gh = env['CLAUNES_UPDATE_GH']
  if (env['CLAUNES_UPDATE_TEAM']) seams.team = env['CLAUNES_UPDATE_TEAM']
  const first = Number(env['CLAUNES_UPDATE_FIRST_MS'])
  if (Number.isInteger(first) && first > 0) seams.firstMs = first
  const version = env['CLAUNES_UPDATE_VERSION']
  if (version && VERSION.test(version)) seams.version = version
  return seams
}
