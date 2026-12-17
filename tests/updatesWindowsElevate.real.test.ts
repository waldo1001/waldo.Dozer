import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { windowsHelperScript } from '../src/main/updates/helperWindows'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'

// Slice 130 B10: the helper meets an access-denied folder, so it must ask for administrator permission. No UAC prompt here: test mode with
// CLAUNES_TEST_ELEVATE_FILE makes the script write the encoded command it would have started elevated and end `failed elevate`.
// Temp folders under os.tmpdir() only. The "read-only" parent is an icacls deny entry for the current user, removed in afterEach.
const SYSTEM_ROOT = process.env['SystemRoot'] ?? 'C:\\Windows'
const POWERSHELL = join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const ICACLS = join(SYSTEM_ROOT, 'System32', 'icacls.exe')
const VERSION = '7.7.8'
const roots: string[] = []
const denied: string[] = []

afterEach(() => {
  for (const d of denied.splice(0)) spawnSync(ICACLS, [d, '/remove:d', process.env['USERNAME'] ?? ''], { windowsHide: true })
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

/** A script that never reaches the version probe is fine: a placeholder staged exe is enough up to the copy step, but the probe needs a version resource, so reuse powershell.exe's. */
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-elevate-')))
  roots.push(root)
  const home = join(root, 'home')
  const ro = join(root, 'ro')
  const target = join(ro, 'App')
  mkdirSync(target, { recursive: true })
  const staged = join(home, 'updates', VERSION, 'Claunes Agents')
  mkdirSync(staged, { recursive: true })
  writeFileSync(join(staged, 'new.txt'), 'new')
  return { root, home, ro, target, staged, elev: join(root, 'elev.txt') }
}

/** A staged exe whose version resource says VERSION, compiled by PowerShell 5.1 (as in the helper's own real test). */
function buildExe(exe: string, outputType: 'ConsoleApplication' | 'WindowsApplication' = 'ConsoleApplication'): void {
  const src = ['using System.Reflection;', `[assembly: AssemblyFileVersion("${VERSION}")]`, `[assembly: AssemblyInformationalVersion("${VERSION}")]`, 'public static class P { public static void Main() { } }'].join('\n')
  const script = [`$src = @'`, src, `'@`, `Add-Type -TypeDefinition $src -OutputAssembly '${exe.replace(/'/g, "''")}' -OutputType ${outputType}`].join('\n')
  const out = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 100_000, windowsHide: true })
  if (out.status !== 0 || !existsSync(exe)) throw new Error(`could not build the tiny exe: ${out.stdout}${out.stderr}`)
}

function runScript(reopen: boolean) {
  const s = setup()
  buildExe(join(s.staged, 'Claunes Agents.exe'))
  // The old app is a tiny exe that exits at once, so a reopen through Explorer leaves nothing running behind (and nothing locks the folder in afterEach).
  buildExe(join(s.target, 'Claunes Agents.exe'), 'WindowsApplication')
  const oldBytes = readFileSync(join(s.target, 'Claunes Agents.exe'))
  const user = process.env['USERNAME'] ?? ''
  const deny = spawnSync(ICACLS, [s.ro, '/deny', `${user}:(OI)(CI)(WD,AD,DC)`], { encoding: 'utf8', windowsHide: true })
  expect(deny.status, deny.stdout + deny.stderr).toBe(0)
  denied.push(s.ro)
  const script = windowsHelperScript({ app: 'Claunes Agents', pid: 2_000_000_000, staged: s.staged, target: s.target, version: VERSION, reopen, home: s.home, appEntries: [...WINDOWS_APP_ENTRIES] })
  // A pid that does not exist counts as "the app has exited".
  const env: Record<string, string> = {
    SystemRoot: SYSTEM_ROOT,
    USERPROFILE: s.root,
    TEMP: tmpdir(),
    PATH: `${SYSTEM_ROOT}\\System32;${SYSTEM_ROOT}`,
    CLAUNES_TEST_COPY: '1',
    CLAUNES_TEST_RENAME_SECONDS: '2',
    CLAUNES_TEST_ELEVATE_FILE: s.elev
  }
  const out = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8', timeout: 110_000, windowsHide: true })
  const resultFile = join(s.home, 'updates', 'last-result.json')
  const logFile = join(s.home, 'logs', 'update-helper.log')
  return {
    s,
    oldBytes,
    script,
    status: out.status,
    stderr: out.stderr,
    result: existsSync(resultFile) ? (JSON.parse(readFileSync(resultFile, 'utf8')) as { outcome: string; step: string }) : undefined,
    log: existsSync(logFile) ? readFileSync(logFile, 'utf8') : ''
  }
}

// An elevated shell can write the folder, so the helper would copy instead of asking for elevation (the CI runner user is not an administrator).
const isAdmin = process.platform === 'win32' && spawnSync(join(SYSTEM_ROOT, 'System32', 'net.exe'), ['session'], { windowsHide: true }).status === 0

describe.skipIf(process.platform !== 'win32' || isAdmin)('the Windows update helper meets a folder it may not write (slice 130 B10)', () => {
  it('asks for elevation: exit 5, failed elevate, the encoded command is the script, the target is untouched', () => {
    const r = runScript(false)
    expect(r.status, r.stderr + r.log).toBe(5)
    expect(r.result).toMatchObject({ outcome: 'failed', step: 'elevate' })
    expect(r.log).toContain('access denied: asking for administrator permission')
    expect(Buffer.from(readFileSync(r.s.elev, 'utf8'), 'base64').toString('utf16le')).toBe(r.script)
    expect(readFileSync(join(r.s.target, 'Claunes Agents.exe')).equals(r.oldBytes)).toBe(true)
    expect(readdirSync(r.s.target)).toEqual(['Claunes Agents.exe'])
    expect(readdirSync(r.s.ro)).toEqual(['App'])
    expect(r.log).not.toContain('opening')
  }, 120_000)

  it('with reopen 1 the old app is reopened after the failed elevation', () => {
    const r = runScript(true)
    expect(r.status, r.stderr + r.log).toBe(5)
    expect(r.result).toMatchObject({ outcome: 'failed', step: 'elevate' })
    expect(r.log).toContain('opening ' + r.s.target)
  }, 120_000)
})

