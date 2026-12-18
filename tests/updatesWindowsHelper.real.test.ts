import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { windowsHelperScript } from '../src/main/updates/helperWindows'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'

// Runs only on the Windows CI job. Temp folders under os.tmpdir() only: never the real %LOCALAPPDATA%\Programs, the real Claunes home
// or a real process. The target is any folder name (slice 130): `<tmp>appsAny Name`; the old folder holds only names of the app's own entries. The script's test switches are the only way it is steered here: CLAUNES_TEST_COPY=1 with a LOCALAPPDATA under
// the temp folder, CLAUNES_TEST_RENAME_SECONDS=2 and CLAUNES_TEST_RECYCLE_DIR (a Move into a folder of the test instead of the
// Recycle Bin). Exactly ONE case uses the real Recycle Bin (the success install), and it also proves that a real run (no
// CLAUNES_TEST_COPY) ignores CLAUNES_TEST_RECYCLE_DIR.
const SYSTEM_ROOT = process.env['SystemRoot'] ?? 'C:\\Windows'
const POWERSHELL = join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const VERSION = '7.7.7'
const roots: string[] = []
const children: ChildProcess[] = []
let toolRoot = ''
let tinyExe = ''

/** PowerShell 5.1 compiles a console exe of a few KB with a version resource (AssemblyFileVersion and AssemblyInformationalVersion): no dependency, no copy of electron.exe. */
function buildTinyExe(exe: string): void {
  const source = [
    'using System.Reflection;',
    `[assembly: AssemblyFileVersion("${VERSION}")]`,
    `[assembly: AssemblyInformationalVersion("${VERSION}")]`,
    'public static class P { public static void Main() { } }'
  ].join('\n')
  const script = [`$src = @'`, source, `'@`, `Add-Type -TypeDefinition $src -OutputAssembly '${exe.replace(/'/g, "''")}' -OutputType ConsoleApplication`].join('\n')
  const out = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 100_000, windowsHide: true })
  if (out.status !== 0 || !existsSync(exe)) throw new Error(`could not build the tiny exe: ${out.stdout}${out.stderr}`)
}

beforeAll(() => {
  if (process.platform !== 'win32') return
  toolRoot = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-helper-tool-')))
  tinyExe = join(toolRoot, 'tiny.exe')
  buildTinyExe(tinyExe)
}, 120_000)

afterAll(() => {
  if (toolRoot) rmSync(toolRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
  // The test's own mkdtemp folders under os.tmpdir() only (the helper itself never hard-deletes).
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

interface Setup {
  root: string
  apps: string
  home: string
  target: string
  staged: string
  recycle: string
  version: string
  pid: number
}

/** The pid of a child that already exited (a process we started ourselves). */
async function finishedPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', '0'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true })
  await new Promise((resolve) => child.on('exit', resolve))
  return child.pid!
}

/** An installed target (a text file as the exe), a staged folder holding the tiny exe, and an empty test "Recycle Bin" folder. */
async function setup(): Promise<Setup> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-helper-')))
  roots.push(root)
  const apps = join(root, 'apps')
  const home = join(root, 'home')
  const target = join(apps, 'Any Name')
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'Claunes Agents.exe'), 'old version')
  writeFileSync(join(target, 'LICENSE.electron.txt'), 'old')
  const staged = join(home, 'updates', VERSION, 'Claunes Agents')
  mkdirSync(staged, { recursive: true })
  copyFileSync(tinyExe, join(staged, 'Claunes Agents.exe'))
  writeFileSync(join(staged, 'new.txt'), 'new')
  const recycle = join(root, 'recycle')
  mkdirSync(recycle)
  return { root, apps, home, target, staged, recycle, version: VERSION, pid: await finishedPid() }
}

interface RunOptions {
  target?: string
  version?: string
  staged?: string
  /** false: a real run, no CLAUNES_TEST_COPY (the real Recycle Bin; the test switches are set but must be ignored). */
  testMode?: boolean
  env?: Record<string, string>
  /** true: the script is built with reopen 1 (the default is 0). */
  reopen?: boolean
}

function run(s: Setup, options: RunOptions = {}) {
  const script = windowsHelperScript({ app: 'Claunes Agents', pid: s.pid, staged: options.staged ?? s.staged, target: options.target ?? s.target, version: options.version ?? s.version, reopen: options.reopen ?? false, home: s.home, appEntries: [...WINDOWS_APP_ENTRIES] })
  const env: Record<string, string> = {
    SystemRoot: SYSTEM_ROOT,
    USERPROFILE: s.root,
    TEMP: tmpdir(),
    PATH: `${SYSTEM_ROOT}\\System32;${SYSTEM_ROOT}`,
    CLAUNES_TEST_RENAME_SECONDS: '2',
    CLAUNES_TEST_RECYCLE_DIR: s.recycle,
    ...(options.testMode === false ? {} : { CLAUNES_TEST_COPY: '1' }),
    ...options.env
  }
  const out = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8', timeout: 110_000, windowsHide: true })
  const resultFile = join(s.home, 'updates', 'last-result.json')
  const result = existsSync(resultFile) ? (JSON.parse(readFileSync(resultFile, 'utf8')) as { version: string; outcome: string; step: string; at: string }) : undefined
  const logFile = join(s.home, 'logs', 'update-helper.log')
  return { status: out.status, stderr: out.stderr, result, log: existsSync(logFile) ? readFileSync(logFile, 'utf8') : '' }
}

const programs = (s: Setup) => readdirSync(s.apps).sort()
const oldExeIntact = (s: Setup) => readFileSync(join(s.target, 'Claunes Agents.exe'), 'utf8') === 'old version'

describe.skipIf(process.platform !== 'win32')('the Windows update helper script, run for real in temp folders', () => {
  it('installs through the real Recycle Bin (the one real case); the test switches are ignored without CLAUNES_TEST_COPY', async () => {
    const s = await setup()
    const r = run(s, { testMode: false })
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(r.result).toMatchObject({ version: s.version, outcome: 'installed', step: 'done' })
    expect(existsSync(join(s.target, 'new.txt'))).toBe(true)
    expect(existsSync(join(s.target, 'LICENSE.electron.txt'))).toBe(false)
    expect(programs(s)).toEqual(['Any Name'])
    // CLAUNES_TEST_RECYCLE_DIR was set but a real run ignores it: nothing was moved there.
    expect(readdirSync(s.recycle)).toEqual([])
    expect(r.log).toContain('installed (done)')
  }, 120_000)

  it('installs with the stubbed recycle: the old folder and the stage land in the test folder', async () => {
    const s = await setup()
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(r.result).toMatchObject({ outcome: 'installed', step: 'done' })
    expect(programs(s)).toEqual(['Any Name'])
    expect(readdirSync(s.recycle)).toHaveLength(2)
    expect(existsSync(join(s.home, 'updates', s.version))).toBe(false)
  }, 120_000)

  it('refuses (exit 4) when the target folder does not exist; nothing is created', async () => {
    const s = await setup()
    renameSync(s.target, join(s.root, 'moved-away'))
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(4)
    expect(r.result).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(programs(s)).toEqual([])
  }, 120_000)

  it('installs into a folder with any name; the old folder is recycled as <name>.previous (the stub moves it)', async () => {
    const s = await setup()
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(r.log).toContain('moved to the Recycle Bin: ' + s.target + '.previous')
    expect(existsSync(join(s.target, 'new.txt'))).toBe(true)
    expect(readdirSync(s.recycle)).toHaveLength(2)
  }, 120_000)

  it('a foreign file in the target refuses (exit 4) and leaves the target untouched', async () => {
    const s = await setup()
    writeFileSync(join(s.target, 'notes.txt'), 'mine')
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(4)
    expect(r.result).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(r.log).toContain('foreign entry: notes.txt')
    expect(oldExeIntact(s)).toBe(true)
    expect(readdirSync(s.target).sort()).toEqual(['Claunes Agents.exe', 'LICENSE.electron.txt', 'notes.txt'])
    expect(programs(s)).toEqual(['Any Name'])
  }, 120_000)

  it('a target outside the temp folder refuses (exit 4) in test mode', async () => {
    // This only proves exit 4: the missing folder hits the existence check of B8 first. The script-text test covers the temp guard itself.
    const s = await setup()
    const r = run(s, { target: 'C:\\claunes-test-not-a-temp-folder\\Any Name' })
    expect(r.status).toBe(4)
    expect(r.result).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(oldExeIntact(s)).toBe(true)
  }, 120_000)

  it('leftovers .previous, .failed and .new of an earlier run are recycled first', async () => {
    const s = await setup()
    for (const suffix of ['.previous', '.failed', '.new']) {
      mkdirSync(`${s.target}${suffix}`)
      writeFileSync(join(`${s.target}${suffix}`, 'stale.txt'), 'stale')
    }
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(programs(s)).toEqual(['Any Name'])
    // three leftovers, then the old folder and the stage
    expect(readdirSync(s.recycle)).toHaveLength(5)
  }, 120_000)

  it('a target that stays locked ends failed rename, exit 5, the old app untouched and the copy recycled', async () => {
    const s = await setup()
    // A process whose current folder is the target keeps the folder from being renamed, for the whole 2 s.
    const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: s.target, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true })
    children.push(holder)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(5)
    expect(r.result).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(oldExeIntact(s)).toBe(true)
    expect(programs(s)).toEqual(['Any Name'])
    expect(readdirSync(s.recycle)).toHaveLength(1)
  }, 120_000)

  it('an exe whose version differs ends unverified version, exit 1, nothing changed', async () => {
    const s = await setup()
    const wrong = join(s.home, 'updates', '99.99.99', 'Claunes Agents')
    mkdirSync(wrong, { recursive: true })
    copyFileSync(join(s.staged, 'Claunes Agents.exe'), join(wrong, 'Claunes Agents.exe'))
    const r = run(s, { version: '99.99.99', staged: wrong })
    expect(r.status, r.stderr + r.log).toBe(1)
    expect(r.result).toMatchObject({ outcome: 'unverified', step: 'version' })
    expect(oldExeIntact(s)).toBe(true)
    expect(programs(s)).toEqual(['Any Name'])
  }, 120_000)

  it('slice 194 B2: a reopen finds no exe in the target: nothing to reopen is logged and Explorer is not started', async () => {
    const s = await setup()
    // Only an allowed entry is left in the target: no Claunes Agents.exe.
    rmSync(join(s.target, 'Claunes Agents.exe'))
    const wrong = join(s.home, 'updates', '99.99.99', 'Claunes Agents')
    mkdirSync(wrong, { recursive: true })
    copyFileSync(join(s.staged, 'Claunes Agents.exe'), join(wrong, 'Claunes Agents.exe'))
    const r = run(s, { version: '99.99.99', staged: wrong, reopen: true })
    expect(r.status, r.stderr + r.log).toBe(1)
    expect(r.result).toMatchObject({ outcome: 'unverified', step: 'version' })
    expect(r.log).toContain('nothing to reopen:')
    expect(r.log).not.toContain('opening ')
  }, 120_000)

  it('refuses a staged folder that is not <home>\\updates\\<version>\\Claunes Agents (exit 4)', async () => {
    const s = await setup()
    const r = run(s, { version: '99.99.99' })
    expect(r.status).toBe(4)
    expect(r.result).toMatchObject({ outcome: 'refused', step: 'stage' })
    expect(oldExeIntact(s)).toBe(true)
  }, 120_000)

  it('refuses (exit 4) in test mode when the test Recycle folder is not under the temp folder', async () => {
    const s = await setup()
    const r = run(s, { env: { CLAUNES_TEST_RECYCLE_DIR: 'C:\\claunes-test-not-a-temp-folder\\bin' } })
    expect(r.status).toBe(4)
    expect(oldExeIntact(s)).toBe(true)
  }, 120_000)
})
