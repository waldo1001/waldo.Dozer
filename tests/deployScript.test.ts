import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeFakeApp, writeFakeRelease } from './fakes/fakeAppBundle'

const SCRIPT = resolve(__dirname, '../scripts/deploy.sh')
const dirs: string[] = []
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), 'dozer-deploy-'))
  dirs.push(d)
  return d
}

interface Setup {
  root: string
  dest: string
  builds: string
  zip: string
  sha: string
}

function setup(version = '1.2.3'): Setup {
  const root = scratch()
  const dest = join(root, 'dest')
  const builds = join(root, 'builds')
  mkdirSync(dest)
  const { zip, sha } = writeFakeRelease(join(root, 'dl'), version, 'Dozer')
  return { root, dest, builds, zip, sha }
}

const BASE_ENV = { DEPLOY_NO_NETWORK: '1', DEPLOY_SKIP_GATEKEEPER: '1', DEPLOY_TEAM_ID: 'not set', DEPLOY_ARCH: 'arm64' }

function run(args: string[], env: Record<string, string> = {}, script = SCRIPT) {
  return spawnSync('zsh', [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...BASE_ENV, ...env }
  })
}

function common(s: Setup): string[] {
  return ['--dest', s.dest, '--builds-dir', s.builds]
}

function out(r: { stdout: string; stderr: string }): string {
  return r.stdout + r.stderr
}

function pgrepPath(path: string): boolean {
  const escaped = path.replace(/[[\].*^$+?(){}|\\]/g, '\\$&')
  return spawnSync('pgrep', ['-f', '--', escaped], { stdio: 'ignore' }).status === 0
}

async function waitGone(path: string): Promise<void> {
  for (let i = 0; i < 100 && pgrepPath(path); i++) await new Promise((r) => setTimeout(r, 50))
}

async function sleeperFrom(path: string): Promise<ChildProcess> {
  // A harmless process whose command line contains the path stands in for a running copy.
  const c = spawn('zsh', ['-c', 'sleep 30; true', path], { stdio: 'ignore' })
  children.push(c)
  // Wait until the process is visible to pgrep (a fixed sleep is flaky under load).
  for (let i = 0; i < 60 && !pgrepPath(path); i++) await new Promise((r) => setTimeout(r, 50))
  return c
}

// These tests run a zsh script under scripts/ (needs zsh and macOS tools); not available on Windows. Windows install is slice 118.
describe.skipIf(process.platform === 'win32')('scripts/deploy.sh', () => {
  it('1: a corrupted .sha256 stops with a SHA-256 message and installs nothing', () => {
    const s = setup()
    writeFileSync(s.sha, `${'0'.repeat(64)}  waldo.Dozer-1.2.3.zip\n`)
    const r = run([...common(s), '--zip', s.zip, '--no-launch'])
    expect(r.status).toBe(1)
    expect(out(r)).toContain('SHA-256')
    expect(readdirSync(s.dest)).toEqual([])
    expect(existsSync(s.builds)).toBe(false)
  })

  it('1b: a .sha256 that names another existing file does not vouch for the zip', () => {
    const s = setup()
    const other = writeFakeRelease(join(s.root, 'other'), '7.7.7', 'Dozer')
    // The sibling .sha256 of the zip lists the hash of a different, valid file that sits next to it.
    const otherName = 'waldo.Dozer-7.7.7.zip'
    writeFileSync(join(s.root, 'dl', otherName), readFileSync(other.zip))
    writeFileSync(s.sha, readFileSync(other.sha, 'utf8'))
    const r = run([...common(s), '--zip', s.zip, '--no-launch'])
    expect(r.status).toBe(1)
    expect(out(r)).toContain('SHA-256')
    expect(readdirSync(s.dest)).toEqual([])
  })

  it('2: a bundle that is not signed by the team stops and installs nothing', () => {
    const s = setup()
    const r = run([...common(s), '--zip', s.zip, '--no-launch'], { DEPLOY_TEAM_ID: '92A2K3Q7NH' })
    expect(r.status).toBe(1)
    expect(out(r)).toContain('not signed by team')
    expect(readdirSync(s.dest)).toEqual([])
  })

  it('3: happy path installs, stages, and prints the open line inside a session', () => {
    const s = setup('1.2.3')
    const r = run([...common(s), '--zip', s.zip], { DOZER_SESSION: '1' })
    expect(r.status).toBe(0)
    const plist = readFileSync(join(s.dest, 'Dozer.app/Contents/Info.plist'), 'utf8')
    expect(plist).toContain('<string>1.2.3</string>')
    expect(existsSync(join(s.builds, 'release-1.2.3/mac-arm64/Dozer.app/Contents/Info.plist'))).toBe(true)
    expect(r.stdout).toContain(`open "${join(s.dest, 'Dozer.app')}"`)
    expect(r.stdout).not.toContain('would launch')
  })

  it('3b: --no-launch prints no launch plan', () => {
    const s = setup()
    const r = run([...common(s), '--zip', s.zip, '--no-launch', '--dry-run'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('would install:')
    expect(r.stdout).not.toContain('would launch')
    expect(readdirSync(s.dest)).toEqual([])
  })

  it('4: a copy running from the target stops with exit 3, the stage stays, and a re-run installs from the stage', async () => {
    const s = setup('1.2.3')
    const target = join(s.dest, 'Dozer.app')
    const sleeper = await sleeperFrom(join(target, 'Contents/MacOS/Dozer'))
    const r = run([...common(s), '--zip', s.zip, '--no-launch'])
    expect(r.status).toBe(3)
    expect(out(r)).toContain('Quit it')
    expect(out(r)).not.toContain('would trash')
    expect(existsSync(target)).toBe(false)
    expect(existsSync(join(s.builds, 'release-1.2.3/mac-arm64/Dozer.app'))).toBe(true)
    sleeper.kill()
    await waitGone(join(target, 'Contents/MacOS/Dozer'))
    const again = run([...common(s), '--version', '1.2.3', '--no-launch'])
    expect(again.status).toBe(0)
    expect(readFileSync(join(target, 'Contents/Info.plist'), 'utf8')).toContain('<string>1.2.3</string>')
  })

  it('4b: staging a release trashes the older stages, also when the running app stops the install (decision 2746)', async () => {
    const s = setup('1.2.3')
    for (const d of ['release-1.0.0', 'release-1.0.1', '20261105-090000']) mkdirSync(join(s.builds, d), { recursive: true })
    const bin = join(s.root, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'osascript'), `#!/bin/sh\necho "$2" >> '${join(s.root, 'trashed')}'\n`, { mode: 0o755 })
    await sleeperFrom(join(s.dest, 'Dozer.app/Contents/MacOS/Dozer'))
    const r = run([...common(s), '--zip', s.zip, '--no-launch'], { PATH: `${bin}:${process.env['PATH'] ?? ''}` })
    expect(r.status).toBe(3)
    const trashed = readFileSync(join(s.root, 'trashed'), 'utf8')
    expect(trashed.match(/release-[0-9.]+/g)).toEqual(['release-1.0.0', 'release-1.0.1'])
    expect(trashed).not.toContain('20261105')
  })

  it('4c: a cleanup that fails after staging does not stop the install', () => {
    const s = setup('1.2.3')
    mkdirSync(join(s.builds, 'release-1.0.0'), { recursive: true })
    const bin = join(s.root, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'osascript'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const r = run([...common(s), '--zip', s.zip, '--no-launch'], { PATH: `${bin}:${process.env['PATH'] ?? ''}` })
    expect(out(r)).toContain('warning: older stages not cleaned up')
    expect(out(r)).not.toContain('moved to the Trash')
    expect(readFileSync(join(s.dest, 'Dozer.app/Contents/Info.plist'), 'utf8')).toContain('<string>1.2.3</string>')
  })

  /** A fake osascript that only records what Finder was asked to delete. */
  function fakeFinder(root: string): { env: Record<string, string>; asked: () => string } {
    const bin = join(root, 'finder-bin')
    const list = join(root, 'trashed')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'osascript'), `#!/bin/sh\necho "$2" >> '${list}'\n`, { mode: 0o755 })
    return { env: { PATH: `${bin}:${process.env['PATH'] ?? ''}` }, asked: () => (existsSync(list) ? readFileSync(list, 'utf8') : '') }
  }

  it.each(['mac-arm64', 'mac'])('4d: a stage that holds only our own %s/Dozer.app is deleted, Finder is not asked, a dry run says would delete (slice 252)', (bundleDir) => {
    const root = scratch()
    const builds = join(root, 'builds')
    const stage = join(builds, 'release-1.0.0')
    writeFakeApp(join(stage, bundleDir), '1.0.0', 'Dozer')
    writeFileSync(join(stage, '.DS_Store'), '')
    writeFileSync(join(stage, bundleDir, '.DS_Store'), '')
    const finder = fakeFinder(root)
    const args = ['--prune-only', '--builds-dir', builds, '--dest', join(root, 'dest')]
    const dry = run([...args, '--dry-run'], finder.env)
    expect(dry.status).toBe(0)
    expect(dry.stdout).toContain(`would delete: ${stage}`)
    expect(dry.stdout).not.toContain('would trash')
    expect(existsSync(stage)).toBe(true)
    const r = run(args, finder.env)
    expect(r.status).toBe(0)
    expect(r.stdout).toContain(`deleted: ${stage}`)
    expect(existsSync(stage)).toBe(false)
    expect(finder.asked()).toBe('')
  })

  it.each(['an extra file', 'an extra file beside the app', 'another bundle id', 'another team', 'both arch folders', 'a link as Dozer.app', 'a folder named .DS_Store', 'a folder named .DS_Store beside the app', 'a link named .DS_Store', 'its executable removed'] as const)(
    '4e: a stage with %s is not deleted: Finder is asked, as before (slice 252)',
    (what) => {
      const root = scratch()
      const builds = join(root, 'builds')
      const stage = join(builds, 'release-1.0.0')
      const arch = join(stage, 'mac-arm64')
      if (what === 'a link as Dozer.app') {
        mkdirSync(arch, { recursive: true })
        symlinkSync(writeFakeApp(join(root, 'elsewhere'), '1.0.0', 'Dozer'), join(arch, 'Dozer.app'))
      } else {
        const app = writeFakeApp(arch, '1.0.0', 'Dozer')
        // The signature still reads, so only "no executable to look at, cannot tell" keeps this stage from being deleted.
        if (what === 'its executable removed') rmSync(join(app, 'Contents/MacOS/Dozer'))
        if (what === 'another bundle id') {
          const info = join(app, 'Contents/Info.plist')
          writeFileSync(info, readFileSync(info, 'utf8').replace('be.waldo.dozer', 'com.other.Dozer'))
        }
      }
      if (what === 'an extra file') writeFileSync(join(stage, 'notes.txt'), 'mine')
      if (what === 'an extra file beside the app') writeFileSync(join(arch, 'notes.txt'), 'mine')
      if (what === 'both arch folders') writeFakeApp(join(stage, 'mac'), '1.0.0', 'Dozer')
      // Only a plain file may carry the name: a folder or a link of that name can hold or lead to something of the user.
      const mine = what === 'a folder named .DS_Store' ? join(stage, '.DS_Store') : what === 'a folder named .DS_Store beside the app' ? join(arch, '.DS_Store') : undefined
      if (mine) {
        mkdirSync(mine)
        writeFileSync(join(mine, 'mine.txt'), 'mine')
      }
      if (what === 'a link named .DS_Store') symlinkSync(root, join(stage, '.DS_Store'))
      const finder = fakeFinder(root)
      const env = { ...finder.env, ...(what === 'another team' ? { DEPLOY_TEAM_ID: '92A2K3Q7NH' } : {}) }
      const r = run(['--prune-only', '--builds-dir', builds, '--dest', join(root, 'dest')], env)
      expect(r.status).toBe(0)
      expect(r.stdout).not.toContain('deleted:')
      expect(finder.asked()).toContain('release-1.0.0')
      expect(existsSync(stage)).toBe(true)
    }
  )

  /** `<root>/proj/builds/release-1.0.0` with our own app, its executable a real program (a copy of sleep), so it can run. */
  function runnableStage(): { root: string; builds: string; stage: string; exe: string } {
    const root = realpathSync(scratch())
    const builds = join(root, 'proj', 'builds')
    const stage = join(builds, 'release-1.0.0')
    const app = writeFakeApp(join(stage, 'mac-arm64'), '1.0.0', 'Dozer')
    const exe = join(app, 'Contents/MacOS/Dozer')
    rmSync(exe)
    copyFileSync('/bin/sleep', exe)
    const signed = spawnSync('codesign', ['--force', '--deep', '--sign', '-', app], { encoding: 'utf8' })
    if (signed.status !== 0) throw new Error(signed.stderr)
    return { root, builds, stage, exe }
  }

  async function running(exe: string): Promise<void> {
    const c = spawn(exe, ['30'], { stdio: 'ignore' })
    children.push(c)
    for (let i = 0; i < 100 && !pgrepPath(exe); i++) await new Promise((r) => setTimeout(r, 50))
    expect(pgrepPath(exe)).toBe(true)
  }

  const caseInsensitive = ((): boolean => {
    if (process.platform === 'win32') return false
    const d = mkdtempSync(join(tmpdir(), 'dozer-case-'))
    const yes = existsSync(d.toUpperCase())
    rmSync(d, { recursive: true, force: true })
    return yes
  })()

  /** The stage is reached under `spelled`, a path whose text is not the one in the running copy's command line. */
  async function expectRunningStageKept(spelled: (s: { root: string; builds: string }) => string): Promise<void> {
    const s = runnableStage()
    await running(s.exe)
    const finder = fakeFinder(s.root)
    const args = ['--prune-only', '--builds-dir', spelled(s), '--dest', join(s.root, 'dest')]
    for (const extra of [['--dry-run'], []]) {
      const r = run([...args, ...extra], finder.env)
      expect(r.status).toBe(0)
      expect(r.stdout).not.toMatch(/delete|trash/i)
      expect(r.stderr).toContain('a copy is running from it')
    }
    expect(existsSync(s.exe)).toBe(true)
    expect(finder.asked()).toBe('')
  }

  it('4f: a stage a copy runs from is kept when --builds-dir goes through a symbolic link (decision 2746)', async () => {
    await expectRunningStageKept((s) => {
      symlinkSync(join(s.root, 'proj'), join(s.root, 'link'))
      return join(s.root, 'link', 'builds')
    })
  })

  it.skipIf(!caseInsensitive)('4g: a stage a copy runs from is kept when --builds-dir is in another letter case (decision 2746)', async () => {
    await expectRunningStageKept((s) => join(s.root, 'PROJ', 'builds'))
  })

  it.each(['fails with a message', 'is not there'])('4h: when the check for a running copy %s, nothing is hard-deleted: Finder is asked', (how) => {
    const s = runnableStage()
    const fake = join(s.root, 'fake-lsof')
    if (how === 'fails with a message') writeFileSync(fake, '#!/bin/sh\necho "lsof: cannot run" >&2\nexit 1\n', { mode: 0o755 })
    const script = join(s.root, 'scripts', 'deploy.sh')
    mkdirSync(join(s.root, 'scripts'))
    const text = readFileSync(SCRIPT, 'utf8').split('/usr/sbin/lsof').join(fake)
    writeFileSync(script, text)
    const finder = fakeFinder(s.root)
    const r = run(['--prune-only', '--builds-dir', s.builds, '--dest', join(s.root, 'dest')], finder.env, script)
    expect(r.status).toBe(0)
    expect(r.stdout).not.toContain('deleted:')
    expect(finder.asked()).toContain('release-1.0.0')
    expect(existsSync(s.stage)).toBe(true)
    expect(text).not.toBe(readFileSync(SCRIPT, 'utf8')) // the fake really stood in for lsof
  })

  it('5: --quit inside a session is refused with exit 3; --quit --dry-run outside plans the quit', async () => {
    const s = setup()
    const target = join(s.dest, 'Dozer.app')
    await sleeperFrom(join(target, 'Contents/MacOS/Dozer'))
    const inside = run([...common(s), '--zip', s.zip, '--quit', '--no-launch'], { DOZER_SESSION: '1' })
    expect(inside.status).toBe(3)
    expect(out(inside)).not.toContain('would quit')
    expect(out(inside)).toContain('Quit it')
    const outside = run([...common(s), '--zip', s.zip, '--quit', '--dry-run', '--no-launch'])
    expect(outside.status).toBe(0)
    expect(outside.stdout).toContain('would quit')
    expect(existsSync(target)).toBe(false)
  })

  // Decision 2197 (P22): until waldo has switched to Dozer (M5) the sessions still run in Claunes Agents 0.31.0, which sets the old variable.
  it('5b: the old session variable counts as a session too: --quit is refused with exit 3', async () => {
    const s = setup()
    const target = join(s.dest, 'Dozer.app')
    await sleeperFrom(join(target, 'Contents/MacOS/Dozer'))
    const inside = run([...common(s), '--zip', s.zip, '--quit', '--no-launch'], { CLAUNES_AGENTS_SESSION: '1' }) // old name
    expect(inside.status).toBe(3)
    expect(out(inside)).not.toContain('would quit')
    expect(out(inside)).toContain('Quit it')
  })

  it('6: --dry-run with a previous install plans the trash and the install and touches nothing', () => {
    const s = setup('1.2.3')
    const target = join(s.dest, 'Dozer.app')
    writeFakeApp(s.dest, '0.9.0', 'Dozer')
    const r = run([...common(s), '--zip', s.zip, '--dry-run', '--no-launch'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain(`would trash: ${target}`)
    expect(r.stdout).toContain(`would install: ${target}`)
    expect(readFileSync(join(target, 'Contents/Info.plist'), 'utf8')).toContain('<string>0.9.0</string>')
    expect(existsSync(s.builds)).toBe(false)
  })

  it('7: --prune-only --dry-run lists only release folders nothing runs from', async () => {
    const root = scratch()
    const builds = join(root, 'builds')
    for (const d of ['release-1.0.0', 'release-1.0.1', '20261105-090000', 'notes']) mkdirSync(join(builds, d), { recursive: true })
    await sleeperFrom(join(builds, 'release-1.0.0/mac-arm64/Dozer.app/Contents/MacOS/Dozer'))
    const r = run(['--prune-only', '--dry-run', '--builds-dir', builds, '--dest', join(root, 'dest')])
    expect(r.status).toBe(0)
    const trashed = r.stdout.split('\n').filter((l) => l.startsWith('would trash: '))
    expect(trashed).toEqual([`would trash: ${join(builds, 'release-1.0.1')}`])
  })

  it('8: --version without a stage and without network names the download it would have made', () => {
    const root = scratch()
    const r = run(['--dry-run', '--version', '9.9.9', '--dest', join(root, 'dest'), '--builds-dir', join(root, 'builds')])
    expect(r.status).toBe(1)
    expect(out(r)).toContain('waldo.Dozer-9.9.9.zip')
  })

  it('5b: the test switches are refused for a real install location, and nothing is created', () => {
    const home = scratch()
    const r = run(['--zip', setup().zip, '--dest', join(home, 'Applications'), '--builds-dir', join(home, 'builds'), '--no-launch'], { HOME: home })
    expect(r.status).toBe(2)
    expect(out(r)).toContain('test switches are not allowed for a real install')
    expect(existsSync(join(home, 'Applications'))).toBe(false)
    expect(existsSync(join(home, 'builds'))).toBe(false)
  })

  it('9: DEPLOY_ARCH=x86_64 stages under mac/ and not mac-arm64', () => {
    const s = setup('1.2.3')
    const r = run([...common(s), '--zip', s.zip, '--no-launch'], { DEPLOY_ARCH: 'x86_64' })
    expect(r.status).toBe(0)
    expect(existsSync(join(s.builds, 'release-1.2.3/mac/Dozer.app/Contents/Info.plist'))).toBe(true)
    expect(existsSync(join(s.builds, 'release-1.2.3/mac-arm64'))).toBe(false)
  })

  it('9b: DEPLOY_ARCH=x86_64 names the -intel zip it would download', () => {
    const root = scratch()
    const r = run(['--dry-run', '--version', '1.2.3', '--dest', join(root, 'dest'), '--builds-dir', join(root, 'builds')], { DEPLOY_ARCH: 'x86_64' })
    expect(r.status).toBe(1)
    expect(out(r)).toContain('waldo.Dozer-1.2.3-intel.zip')
  })

  it('9c: an unknown DEPLOY_ARCH exits 2', () => {
    const s = setup()
    const r = run([...common(s), '--zip', s.zip, '--no-launch'], { DEPLOY_ARCH: 'ppc' })
    expect(r.status).toBe(2)
    expect(out(r)).toContain('unsupported arch: ppc (want arm64 or x86_64)')
  })

  it('9d: DEPLOY_ARCH is refused for a real install location, and nothing is created', () => {
    const home = scratch()
    const r = run(['--zip', setup().zip, '--dest', join(home, 'Applications'), '--builds-dir', join(home, 'builds'), '--no-launch'], {
      HOME: home,
      DEPLOY_SKIP_GATEKEEPER: '',
      DEPLOY_TEAM_ID: '',
      DEPLOY_ARCH: 'x86_64'
    })
    expect(r.status).toBe(2)
    expect(out(r)).toContain('test switches are not allowed for a real install (DEPLOY_TEAM_ID / DEPLOY_SKIP_GATEKEEPER / DEPLOY_ARCH with --dest')
    expect(existsSync(join(home, 'Applications'))).toBe(false)
    expect(existsSync(join(home, 'builds'))).toBe(false)
  })

  it('never kills, never rm -rf on an install, never touches /Applications by default in tests', () => {
    const text = readFileSync(SCRIPT, 'utf8')
    expect(text).not.toMatch(/(^|[\s;&|(])(kill|pkill|killall)\s/m)
    expect(text).not.toMatch(/rm\s+-[a-z]*r[a-z]*f?\s+["$]*(TARGET|DEST|STAGE)/)
    expect(text).toContain('DOZER_SESSION')
    expect(text).toContain('92A2K3Q7NH')
  })
})
