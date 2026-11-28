import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { judgeVersion, verifyWindowsRelease, versionProbeScript } from '../src/main/updates/verifyWindows'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()

// Runs only on the Windows CI job: needs tar.exe and powershell.exe.
describe.skipIf(process.platform !== 'win32')('verifyWindowsRelease with the real tar.exe and PowerShell', () => {
  it('accepts a real zip of a folder holding a copy of node.exe as Claunes Agents.exe', async () => {
    const root = scratch()
    const stage = join(root, 'stage')
    mkdirSync(join(stage, 'Claunes Agents'), { recursive: true })
    const exe = join(stage, 'Claunes Agents', 'Claunes Agents.exe')
    copyFileSync(process.execPath, exe)
    const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(exe)], { encoding: 'utf8' })
    const info = JSON.parse(probe.stdout) as { ProductVersion?: string; FileVersion?: string }
    const version = (info.ProductVersion ?? '').split('.').slice(0, 3).join('.')
    expect(judgeVersion(info, version) || judgeVersion(info, info.FileVersion ?? '')).toBe(true)
    const use = judgeVersion(info, version) ? version : (info.FileVersion as string)
    const dir = join(root, 'dl')
    mkdirSync(dir)
    const zip = join(dir, `waldo.Claunes.Agents-${use}-win.zip`)
    const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
    expect(spawnSync(tar, ['-a', '-c', '-f', zip, '-C', stage, 'Claunes Agents']).status).toBe(0)
    writeFileSync(`${zip}.sha256`, `${createHash('sha256').update(readFileSync(zip)).digest('hex')}  x\n`)
    expect(await verifyWindowsRelease(dir, use)).toEqual({ ok: true, app: join(dir, 'x', 'Claunes Agents') })
  }, 120_000)
})
