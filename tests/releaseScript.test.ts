import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Slice 53c, B18: release.sh --prepackaged, tested only up to RELEASE_STOP_AFTER=stage (no signing, no notarization).
const SCRIPT = resolve(__dirname, '../scripts/release.sh')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const HOST = process.arch === 'arm64' ? 'arm64' : 'x64'
const FOLDER = HOST === 'arm64' ? 'mac-arm64' : 'mac'
const ZIP_SUFFIX = HOST === 'arm64' ? '' : '-intel'

function repo(pkgVersion = '1.2.3'): { root: string; app: string } {
  const root = mkdtempSync(join(tmpdir(), 'claunes-rel-'))
  dirs.push(root)
  mkdirSync(join(root, 'scripts'))
  copyFileSync(SCRIPT, join(root, 'scripts/release.sh'))
  writeFileSync(join(root, 'VERSION'), '1.2.3\n')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version: pkgVersion }))
  const app = join(root, 'in/Claunes Agents.app')
  mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
  copyFileSync(process.execPath, join(app, 'Contents/MacOS/Claunes Agents'))
  return { root, app }
}

function run(root: string, args: string[]): { status: number | null; out: string } {
  const r = spawnSync('/bin/zsh', [join(root, 'scripts/release.sh'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, RELEASE_STOP_AFTER: 'stage' },
  })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

// These tests run release.sh under /bin/zsh on a fake macOS app; not available on Windows.
describe.skipIf(process.platform === 'win32')('release.sh --prepackaged', () => {
  it('stages the app under dist/ for its arch and stops before signing', () => {
    const { root, app } = repo()
    const r = run(root, ['-', '--prepackaged', app])
    const target = join(root, 'dist', FOLDER, 'Claunes Agents.app')
    expect(r.out).toContain(`staged: ${target} zip: waldo.Claunes.Agents-1.2.3${ZIP_SUFFIX}.zip`)
    expect(r.status).toBe(0)
    expect(existsSync(join(target, 'Contents/MacOS/Claunes Agents'))).toBe(true)
  })

  it('refuses a missing app with exit 2', () => {
    const { root } = repo()
    const missing = join(root, 'nope/Claunes Agents.app')
    const r = run(root, ['-', '--prepackaged', missing])
    expect(r.status).toBe(2)
    expect(r.out).toContain(`no app at ${missing}`)
  })

  it('refuses to overwrite a staged app and leaves it unchanged', () => {
    const { root, app } = repo()
    const target = join(root, 'dist', FOLDER, 'Claunes Agents.app')
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, 'keep.txt'), 'x')
    const r = run(root, ['-', '--prepackaged', app])
    expect(r.status).toBe(1)
    expect(r.out).toContain(`refusing: ${target} exists`)
    expect(readFileSync(join(target, 'keep.txt'), 'utf8')).toBe('x')
  })

  it('checks package.json against VERSION before staging anything', () => {
    const { root, app } = repo('9.9.9')
    const r = run(root, ['-', '--prepackaged', app])
    expect(r.status).toBe(1)
    expect(existsSync(join(root, 'dist'))).toBe(false)
  })
})
