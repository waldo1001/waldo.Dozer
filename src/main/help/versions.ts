import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { HelpStatus } from '../../shared/contracts'
import { log } from '../platform/log'
import { isNewer } from '../updates/version'

/** Slice 152b (B7): the version the app ran before, `<CLAUNES_HOME>/versions.json`. It is the only state of the banner and of `whats_new`. */

interface VersionsFile {
  current: string
  previous: string | null
  bannerSeen: string | null
}

function readVersions(file: string): VersionsFile | undefined {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<VersionsFile> | null
    if (value === null || typeof value !== 'object') return undefined
    if (typeof value.current !== 'string') return undefined
    return {
      current: value.current,
      previous: typeof value.previous === 'string' ? value.previous : null,
      bannerSeen: typeof value.bannerSeen === 'string' ? value.bannerSeen : null
    }
  } catch {
    return undefined
  }
}

/** A temp file, then a rename. Never throws: a write error is logged and the start goes on. */
function writeVersions(file: string, value: VersionsFile): void {
  const temp = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, JSON.stringify(value))
    renameSync(temp, file)
  } catch (error) {
    log('warn', 'help', 'versions.json could not be written', { error: String(error) })
    try {
      rmSync(temp, { force: true })
    } catch {
      // nothing to clean
    }
  }
}

/** Once at app start. */
export function recordRun(file: string, appVersion: string): void {
  const stored = readVersions(file)
  if (!stored) return writeVersions(file, { current: appVersion, previous: null, bannerSeen: null })
  if (stored.current === appVersion) return
  writeVersions(file, { current: appVersion, previous: stored.current, bannerSeen: stored.bannerSeen })
}

export function helpStatus(file: string, env: NodeJS.ProcessEnv): HelpStatus {
  const stored = readVersions(file)
  if (!stored) return { current: '', previous: null, banner: false }
  const banner = stored.previous !== null && isNewer(stored.current, stored.previous) && stored.bannerSeen !== stored.current && env['CLAUNES_TEST_COPY'] !== '1'
  return { current: stored.current, previous: stored.previous, banner }
}

export function dismissBanner(file: string): void {
  const stored = readVersions(file)
  if (!stored) return
  writeVersions(file, { ...stored, bannerSeen: stored.current })
}
