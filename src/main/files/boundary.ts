/**
 * Slice 17b (decisions 134-136): where a path may be read from. Pure over real paths (after `fs.realpathSync.native`), so a link cannot lead out;
 * the file system enters only through the injected `idOf`. `refused` outranks everything: the token rule beats reach.
 */
import * as nodePath from 'node:path'

export type PathClass = 'project' | 'granted' | 'refused' | 'outside'

export interface BoundaryContext {
  /** Real path of the session's project folder. */
  projectReal: string
  /** Real paths the chat mentioned (decision 134, 154). */
  grants: ReadonlySet<string>
  /** Real paths of the locations of decision 136 (each root also in its unresolved form, so a missing one still matches). Compared case- and normalization-folded. */
  refusedRoots: readonly string[]
  /** Slice 91: real paths whose whole subtree is granted (mentioned folders below the home folder). */
  grantRoots?: readonly string[]
  /**
   * Identities (`dev:ino`) of the refused roots that exist. With `idOf`, a path whose own identity or whose ancestor's equals one of
   * these is refused whatever its spelling (case, Unicode form, `/System/Volumes/Data`, a hard-to-guess alias), review round 2 (F1).
   */
  refusedIds?: ReadonlySet<string>
  /** `dev:ino` of a path, `null` when it does not exist. A throw (any other error) means the identity cannot be told: the path is refused. */
  idOf?: (path: string) => string | null
  /** Which platform's path rules apply (default: this one). Only tests pass it, so the Windows rules run on the Mac. */
  platform?: NodeJS.Platform
}

/** Windows: the separators are '\' and '/', and the volume ignores case; the guards below walk '/' segments, so a Windows path is first made one (no-op elsewhere, where '\' is a legal file name character). */
function slashed(path: string, platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? path.replaceAll('\\', '/') : path
}

/** `child` is `parent` or below it, by whole path segments. */
export function isInside(child: string, parent: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform === 'win32') {
    const c = foldKey(slashed(child, platform))
    const p = foldKey(slashed(parent, platform))
    if (p.endsWith('/')) return c.startsWith(p)
    return c === p || c.startsWith(p + '/')
  }
  if (parent === '/') return child.startsWith('/')
  return child === parent || child.startsWith(parent + '/')
}

/**
 * How two spellings of one name compare on a case-insensitive, normalization-insensitive volume (APFS): NFD, then upper and lower case
 * (so `\u017f` and the Kelvin sign fold like APFS folds them), then NFD again. Used for strings only; identity is the real test.
 */
export function foldKey(path: string): string {
  return path.normalize('NFD').toUpperCase().toLowerCase().normalize('NFD')
}

/** Spellings that always reach the same files as another path: refused outright (the identity check cannot see through `/.vol`). */
const REFUSED_PREFIXES: readonly string[] = ['/.vol', '/system/volumes/data']

const CREDENTIALS_NAME = '.credentials.json'

function lastSegment(path: string, platform: NodeJS.Platform): string {
  const flat = slashed(path, platform)
  return flat.slice(flat.lastIndexOf('/') + 1)
}

/** `path` and each of its ancestors, deepest first, down to `/` (Windows: down to the drive root, `C:\`). */
function selfAndAncestors(path: string, selfOnly: boolean, platform: NodeJS.Platform): string[] {
  const out = [path]
  if (selfOnly) return out
  if (platform === 'win32') {
    let current = path
    for (;;) {
      const parent = nodePath.win32.dirname(current)
      if (parent === current) break
      out.push(parent)
      current = parent
    }
    return out
  }
  let current = path
  while (current.length > 1) {
    const cut = current.lastIndexOf('/')
    current = cut <= 0 ? '/' : current.slice(0, cut)
    out.push(current)
  }
  return out
}

/**
 * The one test of decision 136 on a real path. `selfOnly` skips the ancestors (a tree row whose folder was already checked).
 * Pure over `ctx`: the file system enters only through `ctx.idOf`.
 */
export function isRefused(realPath: string, ctx: BoundaryContext, selfOnly = false): boolean {
  const platform = ctx.platform ?? process.platform
  const key = slashed(foldKey(realPath), platform)
  if (lastSegment(key, platform) === CREDENTIALS_NAME) return true
  if (REFUSED_PREFIXES.some((prefix) => isInside(key, prefix, platform))) return true
  if (ctx.refusedRoots.some((root) => isInside(key, foldKey(root), platform))) return true
  const { idOf, refusedIds } = ctx
  if (idOf && refusedIds && refusedIds.size > 0) {
    for (const candidate of selfAndAncestors(realPath, selfOnly, platform)) {
      try {
        const id = idOf(candidate)
        if (id !== null && refusedIds.has(id)) return true
      } catch {
        return true // fail closed
      }
    }
  }
  return false
}

export function classifyPath(realPath: string, context: BoundaryContext): PathClass {
  if (isRefused(realPath, context)) return 'refused'
  const platform = context.platform ?? process.platform
  if (isInside(realPath, context.projectReal, platform)) return 'project'
  if (context.grants.has(realPath)) return 'granted'
  if (context.grantRoots?.some((root) => isInside(realPath, root, platform))) return 'granted'
  return 'outside'
}

/** Decision 135 (slice 115, decisions 1323 and 1326): a file that runs when opened (an execute bit, or one of these types, Mac and Windows alike) gets Reveal only. */
const LAUNCHABLE_EXTENSIONS: ReadonlySet<string> = new Set(
  ['.app', '.command', '.tool', '.terminal', '.sh', '.zsh', '.bash', '.pkg', '.mpkg', '.dmg', '.scpt', '.workflow', '.webloc', '.inetloc', '.fileloc', '.jar', '.url', '.py', '.rb', '.pl', '.php',
    '.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msi', '.msp', '.msc', '.scr', '.pif', '.cpl',
    '.lnk', '.hta', '.reg', '.inf', '.appref-ms', '.application', '.appx', '.msix', '.appinstaller', '.settingcontent-ms', '.library-ms',
    '.diagcab', '.chm', '.scf', '.gadget', '.iso', '.img', '.vhd', '.vhdx']
)

export function isOpenable(stat: { mode: number }, name: string): { openable: boolean; reason: string | null } {
  // Windows drops trailing dots and spaces from a name, so `setup.exe.` runs as `setup.exe` (decision 1326).
  const trimmed = name.replace(/[. ]+$/, '')
  const dot = trimmed.lastIndexOf('.')
  const ext = dot >= 0 ? trimmed.slice(dot).toLowerCase() : ''
  if ((stat.mode & 0o111) !== 0) return { openable: false, reason: 'This file is executable, so opening it would run it. Use Reveal.' }
  if (LAUNCHABLE_EXTENSIONS.has(ext)) return { openable: false, reason: `A ${ext} file runs when opened. Use Reveal.` }
  return { openable: true, reason: null }
}
