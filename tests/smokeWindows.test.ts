import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { childGone, mayKillChild } from '../scripts/lib/windowsBuilds.mjs'

// Slice 117b (B8): the guards of the Windows smoke script (the launch itself runs in the Windows CI job).
const root = resolve(__dirname, '..')

function run(home: string | undefined) {
  const env: Record<string, string | undefined> = { ...process.env }
  delete env['CLAUNES_HOME']
  if (home !== undefined) env['CLAUNES_HOME'] = home
  return spawnSync(process.execPath, ['scripts/smoke-windows.mjs', 'nonexistent.exe', '9411'], { cwd: root, encoding: 'utf8', env })
}

describe('smoke-windows.mjs', () => {
  it('refuses without CLAUNES_HOME', () => {
    const r = run(undefined)
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('smoke-windows: set CLAUNES_HOME to a scratch folder')
  })

  it('refuses the real .claunes folder', () => {
    const r = run(join(homedir(), '.claunes'))
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('smoke-windows: set CLAUNES_HOME to a scratch folder')
  })
})

describe('mayKillChild', () => {
  it('kills only a child that is still running', () => {
    expect(mayKillChild({ pid: 4, exitCode: null, signalCode: null })).toBe(true)
    expect(mayKillChild({ pid: 4, exitCode: 78, signalCode: null })).toBe(false)
    expect(mayKillChild({ pid: 4, exitCode: null, signalCode: 'SIGTERM' })).toBe(false)
    expect(mayKillChild({ pid: undefined, exitCode: null, signalCode: null })).toBe(false)
    expect(mayKillChild({ pid: 4, exitCode: null, signalCode: null, spawnFailed: true })).toBe(false)
  })
})

describe('childGone', () => {
  it('is true once the child exited, was signalled or never started', () => {
    expect(childGone({ exitCode: null, signalCode: null })).toBe(false)
    expect(childGone({ exitCode: 78, signalCode: null })).toBe(true)
    expect(childGone({ exitCode: null, signalCode: 'SIGKILL' })).toBe(true)
    expect(childGone({ exitCode: null, signalCode: null, spawnFailed: true })).toBe(true)
  })
})
