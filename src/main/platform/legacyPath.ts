import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'

/** Slice 190c (P1): the old and the new data folder of a real install. Never read in a test copy: those use `CLAUNES_HOME`. */
export function legacyHomes(home: string = homedir()): { oldHome: string; newHome: string } {
  return { oldHome: join(home, '.claunes'), newHome: join(home, '.dozer') }
}

/** True for a symbolic link, and for a Windows junction (Node reports both). False for a folder, a file or a missing path. */
export function isLinkSync(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

/** The option the callers take: `isLink` defaults to `isLinkSync`; tests pass their own. */
export interface LegacyOption {
  oldHome: string
  newHome: string
  isLink?: (path: string) => boolean
}

/**
 * Slice 190c (P1): `OLD/x` becomes `NEW/x` while `OLD` is the link to `NEW`, so a path an old account still stores (its `configDir`) is
 * compared and trashed where the data really is. Only whole path segments map (`~/.claunes-other/x` stays). Without the link, nothing maps. Pure.
 */
export function currentDataPath(path: string, oldHome: string, newHome: string, isLink: (path: string) => boolean): string {
  if (path !== oldHome && !path.startsWith(oldHome.endsWith(sep) ? oldHome : oldHome + sep)) return path
  if (!isLink(oldHome)) return path
  return newHome + path.slice(oldHome.length)
}

/** `currentDataPath` for an optional `LegacyOption`: no option, no mapping. */
export function mapLegacy(path: string, legacy: LegacyOption | undefined): string {
  return legacy === undefined ? path : currentDataPath(path, legacy.oldHome, legacy.newHome, legacy.isLink ?? isLinkSync)
}
