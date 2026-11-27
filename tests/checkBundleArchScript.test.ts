import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/check-bundle-arch.sh')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const HOST = process.arch === 'arm64' ? 'arm64' : 'x86_64'
const OTHER = HOST === 'arm64' ? 'x86_64' : 'arm64'
const pkg = (arch: string): string => (arch === 'arm64' ? 'claude-agent-sdk-darwin-arm64' : 'claude-agent-sdk-darwin-x64')

interface Opts {
  noPty?: boolean
  /** names the CLI package and the better-sqlite3 prebuild for this arch (default: the host's) */
  cliArch?: string
}

/** A fake app: every binary is a copy of process.execPath (single arch, the host's). */
function fakeApp(o: Opts = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'claunes-arch-'))
  dirs.push(root)
  const app = join(root, 'Claunes Agents.app')
  const unpacked = join(app, 'Contents/Resources/app.asar.unpacked/node_modules')
  mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
  copyFileSync(process.execPath, join(app, 'Contents/MacOS/Claunes Agents'))
  const cliDir = join(unpacked, '@anthropic-ai', pkg(o.cliArch ?? HOST))
  mkdirSync(cliDir, { recursive: true })
  copyFileSync(process.execPath, join(cliDir, 'claude'))
  mkdirSync(join(unpacked, 'better-sqlite3/prebuilds'), { recursive: true })
  copyFileSync(process.execPath, join(unpacked, 'better-sqlite3/prebuilds', `darwin-${(o.cliArch ?? HOST) === 'arm64' ? 'arm64' : 'x64'}.node`))
  if (!o.noPty) {
    mkdirSync(join(unpacked, 'node-pty/build/Release'), { recursive: true })
    copyFileSync(process.execPath, join(unpacked, 'node-pty/build/Release/pty.node'))
  }
  return app
}

function run(args: string[]) {
  const r = spawnSync('zsh', [SCRIPT, ...args], { encoding: 'utf8' })
  return { status: r.status, out: r.stdout + r.stderr }
}

// These tests run a zsh script that checks a macOS bundle (needs zsh and Mach-O tools); not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/check-bundle-arch.sh', () => {
  it('passes for the host arch on a complete fake app (4 files)', () => {
    const r = run([fakeApp(), HOST])
    expect(r.out).toContain(`arch ok: ${HOST} (4 files)`)
    expect(r.status).toBe(0)
  })

  it('reports one failure line for each of the 4 files with the other arch', () => {
    const r = run([fakeApp(), OTHER])
    // the CLI package and the better-sqlite3 prebuild are named for the host, so for the other arch those two are missing lines
    // and the main executable and pty.node are wrong arch lines
    expect(r.status).toBe(1)
    expect(r.out.split('\n').filter((l) => l.startsWith('wrong arch: ')).length + r.out.split('\n').filter((l) => l.startsWith('missing: ')).length).toBe(4)
  })

  it('reports 4 wrong arch lines when the CLI sits at the wanted package path with the other arch', () => {
    // CLI package and better-sqlite3 prebuild named for OTHER (the wanted arch) holding host-arch binaries
    const r = run([fakeApp({ cliArch: OTHER }), OTHER])
    expect(r.status).toBe(1)
    expect(r.out.split('\n').filter((l) => l.startsWith('wrong arch: ')).length).toBe(4)
  })

  it("reports missing for a fake app without node-pty's build/Release/*.node", () => {
    const r = run([fakeApp({ noPty: true }), HOST])
    expect(r.status).toBe(1)
    expect(r.out).toMatch(/missing: .*node-pty\/build\/Release/)
  })

  it('reports missing for the wanted package claude when only the other arch package exists', () => {
    const r = run([fakeApp({ cliArch: OTHER }), HOST])
    expect(r.status).toBe(1)
    expect(r.out).toMatch(new RegExp(`missing: .*${pkg(HOST)}/claude`))
  })

  it('exits 2 with usage for no args and for an unknown arch', () => {
    for (const args of [[], [fakeApp(), 'ppc']]) {
      const r = run(args)
      expect(r.status).toBe(2)
      expect(r.out).toContain('usage: scripts/check-bundle-arch.sh <app> <arm64|x86_64>')
    }
  })
})
