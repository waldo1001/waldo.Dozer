import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureElectron } from '../scripts/ensure-electron.mjs'

// Slice 137 (E1-E5): the Electron binary is ensured before packaging; Electron 45 downloads it on the first require.
const root = resolve(__dirname, '..')

describe('ensureElectron', () => {
  it('E1: ok with the path load() returned when the dist folder exists', () => {
    expect(ensureElectron({ load: () => '/x/Electron', exists: () => true, distDir: '/r/node_modules/electron/dist' })).toEqual({ ok: true, path: '/x/Electron' })
  })

  it('E2: a throwing load() is a download failure', () => {
    const load = () => { throw new Error('no net') }
    expect(ensureElectron({ load, exists: () => true, distDir: '/r/node_modules/electron/dist' })).toEqual({
      ok: false,
      message: 'Electron binary missing and could not be downloaded: no net'
    })
  })

  it('E3: a missing dist folder after load() fails with its path', () => {
    expect(ensureElectron({ load: () => '/x/Electron', exists: () => false, distDir: '/r/node_modules/electron/dist' })).toEqual({
      ok: false,
      message: 'Electron binary missing: /r/node_modules/electron/dist'
    })
  })

  it('E4: load() runs before exists(): the download happens before the folder is checked', () => {
    const calls: string[] = []
    ensureElectron({
      load: () => { calls.push('load'); return '/x/Electron' },
      exists: () => { calls.push('exists'); return true },
      distDir: '/r/node_modules/electron/dist'
    })
    expect(calls).toEqual(['load', 'exists'])
  })

  it('E5: running the script in the repo exits 0 and prints the binary path', () => {
    const r = spawnSync(process.execPath, ['scripts/ensure-electron.mjs'], { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('Electron binary: ')
  })

  // A symlink needs rights Windows does not give by default.
  it.skipIf(process.platform === 'win32')('E6: the CLI part also runs when argv[1] is a path through a symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-ee-'))
    try {
      const link = join(dir, 'scripts-link')
      symlinkSync(resolve(root, 'scripts'), link)
      const r = spawnSync(process.execPath, [join(link, 'ensure-electron.mjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
      expect(r.stdout).toContain('Electron binary: ')
      expect(r.status).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
