import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { versionProbeScript } from '../src/main/updates/verifyWindows'
import { windowsHelperScript } from '../src/main/updates/helperWindows'

// Runs only on the Windows CI job. Temp folders under os.tmpdir() only: never the real %LOCALAPPDATA%\Programs, the real Claunes home
// or a real process. The script's test switches (CLAUNES_TEST_COPY=1 with a LOCALAPPDATA under the temp folder, and
// CLAUNES_TEST_RENAME_SECONDS=2) are the only way the script is steered here.
const SYSTEM_ROOT = process.env['SystemRoot'] ?? 'C:\\Windows'
const POWERSHELL = join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const roots: string[] = []
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
  // Test data under os.tmpdir() only (the helper itself never hard-deletes; this is the test's own scratch folder).
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

interface Setup {
  root: string
  local: string
  home: string
  target: string
  staged: string
  version: string
  pid: number
}

/** The version the exe's resource says, in the `X.Y.Z` form the helper compares (FileVersion first, then ProductVersion). */
function exeVersion(exe: string): string | undefined {
  const probe = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(exe)], { encoding: 'utf8' })
  const info = JSON.parse(probe.stdout) as { ProductVersion?: string; FileVersion?: string }
  return [info.FileVersion, info.ProductVersion].find((v) => /^\d+\.\d+\.\d+$/.test(v ?? ''))
}

/** The pid of a child that already exited (a process we started ourselves). */
async function finishedPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', '0'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true })
  await new Promise((resolve) => child.on('exit', resolve))
  return child.pid!
}

async function setup(ctx: { skip: (note?: string) => never }): Promise<Setup> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-helper-')))
  roots.push(root)
  const local = join(root, 'local')
  const home = join(root, 'home')
  const target = join(local, 'Programs', 'Claunes Agents')
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'Claunes Agents.exe'), 'old version')
  writeFileSync(join(target, 'old.txt'), 'old')
  const sample = join(root, 'sample.exe')
  copyFileSync(process.execPath, sample)
  const version = exeVersion(sample)
  if (!version) ctx.skip('the exe has no X.Y.Z version resource')
  const staged = join(home, 'updates', version!, 'Claunes Agents')
  mkdirSync(staged, { recursive: true })
  copyFileSync(sample, join(staged, 'Claunes Agents.exe'))
  writeFileSync(join(staged, 'new.txt'), 'new')
  return { root, local, home, target, staged, version: version!, pid: await finishedPid() }
}

function run(s: Setup, overrides: { local?: string; version?: string } = {}, extraEnv: Record<string, string> = {}) {
  const script = windowsHelperScript({ pid: s.pid, staged: s.staged, target: s.target, version: overrides.version ?? s.version, reopen: false, home: s.home })
  const env = {
    SystemRoot: SYSTEM_ROOT,
    LOCALAPPDATA: overrides.local ?? s.local,
    USERPROFILE: s.root,
    TEMP: tmpdir(),
    PATH: `${SYSTEM_ROOT}\\System32;${SYSTEM_ROOT}`,
    CLAUNES_TEST_COPY: '1',
    CLAUNES_TEST_RENAME_SECONDS: '2',
    ...extraEnv
  }
  const out = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8', timeout: 110_000, windowsHide: true })
  const resultFile = join(s.home, 'updates', 'last-result.json')
  const result = existsSync(resultFile) ? (JSON.parse(readFileSync(resultFile, 'utf8')) as { version: string; outcome: string; step: string; at: string }) : undefined
  const logFile = join(s.home, 'logs', 'update-helper.log')
  return { status: out.status, stderr: out.stderr, result, log: existsSync(logFile) ? readFileSync(logFile, 'utf8') : '' }
}

describe.skipIf(process.platform !== 'win32')('the Windows update helper script, run for real in temp folders', () => {
  it('installs: the target holds the new exe, .previous is gone, the result says installed', async (ctx) => {
    const s = await setup(ctx)
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(r.result).toMatchObject({ version: s.version, outcome: 'installed', step: 'done' })
    expect(statSync(join(s.target, 'Claunes Agents.exe')).size).toBe(statSync(process.execPath).size)
    expect(existsSync(join(s.target, 'new.txt'))).toBe(true)
    expect(existsSync(join(s.target, 'old.txt'))).toBe(false)
    expect(readdirSync(join(s.local, 'Programs'))).toEqual(['Claunes Agents'])
    expect(r.log).toContain('installed (done)')
  }, 120_000)

  it('installs when there is no old target yet', async (ctx) => {
    const s = await setup(ctx)
    renameSync(s.target, join(s.root, 'moved-away'))
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(0)
    expect(existsSync(join(s.target, 'Claunes Agents.exe'))).toBe(true)
  }, 120_000)

  it('a target that stays locked ends failed rename, exit 5, the old exe untouched', async (ctx) => {
    const s = await setup(ctx)
    // A process whose current folder is the target keeps the folder from being renamed, for the whole 2 s.
    const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: s.target, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true })
    children.push(holder)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const r = run(s)
    expect(r.status, r.stderr + r.log).toBe(5)
    expect(r.result).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(readFileSync(join(s.target, 'Claunes Agents.exe'), 'utf8')).toBe('old version')
    expect(existsSync(`${s.target}.previous`)).toBe(false)
  }, 120_000)

  it('an exe whose version differs ends unverified version, exit 1, nothing renamed', async (ctx) => {
    const s = await setup(ctx)
    const r = run(s, { version: '99.99.99' })
    // The staged folder is not <home>\updates\99.99.99, so the guard refuses it first: exit 4. Same folder name, wrong exe version:
    expect(r.status).toBe(4)
    const wrong = join(s.home, 'updates', '99.99.99', 'Claunes Agents')
    mkdirSync(wrong, { recursive: true })
    copyFileSync(join(s.staged, 'Claunes Agents.exe'), join(wrong, 'Claunes Agents.exe'))
    const again = run({ ...s, staged: wrong }, { version: '99.99.99' })
    expect(again.status, again.stderr + again.log).toBe(1)
    expect(again.result).toMatchObject({ outcome: 'unverified', step: 'version' })
    expect(readFileSync(join(s.target, 'Claunes Agents.exe'), 'utf8')).toBe('old version')
  }, 120_000)

  it('refuses (exit 4) in test mode when LOCALAPPDATA is not under the temp folder; nothing is touched', async (ctx) => {
    const s = await setup(ctx)
    const r = run(s, { local: 'C:\\claunes-test-not-a-temp-folder\\local' })
    expect(r.status).toBe(4)
    expect(r.result).toMatchObject({ outcome: 'refused', step: 'target' })
    expect(readFileSync(join(s.target, 'Claunes Agents.exe'), 'utf8')).toBe('old version')
  }, 120_000)

  it('refuses (exit 4) a target that is not <LOCALAPPDATA>\\Programs\\Claunes Agents', async (ctx) => {
    const s = await setup(ctx)
    const r = run(s, { local: join(s.root, 'elsewhere') })
    expect(r.status).toBe(4)
    expect(readFileSync(join(s.target, 'Claunes Agents.exe'), 'utf8')).toBe('old version')
  }, 120_000)
})
