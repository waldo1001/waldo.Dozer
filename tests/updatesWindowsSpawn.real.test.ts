import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { spawnWindowsHelper } from '../src/main/updates/helperWindows'
import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'

// Slice 199a. Runs only on the Windows CI job. Starts the helper through spawnWindowsHelper itself, the way the app does, in temp folders
// under os.tmpdir(): the staged `Dozer.exe` is a text file without a version, so the script stops at `unverified` (step 2) before it
// touches the target, and reopen is false. No test switch is passed. A detached powershell.exe runs nothing (that was the bug).
const roots: string[] = []
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})

describe.skipIf(process.platform !== 'win32')('spawnWindowsHelper, started like the app', () => {
  it('runs the script when started like the app', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-spawn-')))
    roots.push(root)
    const home = join(root, 'home')
    const staged = join(home, 'updates', '7.7.7', 'Dozer')
    const target = join(root, 'apps', 'Dozer')
    for (const d of [staged, target]) mkdirSync(d, { recursive: true })
    writeFileSync(join(staged, 'Dozer.exe'), 'new')
    writeFileSync(join(target, 'Dozer.exe'), 'old')
    // a pid that has already exited
    const gone = spawn(process.execPath, ['-e', '0'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true })
    await new Promise<void>((r) => gone.on('exit', () => r()))

    spawnWindowsHelper({ app: 'Dozer', pid: gone.pid!, staged, target, version: '7.7.7', reopen: false, home, appEntries: [...WINDOWS_APP_ENTRIES], env: process.env })

    const result = join(home, 'updates', 'last-result.json')
    const deadline = Date.now() + 30_000
    while (!existsSync(result) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250))
    expect(existsSync(result), 'no last-result.json after 30 s: the helper did not run').toBe(true)
    const parsed = JSON.parse(readFileSync(result, 'utf8')) as Record<string, string>
    expect(parsed).toMatchObject({ version: '7.7.7', outcome: 'unverified', step: 'version' })
    expect(readFileSync(join(home, 'logs', 'update-helper.log'), 'utf8')).toContain('unverified (version)')
    expect(readFileSync(join(target, 'Dozer.exe'), 'utf8')).toBe('old')
  }, 60_000)
})
