import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { judgeVersion, verifyWindowsRelease, versionProbeScript } from '../src/main/updates/verifyWindows'
import { useScratch } from './updatesHelpers'
import { namesFor } from '../src/main/updates/appNames'
import { releaseZipName } from '../src/main/updates/asset'

const scratch = useScratch()

// Runs only on the Windows CI job: needs tar.exe and powershell.exe.
describe.skipIf(process.platform !== 'win32')('verifyWindowsRelease with the real tar.exe and PowerShell', () => {
  // The version comes from node.exe (24.x), and from 1.0.0 on a release is named Dozer (slice 190b), so the folder, exe and zip
  // names follow namesFor and releaseZipName instead of being written out.
  it('accepts a real zip of a folder holding a copy of node.exe under the app name of its version', async () => {
    const root = scratch()
    const stage = join(root, 'stage')
    const node = join(root, 'node.exe')
    copyFileSync(process.execPath, node)
    const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(node)], { encoding: 'utf8' })
    const info = JSON.parse(probe.stdout) as { ProductVersion?: string; FileVersion?: string }
    const version = (info.ProductVersion ?? '').split('.').slice(0, 3).join('.')
    expect(judgeVersion(info, version) || judgeVersion(info, info.FileVersion ?? '')).toBe(true)
    const use = judgeVersion(info, version) ? version : (info.FileVersion as string)
    const dir = join(root, 'dl')
    mkdirSync(dir)
    const app = namesFor(use).app
    mkdirSync(join(stage, app), { recursive: true })
    copyFileSync(node, join(stage, app, `${app}.exe`))
    const zip = join(dir, releaseZipName(use, 'x64', 'win32') as string)
    const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
    expect(spawnSync(tar, ['-a', '-c', '-f', zip, '-C', stage, app]).status).toBe(0)
    writeFileSync(`${zip}.sha256`, `${createHash('sha256').update(readFileSync(zip)).digest('hex')}  x\n`)
    expect(await verifyWindowsRelease(dir, use)).toEqual({ ok: true, app: join(dir, 'x', app) })
  }, 120_000)
})
