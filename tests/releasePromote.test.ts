import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Slice 229 (decisions 2609, 2616, 2617): every release is a pre-release until the downloaded asset was verified, then promoted.
// The workflow is read as text (the `yaml` package is not a dependency); the script runs with a fake `gh`, never the real one.
const root = resolve(__dirname, '..')
const release = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n')
const script = resolve(root, 'scripts/verify-release-asset.sh')

/** The text of one job: from its key to the next job key (or the end), comment lines dropped. */
const job = (name: string): string => {
  const start = release.indexOf(`\n  ${name}:`)
  expect(start, `job ${name}`).toBeGreaterThan(-1)
  const rest = release.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/)
  return (next < 0 ? rest : rest.slice(0, next + 1)).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
}
const needs = (name: string): string[] => {
  const line = /^ {4}needs: *(.+)$/m.exec(job(name))?.[1] ?? ''
  return line.replace(/[[\]]/g, '').split(',').map((s) => s.trim()).filter(Boolean)
}

describe('release.yml pre-release, verify, promote (slice 229)', () => {
  it('publish creates the release as a pre-release', () => {
    const create = job('publish').split('\n').filter((l) => l.includes('gh release create'))
    expect(create).toHaveLength(1)
    expect(create[0]).toContain('--prerelease')
  })

  it('verify runs after publish without an environment or a secret', () => {
    const v = job('verify')
    expect(needs('verify')).toEqual(['publish'])
    expect(v).not.toMatch(/^\s+environment:/m)
    expect(v).not.toContain('secrets.')
    expect(v).toContain('runs-on: macos-26\n')
    expect(v).toContain('timeout-minutes: 45')
    expect(v).toContain('contents: read')
    expect(v).not.toContain('contents: write')
    expect(v).toContain('scripts/verify-release-asset.sh "$TAG"')
  })

  it('promote waits for verify and windows and makes the release latest', () => {
    expect(needs('promote').sort()).toEqual(['verify', 'windows'])
    const p = job('promote')
    expect(p).toContain('gh release edit "$TAG" --prerelease=false --latest')
    expect(p).toContain('contents: write')
    expect(p).toContain('GH_TOKEN: ${{ github.token }}')
    expect(p).not.toContain('secrets.')
    // A condition such as always() would promote a release whose verify failed.
    expect(p).not.toMatch(/^\s+if:/m)
    expect(job('verify')).not.toContain('continue-on-error')
    expect(job('windows')).not.toContain('continue-on-error')
  })
})

// A zsh script that checks a macOS bundle; not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/verify-release-asset.sh', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  /** A scratch folder with a fake `gh` first on the PATH; it logs its arguments and runs `body` with $dir as the download folder. */
  function run(args: string[], body = 'exit 1') {
    const dir = mkdtempSync(join(tmpdir(), 'dozer-verify-'))
    dirs.push(dir)
    const log = join(dir, 'gh.log')
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho "$@" >> '${log}'\nwhile [ $# -gt 0 ]; do [ "$1" = -D ] && dir=$2; shift; done\n${body}\n`)
    chmodSync(join(dir, 'gh'), 0o755)
    const r = spawnSync('zsh', ['-f', script, ...args], {
      encoding: 'utf8',
      env: { PATH: `${dir}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: dir, TMPDIR: dir, ZDOTDIR: dir }
    })
    return { status: r.status, out: r.stdout + r.stderr, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' }
  }

  it('exits 2 without an argument, and on a tag that is not vX.Y.Z, without calling gh', () => {
    for (const args of [[], ['1.2.0'], ['v1.2'], ['v1.2.0/../x'], ['v1.2.0', 'extra']]) {
      const r = run(args)
      expect(r.status, args.join(' ')).toBe(2)
      expect(r.out).toContain('usage: scripts/verify-release-asset.sh <tag>')
      expect(r.calls).toBe('')
    }
  })

  it('downloads exactly the arm64 zip and its sha, and reports a failed download', () => {
    const r = run(['v9.8.7'])
    expect(r.status).toBe(1)
    expect(r.out).toContain('verify-release-asset: download failed')
    expect(r.calls).toContain('release download v9.8.7 -R waldo1001/waldo.Dozer -p waldo.Dozer-9.8.7.zip -p waldo.Dozer-9.8.7.zip.sha256 -D ')
  })

  it('stops at a sha256 that does not match the zip', () => {
    const r = run(['v9.8.7'], `echo zip > "$dir/waldo.Dozer-9.8.7.zip"\necho '${'0'.repeat(64)}  waldo.Dozer-9.8.7.zip' > "$dir/waldo.Dozer-9.8.7.zip.sha256"`)
    expect(r.status).toBe(1)
    expect(r.out).toContain('verify-release-asset: sha256 failed')
    expect(r.out).not.toContain('unzip failed')
  })

  it('reports a zip that cannot be unpacked', () => {
    const r = run(['v9.8.7'], `cd "$dir"; echo zip > waldo.Dozer-9.8.7.zip\nshasum -a 256 waldo.Dozer-9.8.7.zip > waldo.Dozer-9.8.7.zip.sha256`)
    expect(r.status).toBe(1)
    expect(r.out).toContain('verify-release-asset: unzip failed')
  })
})
