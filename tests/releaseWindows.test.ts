import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkTag, judgeVersion, powershellFile, probeCommand, recycleStale, shaLine, tarCreateArgs, versionProbeScript, windowsZipName } from '../scripts/lib/windowsRelease.mjs'

// Slice 118a: the Windows release zip. Pure helpers and workflow text (they pass on a Windows host too), plus a real run on Windows.
const root = resolve(__dirname, '..')
const release = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8')
const script = resolve(root, 'scripts/package-windows-release.mjs')

/** The text of one job: from its key to the next job key (or the end). */
const job = (name: string): string => {
  const start = release.indexOf(`\n  ${name}:`)
  expect(start, name).toBeGreaterThan(-1)
  const rest = release.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

describe('windowsRelease helpers', () => {
  it('names the zip, writes the sha line and checks the tag', () => {
    expect(windowsZipName('0.19.0')).toBe('waldo.Claunes.Agents-0.19.0-win.zip')
    const hex = 'ab'.repeat(32)
    expect(shaLine(hex, 'waldo.Claunes.Agents-0.19.0-win.zip')).toBe(`${hex}  waldo.Claunes.Agents-0.19.0-win.zip\n`)
    expect(checkTag('v0.19.0', '0.19.0')).toBe(true)
    expect(checkTag('v0.19.1', '0.19.0')).toBe(false)
    expect(checkTag('0.19.0', '0.19.0')).toBe(false)
    expect(checkTag('v1&x', '1&x')).toBe(false)
    expect(checkTag('v1.0.0 | calc', '1.0.0 | calc')).toBe(false)
  })

  it('builds the tar arguments', () => {
    expect(tarCreateArgs('C:\\o\\x.zip', 'C:\\o\\stage')).toEqual(['-a', '-c', '-f', 'C:\\o\\x.zip', '-C', 'C:\\o\\stage', 'Claunes Agents'])
  })

  it('judges the version by ProductVersion, else FileVersion', () => {
    expect(judgeVersion({ ProductVersion: '0.19.0' }, '0.19.0')).toBe(true)
    expect(judgeVersion({ FileVersion: '0.19.0' }, '0.19.0')).toBe(true)
    expect(judgeVersion({ ProductVersion: '1.0.0', FileVersion: '0.19.0' }, '0.19.0')).toBe(true)
    expect(judgeVersion({}, '0.19.0')).toBe(false)
    expect(judgeVersion({ ProductVersion: '0.19.1', FileVersion: '0.19.2' }, '0.19.0')).toBe(false)
  })

  it('doubles every quote of the path in the probe and uses -LiteralPath', () => {
    const s = versionProbeScript("C:\\a'b\u2019c\u2018d\u201ae\u201bf\\x.exe")
    expect(s).toContain("C:\\a''b\u2019\u2019c\u2018\u2018d\u201a\u201ae\u201b\u201bf\\x.exe")
    expect(s).toContain('-LiteralPath')
    expect(s).toContain('VersionInfo')
    expect(s).toContain('ConvertTo-Json -Compress')
  })
})

describe('probe command and stale folders', () => {
  it('runs powershell.exe by absolute path, as recycleCommand does', () => {
    expect(powershellFile({ SystemRoot: 'C:\\Windows' })).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    const c = probeCommand('C:\\a\\x.exe', { SystemRoot: 'D:\\W' })
    expect(c.file).toBe('D:\\W\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(c.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command'])
  })

  it('reports a stale folder that survives the recycle, and none when they all go', () => {
    const present = new Set(['s', 'c'])
    expect(recycleStale(['s', 'c'], (p) => { if (p === 's') present.delete(p) }, (p) => present.has(p))).toEqual(['c'])
    expect(recycleStale(['s', 'c'], (p) => present.delete(p), (p) => present.has(p))).toEqual([])
    expect(recycleStale(['x'], () => { throw new Error('not called') }, () => false)).toEqual([])
  })
})

describe('release.yml windows job', () => {
  const t = job('windows')

  it('needs publish, runs on the self-hosted Windows runner for at most 45 minutes', () => {
    expect(t).toContain('needs: publish\n')
    expect(t).toContain('runs-on: [self-hosted, Windows, X64]')
    expect(t).toContain('timeout-minutes: 45')
    expect(t).toContain('contents: write')
    expect(t).toContain('shell: cmd')
  })

  it('is needed by no other job', () => {
    for (const n of ['build-arm64', 'build-x64', 'sign-x64', 'publish', 'publish-x64']) {
      const needs = job(n).split('\n').filter((l) => /^\s+needs:/.test(l))
      for (const l of needs) expect(l, n).not.toMatch(/\bwindows\b/)
    }
  })

  it('holds no secret and no var', () => {
    expect(t).not.toContain('secrets.')
    expect(t).not.toContain('vars.')
  })

  it('uploads exactly the zip and its sha with --clobber', () => {
    const lines = t.split('\n').filter((l) => l.includes('gh release upload'))
    expect(lines).toHaveLength(1)
    const line = lines[0] ?? ''
    expect(line).toContain('gh release upload "%TAG%" ')
    expect(line).toContain('dist-windows\\waldo.Claunes.Agents-%VERSION%-win.zip ')
    expect(line).toContain('dist-windows\\waldo.Claunes.Agents-%VERSION%-win.zip.sha256 ')
    expect(line).toContain('--clobber')
    expect(line.match(/dist-windows/g)).toHaveLength(2)
  })

  it('runs gh --version, the install and the packaging script in order', () => {
    const order = ['gh --version', 'node scripts/install-windows.mjs', 'node scripts/package-windows-release.mjs "%TAG%"', 'gh release upload'].map((s) => t.indexOf(s))
    for (const i of order) expect(i).toBeGreaterThan(-1)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('passes the token only in the upload step env', () => {
    expect(t.match(/GH_TOKEN/g)).toHaveLength(1)
    expect(t).toContain('GH_TOKEN: ${{ github.token }}')
    expect(t).toContain('GH_REPO: ${{ github.repository }}')
    expect(t.indexOf('GH_TOKEN')).toBeGreaterThan(t.indexOf('package-windows-release.mjs'))
  })

  it('pins every action by a 40-hex SHA', () => {
    const uses = t.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l))
    expect(uses.length).toBeGreaterThan(0)
    for (const l of uses) expect(l).toMatch(/@[0-9a-f]{40} # v/)
  })

  it('leaves the triggers alone (tags and workflow_dispatch only)', () => {
    const on = release.slice(release.indexOf('\non:'), release.indexOf('\nconcurrency:'))
    expect(on).toContain('push:')
    expect(on).toContain('workflow_dispatch:')
    expect(on).not.toContain('pull_request')
  })
})

describe('scripts/package-windows-release.mjs', () => {
  it.skipIf(process.platform === 'win32')('refuses to run off Windows with exit 2', () => {
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr + r.stdout).toContain('package-windows-release: Windows only')
  })

  describe.skipIf(process.platform !== 'win32')('on Windows', () => {
    it('makes the zip and the sha from a folder', () => {
      const dir = mkdtempSync(join(tmpdir(), 'claunes-rel-'))
      try {
        const src = join(dir, 'win-unpacked')
        mkdirSync(src)
        copyFileSync(process.execPath, join(src, 'Claunes Agents.exe'))
        // The copied exe is whatever runs the tests (node, or Electron as node): its own ProductVersion comes from the same probe the script uses.
        const probe = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(join(src, 'Claunes Agents.exe'))], { encoding: 'utf8' })
        const version = (JSON.parse(probe.stdout) as { ProductVersion: string }).ProductVersion
        const out = join(dir, 'out')
        const r = spawnSync(process.execPath, [script, '--from', src, '--out', out], {
          encoding: 'utf8',
          env: { ...process.env, CLAUNES_RELEASE_TEST_VERSION: version }
        })
        expect(r.status, r.stdout + r.stderr).toBe(0)
        const zip = join(out, `waldo.Claunes.Agents-${version}-win.zip`)
        expect(existsSync(zip)).toBe(true)
        const hex = createHash('sha256').update(readFileSync(zip)).digest('hex')
        expect(readFileSync(`${zip}.sha256`, 'utf8')).toBe(shaLine(hex, `waldo.Claunes.Agents-${version}-win.zip`))
        expect(r.stdout).toContain(`VERSION=${version}`)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }, 120_000)
  })
})
