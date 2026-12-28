import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { namesFor } from './appNames'
import { releaseZipName } from './asset'

export type VerifyCheck = 'SHA-256' | 'unpack' | 'signature' | 'team' | 'Gatekeeper' | 'version' | 'bundle id'

interface Run {
  code: number
  out: string
}

/** execFile, never a shell; stdout and stderr together, since `codesign -dv` writes to stderr. */
function run(cmd: string, args: string[]): Promise<Run> {
  return new Promise((resolve) => {
    execFile(cmd, args, { encoding: 'utf8', timeout: 120_000, maxBuffer: 10_000_000 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
      resolve({ code, out: `${stdout}${stderr}` })
    })
  })
}

export function sha256Matches(zip: string): boolean {
  try {
    const want = readFileSync(`${zip}.sha256`, 'utf8').split('\n')[0]?.trim().split(/\s+/)[0]
    if (!want) return false
    // The zip is hashed itself; the file the .sha256 names is not trusted (as scripts/deploy.sh does).
    return createHash('sha256').update(readFileSync(zip)).digest('hex') === want
  } catch {
    return false
  }
}

/** Slice 190b: `CFBundleIdentifier` of a bundle, or undefined when it has no readable Info.plist (plutil, never a shell). */
export async function readBundleId(app: string): Promise<string | undefined> {
  const plist = await run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(app, 'Contents', 'Info.plist')])
  const id = plist.out.trim()
  return plist.code === 0 && id !== '' ? id : undefined
}

const STAGE_FOLDER = /^\d+\.\d+\.\d+$/
/** Dozer's bundle id and the one the app had before 1.0.0; appNames.ts is the one place that names them. */
const OUR_BUNDLE_IDS = [namesFor('1.0.0').bundleId, namesFor('0.0.0').bundleId]

/**
 * Slice 252 B4 (decision 2748): the guard of `delete_stage` in the Mac helper. True only for `<updatesDir>/<X.Y.Z>` that is a real
 * folder holding nothing but its app (a real folder, our bundle id, the team) and the files `staged.ok` and `.DS_Store`.
 */
async function isOwnStage(updatesDir: string, path: string, team: string): Promise<boolean> {
  const version = basename(path)
  if (!STAGE_FOLDER.test(version) || path !== join(updatesDir, version) || !lstatSync(path).isDirectory()) return false
  const appName = `${namesFor(version).app}.app`
  // The two other names are allowed for a plain file only (lstat: not a link): a folder could hold something of the user.
  const allowed = (entry: string): boolean => entry === appName || ((entry === 'staged.ok' || entry === '.DS_Store') && lstatSync(join(path, entry)).isFile())
  if (!readdirSync(path).every(allowed)) return false
  const app = join(path, appName)
  if (!lstatSync(app).isDirectory()) return false
  const id = await readBundleId(app)
  if (id === undefined || !OUR_BUNDLE_IDS.includes(id)) return false
  const signature = await run('codesign', ['-dv', app])
  return signature.code === 0 && signature.out.split('\n').includes(`TeamIdentifier=${team}`)
}

/** Deletes `<updatesDir>/<X.Y.Z>` when it is provably a stage of ours; false (nothing changed) otherwise. Never throws. */
export async function removeOwnStage(updatesDir: string, path: string, team: string): Promise<boolean> {
  try {
    if (!(await isOwnStage(updatesDir, path, team))) return false
    // Synchronous on purpose: Electron's async `fs.rm` walks into app.asar as if it were a folder and stops with ENOTEMPTY.
    rmSync(path, { recursive: true, force: true })
  } catch {
    // Unreadable, or not fully removed: what is left goes to the Trash.
    return false
  }
  return !existsSync(path)
}

/**
 * B8, in this order; the first failure names its check. The ported checks of `scripts/deploy.sh`:
 * SHA-256 of the zip, unpack, codesign, team, Gatekeeper, version. Slice 190b: from 1.0.0 the bundle is `Dozer.app` and,
 * after the version, its `CFBundleIdentifier` must be `be.waldo.dozer` (check `bundle id`).
 */
export async function verifyRelease(
  dir: string,
  version: string,
  opts: { team: string; skipGatekeeper: boolean; arch: string; platform: NodeJS.Platform }
): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }> {
  const name = releaseZipName(version, opts.arch, opts.platform)
  if (name === undefined) return { ok: false, check: 'unpack' }
  const zip = join(dir, name)
  if (!sha256Matches(zip)) return { ok: false, check: 'SHA-256' }
  const unpacked = join(dir, 'x')
  const names = namesFor(version)
  const app = join(unpacked, `${names.app}.app`)
  if ((await run('ditto', ['-x', '-k', zip, unpacked])).code !== 0 || !existsSync(app)) return { ok: false, check: 'unpack' }
  if ((await run('codesign', ['--verify', '--deep', '--strict', app])).code !== 0) return { ok: false, check: 'signature' }
  const signature = await run('codesign', ['-dv', app])
  if (!signature.out.split('\n').includes(`TeamIdentifier=${opts.team}`)) return { ok: false, check: 'team' }
  if (!opts.skipGatekeeper && (await run('spctl', ['-a', '-t', 'exec', app])).code !== 0) return { ok: false, check: 'Gatekeeper' }
  const plist = await run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(app, 'Contents', 'Info.plist')])
  if (plist.code !== 0 || plist.out.trim() !== version) return { ok: false, check: 'version' }
  if (names.app === 'Dozer' && (await readBundleId(app)) !== names.bundleId) return { ok: false, check: 'bundle id' }
  return { ok: true, app }
}
