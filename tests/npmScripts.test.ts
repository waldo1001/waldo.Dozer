import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

// Slice 113 (P6, P13, P15, P16, P17): the npm scripts are Node scripts, so they run under cmd.exe too.
const root = resolve(__dirname, '..')
// The scripts have no .d.mts (only windowsKnownFailures does), so they are loaded by a computed path and typed here.
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(resolve(root, 'scripts', file)).href)) as T
type Steps = [string, string[]][]
const { ciSteps } = await load<{ ciSteps: (report: string) => Steps }>('ci-windows.mjs')
const { installSteps } = await load<{ installSteps: () => Steps }>('install-windows.mjs')
const { postinstallSteps } = await load<{ postinstallSteps: (platform: string) => string[] }>('postinstall.mjs')
const { testCommand } = await load<{
  testCommand: (e: string, argv: string[], env: Record<string, string>, cwd?: string, platform?: string) => { command: string; args: string[]; env: Record<string, string>; cwd: string }
}>('run-tests.mjs')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
  dependencies: Record<string, string>
  optionalDependencies: Record<string, string>
}

describe('package.json', () => {
  it('runs test and postinstall through Node scripts', () => {
    expect(pkg.scripts['test']).toBe('node scripts/run-tests.mjs')
    expect(pkg.scripts['postinstall']).toBe('node scripts/postinstall.mjs')
  })

  it('keeps the four darwin-only packages (arm64 and x64) optional, exactly pinned', () => {
    expect(Object.keys(pkg.optionalDependencies).sort()).toEqual([
      '@github/copilot-sdk-darwin-arm64',
      '@github/copilot-sdk-darwin-x64',
      '@openai/codex-darwin-arm64',
      '@openai/codex-darwin-x64'
    ])
    for (const [name, value] of Object.entries(pkg.optionalDependencies)) {
      expect(value, name).toMatch(/^(npm:@openai\/codex@)?\d+\.\d+\.\d+(-darwin-(arm64|x64))?$/)
      expect(pkg.dependencies[name], name).toBeUndefined()
    }
  })
})

describe('run-tests', () => {
  it('runs vitest under Electron as Node and passes every argument through', () => {
    expect(testCommand('/e', ['--exclude', 'x'], { A: '1' }, '/r', 'darwin')).toEqual({
      command: '/e',
      args: ['node_modules/vitest/vitest.mjs', 'run', '--exclude', 'x'],
      env: { A: '1', ELECTRON_RUN_AS_NODE: '1' },
      cwd: '/r'
    })
  })

  it('uppercases a lowercase drive letter on Windows only', () => {
    expect(testCommand('e', [], {}, 'c:\\w\\r', 'win32').cwd).toBe('C:\\w\\r')
    expect(testCommand('e', [], {}, 'C:\\w\\r', 'win32').cwd).toBe('C:\\w\\r')
    expect(testCommand('e', [], {}, 'c:\\w\\r', 'darwin').cwd).toBe('c:\\w\\r')
    expect(testCommand('e', [], {}, '\\\\srv\\share', 'win32').cwd).toBe('\\\\srv\\share')
  })
})

describe('postinstall', () => {
  it('rebuilds and fixes spawn-helper on a Mac, does nothing on Windows', () => {
    expect(postinstallSteps('darwin')).toEqual(['install-app-deps', 'chmod spawn-helper'])
    expect(postinstallSteps('win32')).toEqual([])
    expect(postinstallSteps('linux')).toEqual(['install-app-deps'])
  })
})

describe('install-windows', () => {
  it('installs without scripts, then runs electron and node-pty by hand', () => {
    expect(installSteps()).toEqual([
      ['npm', ['ci', '--ignore-scripts']],
      [process.execPath, ['node_modules/electron/install.js']],
      [process.execPath, ['node_modules/node-pty/scripts/post-install.js']]
    ])
  })

  it.skipIf(process.platform === 'win32')('refuses to run off Windows with exit 2', () => {
    const r = spawnSync(process.execPath, ['scripts/install-windows.mjs'], { cwd: root, encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('install-windows: Windows only; use npm ci')
  })
})

describe('ci-windows', () => {
  it('installs, typechecks, builds and tests with a JSON report', () => {
    expect(ciSteps('/t/v.json')).toEqual([
      [process.execPath, ['scripts/install-windows.mjs']],
      ['npm', ['run', 'typecheck']],
      ['npm', ['run', 'build']],
      ['npm', ['test', '--', '--maxWorkers=75%', '--reporter=default', '--reporter=json', '--outputFile.json=/t/v.json']],
      [process.execPath, ['scripts/build-windows.mjs']],
      [process.execPath, ['scripts/smoke-windows.mjs', 'latest', '9400']],
      // Slice 118a (B3): report only; steps 4-7 of the release packaging on the real build of every push.
      [process.execPath, ['scripts/package-windows-release.mjs', '--from', 'latest', '--out', 'dist-windows']]
    ])
  })
})

describe('ci-windows spawn options', () => {
  it('uses a shell for npm only, so a node path with spaces still runs', () => {
    expect(readFileSync(resolve(root, 'scripts/ci-windows.mjs'), 'utf8')).toContain("shell: command === 'npm'")
  })
})

describe('.gitattributes', () => {
  it('checks out LF and keeps binaries binary', () => {
    const lines = readFileSync(resolve(root, '.gitattributes'), 'utf8').split('\n')
    expect(lines).toContain('* text=auto eol=lf')
    expect(lines).toContain('*.icns binary')
  })
})
