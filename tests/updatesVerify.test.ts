import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { verifyRelease } from '../src/main/updates/verify'
import { writeFakeRelease } from './fakes/fakeAppBundle'
import { useScratch, writeFakeBundle, writeFakeDozerRelease } from './updatesHelpers'

const scratch = useScratch()
const OPTS = { team: 'not set', skipGatekeeper: true, arch: 'arm64', platform: 'darwin' as NodeJS.Platform }

// verifyRelease runs unzip/ditto/codesign/spctl/plutil (macOS only); the Windows updater is slice 118.
describe.skipIf(process.platform === 'win32')('verifyRelease', () => {
  it('a good release gives ok with the unpacked app', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    const r = await verifyRelease(dir, '0.9.9', OPTS)
    expect(r).toEqual({ ok: true, app: join(dir, 'x', 'Claunes Agents.app') })
  })
  it('a changed .sha256 gives SHA-256', async () => {
    const dir = scratch()
    const { sha } = writeFakeRelease(dir, '0.9.9')
    writeFileSync(sha, `${'0'.repeat(64)}  waldo.Claunes.Agents-0.9.9.zip\n`)
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'SHA-256' })
  })
  it('a missing .sha256 or zip gives SHA-256', async () => {
    const dir = scratch()
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'SHA-256' })
    const { sha } = writeFakeRelease(dir, '0.9.9')
    spawnSync('rm', [sha])
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'SHA-256' })
  })
  it('a zip without the app gives unpack', async () => {
    const dir = scratch()
    const src = join(dir, 'empty')
    mkdirSync(src)
    writeFileSync(join(src, 'readme.txt'), 'nothing')
    const zip = join(dir, 'waldo.Claunes.Agents-0.9.9.zip')
    expect(spawnSync('ditto', ['-c', '-k', '--keepParent', src, zip]).status).toBe(0)
    const sum = spawnSync('shasum', ['-a', '256', zip], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${zip}.sha256`, `${sum}  waldo.Claunes.Agents-0.9.9.zip\n`)
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'unpack' })
  })
  it('a wrong team gives team', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    expect(await verifyRelease(dir, '0.9.9', { ...OPTS, team: '92A2K3Q7NH' })).toEqual({ ok: false, check: 'team' })
  })
  it('a plist version 0.9.8 for the asked 0.9.9 gives version', async () => {
    const dir = scratch()
    const { zip } = writeFakeRelease(dir, '0.9.8')
    // The release named 0.9.9 holds an app that says 0.9.8.
    const asked = join(dir, 'waldo.Claunes.Agents-0.9.9.zip')
    spawnSync('cp', [zip, asked])
    const sum = spawnSync('shasum', ['-a', '256', asked], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${asked}.sha256`, `${sum}  waldo.Claunes.Agents-0.9.9.zip\n`)
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'version' })
  })
  it('a broken signature gives signature', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    // Unpack, damage a sealed file, zip again with a matching hash.
    const x = join(dir, 'tamper')
    spawnSync('ditto', ['-x', '-k', join(dir, 'waldo.Claunes.Agents-0.9.9.zip'), x])
    writeFileSync(join(x, 'Claunes Agents.app/Contents/Info.plist'), readFileSync(join(x, 'Claunes Agents.app/Contents/Info.plist'), 'utf8') + '<!-- changed -->\n')
    const zip = join(dir, 'waldo.Claunes.Agents-0.9.9.zip')
    spawnSync('rm', [zip])
    spawnSync('ditto', ['-c', '-k', '--keepParent', join(x, 'Claunes Agents.app'), zip])
    const sum = spawnSync('shasum', ['-a', '256', zip], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${zip}.sha256`, `${sum}  waldo.Claunes.Agents-0.9.9.zip\n`)
    expect(await verifyRelease(dir, '0.9.9', OPTS)).toEqual({ ok: false, check: 'signature' })
  })
  it('an x64 release is read from the -intel zip', async () => {
    const dir = scratch()
    const { zip } = writeFakeRelease(dir, '0.9.9')
    const intel = join(dir, 'waldo.Claunes.Agents-0.9.9-intel.zip')
    spawnSync('cp', [zip, intel])
    const sum = spawnSync('shasum', ['-a', '256', intel], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${intel}.sha256`, `${sum}  waldo.Claunes.Agents-0.9.9-intel.zip\n`)
    const r = await verifyRelease(dir, '0.9.9', { ...OPTS, arch: 'x64' })
    expect(r).toEqual({ ok: true, app: join(dir, 'x', 'Claunes Agents.app') })
  })
  it('only the arm64 zip in dir and arch x64 gives SHA-256', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    expect(await verifyRelease(dir, '0.9.9', { ...OPTS, arch: 'x64' })).toEqual({ ok: false, check: 'SHA-256' })
  })
  it('an arch with no zip name gives unpack', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    expect(await verifyRelease(dir, '0.9.9', { ...OPTS, arch: 'ia32' })).toEqual({ ok: false, check: 'unpack' })
  })

  // Slice 190b: from 1.0.0 the release holds Dozer.app with the bundle id be.waldo.dozer.
  it('a signed Dozer.app at 1.0.0 in waldo.Dozer-1.0.0.zip verifies', async () => {
    const dir = scratch()
    writeFakeDozerRelease(dir, '1.0.0')
    expect(await verifyRelease(dir, '1.0.0', OPTS)).toEqual({ ok: true, app: join(dir, 'x', 'Dozer.app') })
  })
  it('a Dozer.app with the bundle id com.other.Dozer gives bundle id', async () => {
    const dir = scratch()
    writeFakeDozerRelease(dir, '1.0.0', { bundleId: 'com.other.Dozer' })
    expect(await verifyRelease(dir, '1.0.0', OPTS)).toEqual({ ok: false, check: 'bundle id' })
  })
  it('the version is checked before the bundle id', async () => {
    const dir = scratch()
    const { zip } = writeFakeDozerRelease(dir, '1.0.1', { bundleId: 'com.other.Dozer' })
    const asked = join(dir, 'waldo.Dozer-1.0.0.zip')
    spawnSync('cp', [zip, asked])
    const sum = spawnSync('shasum', ['-a', '256', asked], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${asked}.sha256`, `${sum}  waldo.Dozer-1.0.0.zip\n`)
    expect(await verifyRelease(dir, '1.0.0', OPTS)).toEqual({ ok: false, check: 'version' })
  })
  it('a zip named for Dozer that holds Claunes Agents.app gives unpack', async () => {
    const dir = scratch()
    const src = join(dir, 'src')
    writeFakeBundle(src, '1.0.0', { app: 'Claunes Agents', bundleId: 'be.waldo.claunes.agents' })
    const zip = join(dir, 'waldo.Dozer-1.0.0.zip')
    expect(spawnSync('ditto', ['-c', '-k', '--keepParent', join(src, 'Claunes Agents.app'), zip]).status).toBe(0)
    const sum = spawnSync('shasum', ['-a', '256', zip], { encoding: 'utf8' }).stdout.split(/\s+/)[0]
    writeFileSync(`${zip}.sha256`, `${sum}  waldo.Dozer-1.0.0.zip\n`)
    expect(await verifyRelease(dir, '1.0.0', OPTS)).toEqual({ ok: false, check: 'unpack' })
  })
  it('a Claunes Agents release below 1.0.0 is not asked for a bundle id', async () => {
    const dir = scratch()
    writeFakeRelease(dir, '0.9.9')
    expect((await verifyRelease(dir, '0.9.9', OPTS)).ok).toBe(true)
  })
})
