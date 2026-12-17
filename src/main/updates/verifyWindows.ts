import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { sha256Matches, type VerifyCheck } from './verify'
import { namesFor } from './appNames'
import { releaseZipName } from './asset'

type Run = (file: string, args: string[], timeoutMs?: number) => Promise<{ code: number; out: string }>

const DEFAULT_RUN_MS = 120_000
/** The unpack of the ~417 MB zip (slice 118 B9, waldo's correction). */
export const UNPACK_MS = 600_000

/** execFile, never a shell; 120 s by default (slice 118 B9; the unpack passes UNPACK_MS = 600 s). */
const realRun: Run = (file, args, timeoutMs = DEFAULT_RUN_MS) =>
  new Promise((resolve) => {
    execFile(file, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 10_000_000, windowsHide: true }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
      resolve({ code, out: stdout + (code === 0 ? '' : stderr) })
    })
  })

function systemRoot(): string {
  return process.env['SystemRoot'] ?? 'C:\\Windows'
}

/** `'` and U+2018 to U+201B doubled: PowerShell treats all of them as a single quote. */
function quote(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (c) => c + c)}'`
}

/** The same text as `scripts/lib/windowsRelease.mjs` (own copy: the app does not import from scripts). */
export function versionProbeScript(exe: string): string {
  return `(Get-Item -LiteralPath ${quote(exe)}).VersionInfo | ConvertTo-Json -Compress`
}

/** ProductVersion (four-part `X.Y.Z.0` in practice) or FileVersion (`X.Y.Z`) equals the version. */
export function judgeVersion(info: { ProductVersion?: string; FileVersion?: string }, version: string): boolean {
  return info.ProductVersion === version || info.FileVersion === version
}

/** Slice 118 B9, in this order; the first failure names its check: SHA-256 of the zip, unpack with tar.exe, the exe's version. */
export async function verifyWindowsRelease(
  dir: string,
  version: string,
  opts: { run?: Run } = {}
): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }> {
  const run = opts.run ?? realRun
  const name = releaseZipName(version, 'x64', 'win32')!
  const zip = join(dir, name)
  if (!sha256Matches(zip)) return { ok: false, check: 'SHA-256' }
  const unpacked = join(dir, 'x')
  // Slice 190b: from 1.0.0 the folder is `Dozer` with `Dozer.exe`.
  const names = namesFor(version)
  const app = join(unpacked, names.app)
  const exe = join(app, `${names.app}.exe`)
  mkdirSync(unpacked, { recursive: true })
  const tar = join(systemRoot(), 'System32', 'tar.exe')
  if ((await run(tar, ['-xf', zip, '-C', unpacked], UNPACK_MS)).code !== 0 || !existsSync(exe)) return { ok: false, check: 'unpack' }
  const powershell = join(systemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const probe = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(exe)])
  if (probe.code !== 0) return { ok: false, check: 'version' }
  try {
    const info = JSON.parse(probe.out) as { ProductVersion?: string; FileVersion?: string }
    if (!judgeVersion(info, version)) return { ok: false, check: 'version' }
  } catch {
    return { ok: false, check: 'version' }
  }
  return { ok: true, app }
}
