import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decisions 81 and 83: the invariants that protect the running app and the secrets, read from the workflow text
// (the `yaml` package is not a dependency).
const root = resolve(__dirname, '..')
const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')
const release = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8')
const code = (text: string): string => text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

describe('ci.yml', () => {
  it('never builds into dist/ and never runs a release', () => {
    expect(code(ci)).not.toContain('npm run app')
    expect(code(ci)).not.toContain('scripts/release.sh')
  })

  it('packages ad hoc, smoke-launches the fake SDK on that bundle and keeps an artifact', () => {
    for (const s of ['build-app-copy.sh --adhoc', 'SMOKE_APP=', 'CLAUNES_FAKE_SDK=1', 'upload-artifact', 'retention-days: 14']) expect(ci).toContain(s)
  })

  it('asserts the test-copy banner and the fake SDK badge', () => {
    expect(ci).toContain('Test copy — not your real app')
    expect(ci).toContain('Fake SDK')
  })

  it('checks the bundle', () => {
    for (const s of ['plutil -lint', 'codesign --verify --deep --strict', 'CFBundleShortVersionString', '--version']) expect(ci).toContain(s)
  })

  it('builds a matrix over the self-hosted arm64 and Intel runners, checks the arch and names artifacts by arch', () => {
    for (const s of ['[self-hosted, claunes]', '[self-hosted, claunes-x64]', 'matrix.runner', 'claude-agent-sdk-darwin-${{ matrix.arch }}', 'scripts/check-bundle-arch.sh', 'unsigned-${{ matrix.arch }}']) expect(ci).toContain(s)
  })

  it('uses no GitHub-hosted macOS runner in either workflow', () => {
    expect(code(ci)).not.toContain('macos-15')
    expect(code(release)).not.toContain('macos-15')
  })

  it('can be dispatched, cancels superseded runs and has read-only permissions', () => {
    expect(ci).toContain('workflow_dispatch')
    expect(ci).toMatch(/concurrency:\s*\n\s+group: ci-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: true/)
    expect(ci).toMatch(/permissions:\s*\n\s+contents: read/)
  })
})

describe('workflow and script hygiene', () => {
  it('pins every action to a commit SHA with the version in a comment', () => {
    for (const [name, text] of [['ci.yml', ci], ['release.yml', release]] as const) {
      const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l))
      expect(uses.length, name).toBeGreaterThan(0)
      for (const l of uses) expect(l, `${name}: ${l}`).toMatch(/@[0-9a-f]{40} # v/)
    }
  })

  it.each(['release.sh', 'build-app-copy.sh'])('%s never lets electron-builder publish', (file) => {
    const text = readFileSync(resolve(root, 'scripts', file), 'utf8')
    const calls = code(text).split('\n').filter((l) => /npx electron-builder\b/.test(l))
    expect(calls.length).toBeGreaterThan(0)
    for (const l of calls) expect(l).toContain('--publish never')
  })
})

describe('release.yml', () => {
  it('can be re-run for an existing tag', () => {
    for (const s of ['--clobber', 'workflow_dispatch', 'TAG: ${{ inputs.tag || github.ref_name }}', 'ref: ${{ env.TAG }}']) expect(release).toContain(s)
  })

  it('refuses a tag that does not match VERSION, and removes its keychain', () => {
    expect(release).toContain('Check tag matches VERSION')
    expect(release).toContain('delete-keychain')
  })

  /** The text of one job: from its key to the next job key (or the end). */
  const job = (name: string): string => {
    const start = release.indexOf(`\n  ${name}:`)
    expect(start, name).toBeGreaterThan(-1)
    const rest = release.slice(start + 1)
    const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/)
    return next < 0 ? rest : rest.slice(0, next + 1)
  }

  it('has the four jobs on the right runners', () => {
    for (const n of ['build-arm64', 'build-x64', 'sign-x64', 'publish']) expect(release).toContain(`\n  ${n}:`)
    expect(job('build-arm64')).toContain('runs-on: [self-hosted, claunes]')
    expect(job('build-x64')).toContain('runs-on: [self-hosted, claunes-x64]')
    expect(job('sign-x64')).toContain('runs-on: [self-hosted, claunes]')
    expect(job('publish')).toContain('runs-on: [self-hosted, claunes]')
  })

  it('build-x64 gets no secret and no keychain, builds ad hoc and uploads one unsigned zip', () => {
    const t = job('build-x64')
    expect(t).not.toContain('secrets.')
    expect(t).not.toContain('security ')
    for (const s of ['build-app-copy.sh --adhoc', 'check-bundle-arch.sh', 'x86_64', 'ditto -c -k --keepParent', 'unsigned-x64']) expect(t).toContain(s)
  })

  it('sign-x64 signs the downloaded app on the signing runner; publish waits for both and lists four files', () => {
    const t = job('sign-x64')
    expect(t).toContain('needs: build-x64')
    for (const s of ['ditto -x -k', '--prepackaged', '-intel.zip', 'Clean up keychain', 'download-artifact']) expect(t).toContain(s)
    const p = job('publish')
    expect(p).toContain('needs: [build-arm64, sign-x64]')
    for (const s of ['dist/waldo.Claunes.Agents-$VERSION.zip"', 'dist/waldo.Claunes.Agents-$VERSION.zip.sha256"', '-intel.zip"', '-intel.zip.sha256"']) expect(p).toContain(s)
  })

  it('never echoes a secret', () => {
    const echoes = release.split('\n').filter((l) => /\becho\b/.test(l) && /secrets\./.test(l))
    expect(echoes).toEqual([])
    // A secret reaches a step only through env:, never inline in a run: script.
    const inline = release.split('\n').filter((l) => /^\s+(run:|-\s+run:)/.test(l) && /secrets\./.test(l))
    expect(inline).toEqual([])
  })
})

describe('release.sh', () => {
  it('picks the bundle folder and zip name by arch', () => {
    const text = readFileSync(resolve(root, 'scripts/release.sh'), 'utf8')
    for (const s of ['node -p process.arch', 'dist/mac/', '-intel.zip', 'unsupported arch']) expect(text).toContain(s)
  })

  it('can sign a prepackaged app', () => {
    const text = readFileSync(resolve(root, 'scripts/release.sh'), 'utf8')
    for (const s of ['--prepackaged', 'lipo -archs', 'scripts/sign-app.mjs']) expect(text).toContain(s)
  })
})
