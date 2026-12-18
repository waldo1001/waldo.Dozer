import { spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HELPER_SCRIPT } from '../src/main/updates/helper'
import { writeFakeApp } from './fakes/fakeAppBundle'
import { useScratch, writeFakeMv, writeFakeOsascript } from './updatesHelpers'

// Slice 194 B1, B3: the Mac roll back moves the old bundle back only onto an empty place. Same setup as tests/updatesHelperSwap.test.ts.
const scratch = useScratch()
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
})

interface Setup {
  root: string
  home: string
  bin: string
  trash: string
  script: string
  staged: string
  target: string
  place: string
}

function setup(): Setup {
  const root = scratch()
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const trash = join(root, 'trash')
  const place = join(root, 'target')
  mkdirSync(join(home, 'updates', '0.9.9'), { recursive: true })
  writeFakeOsascript(bin, root, trash)
  const staged = writeFakeApp(join(home, 'updates', '0.9.9'), '0.9.9')
  mkdirSync(place)
  const target = writeFakeApp(place, '0.0.1')
  const script = join(home, 'updates', 'install.zsh')
  writeFileSync(script, HELPER_SCRIPT, { mode: 0o700 })
  return { root, home, bin, trash, script, staged, target, place }
}

function deadPid(): number {
  return Number(spawnSync('/bin/sh', ['-c', 'echo $$'], { encoding: 'utf8' }).stdout.trim())
}

function run(s: Setup) {
  return spawnSync('/bin/zsh', [s.script, String(deadPid()), s.staged, s.target, '0.9.9', '1', s.target], {
    encoding: 'utf8',
    env: { PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: process.env['HOME'] ?? '', CLAUNES_UPDATE_TEAM: 'not set', CLAUNES_UPDATE_SKIP_GATEKEEPER: '1', CLAUNES_UPDATE_NO_OPEN: '1' }
  })
}

const plist = (app: string) => spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).stdout.trim()
const result = (s: Setup) => JSON.parse(readFileSync(join(s.home, 'updates', 'last-result.json'), 'utf8')) as { version: string; outcome: string; step: string }
const log = (s: Setup) => readFileSync(join(s.home, 'logs', 'update-helper.log'), 'utf8')

describe.skipIf(process.platform === 'win32')('HELPER_SCRIPT roll back only onto an empty place (slice 194)', () => {
  it('1 a put in place that fails halfway (the target folder exists again): nothing is moved, failed rollback, exit 5, no reopen', () => {
    const s = setup()
    writeFakeMv(s.bin, '.app.new', 'partial')
    const r = run(s)
    expect(r.status).toBe(5)
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rollback' })
    expect(plist(join(s.place, 'Claunes Agents.app.previous'))).toBe('0.0.1')
    expect(existsSync(join(s.target, 'Claunes Agents.app.previous'))).toBe(false)
    expect(readdirSync(s.target)).not.toContain('Claunes Agents.app.previous')
    const text = log(s)
    expect(text).toContain('rename it back to')
    expect(text).not.toContain('would open')
  })

  it('2 a put in place that fails and leaves the target gone: still rolled back as before', () => {
    const s = setup()
    writeFakeMv(s.bin, '.app.new', 'fail')
    const r = run(s)
    expect(r.status).toBe(5)
    expect(plist(s.target)).toBe('0.0.1')
    expect(log(s)).toContain('rolled back:')
    expect(result(s)).toMatchObject({ outcome: 'failed', step: 'rename' })
    expect(log(s)).toContain(`would open ${s.target}`)
  })
})
