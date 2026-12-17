import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
