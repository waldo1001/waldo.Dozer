import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decisions 81 and 83: the invariants that protect the running app and the secrets, read from the workflow text
// (the `yaml` package is not a dependency).
const root = resolve(__dirname, '..')
const ciYml = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')
const ciX64Yml = readFileSync(resolve(root, '.github/workflows/ci-x64.yml'), 'utf8')
const winYml = readFileSync(resolve(root, '.github/workflows/ci-windows.yml'), 'utf8')
// Slice 86b (P13): the build steps moved into the composite action, so the string checks read both files.
const action = readFileSync(resolve(root, '.github/actions/ci-checks/action.yml'), 'utf8')
const bump = readFileSync(resolve(root, '.github/workflows/agents-bump.yml'), 'utf8')
const ci = `${ciYml}\n${action}`
// ci-x64.yml runs the same composite action with `arch: x64` (the arch picks the packages inside it).
const ciX64 = `${ciX64Yml}\n${action}`
const release = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8')
const releaseScript = readFileSync(resolve(root, 'scripts/release.sh'), 'utf8')
const code = (text: string): string => text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

describe('ci.yml', () => {
  it('never builds into dist/ and never runs a release', () => {
    expect(code(ci)).not.toContain('npm run app')
    expect(code(ci)).not.toContain('scripts/release.sh')
  })

  it('packages ad hoc and smoke-launches the fake SDK on that bundle', () => {
    for (const s of ['build-app-copy.sh --adhoc', 'SMOKE_APP=', 'DOZER_FAKE_SDK=1']) expect(ci).toContain(s)
  })

  it('keeps no artifact (decision 494)', () => {
    expect(code(ci)).not.toContain('upload-artifact')
  })

  it('asserts the test-copy banner and the fake SDK badge', () => {
    expect(ci).toContain('Test copy — not your real app')
    expect(ci).toContain('Fake SDK')
  })

  it('checks the bundle', () => {
    for (const s of ['plutil -lint', 'codesign --verify --deep --strict', 'CFBundleShortVersionString', '--version']) expect(ci).toContain(s)
  })

  it('runs on the arm64 runner only, and checks the arch (decision 549: x64 lives in ci-x64.yml)', () => {
    for (const s of ['runs-on: [self-hosted, claunes]', 'default: arm64', 'claude-agent-sdk-darwin-$ARCH', 'x64) TRIPLE=x86_64-apple-darwin; MACHO=x86_64', 'arm64) TRIPLE=aarch64-apple-darwin; MACHO=arm64', 'scripts/check-bundle-arch.sh "$APP" "$MACHO"']) expect(ci).toContain(s) // old name: the runner labels stay (slice 191 reworks the runners)
    expect(code(ciYml)).not.toContain('arch: x64')
    expect(code(ci)).not.toContain('claunes-x64') // old name: the runner labels stay (slice 191 reworks the runners)
    expect(code(ci)).not.toContain('matrix')
  })

  it('has the optional x64 CI as its own workflow on the Intel runner (decision 549)', () => {
    expect(ciX64).toContain('name: CI x64\n')
    for (const s of ['runs-on: [self-hosted, claunes-x64]', 'uses: ./.github/actions/ci-checks', 'arch: x64', 'group: ci-x64-']) expect(ciX64Yml).toContain(s) // old name: the runner labels stay (slice 191 reworks the runners)
    expect(code(ciX64Yml)).not.toContain('npm run typecheck')
    expect(code(ciX64Yml)).not.toContain('secrets.')
  })

  it('uses no GitHub-hosted macOS runner in either workflow', () => {
    expect(code(ci)).not.toContain('macos-15')
    expect(code(release)).not.toContain('macos-15')
  })

  it('runs the bundled Codex on a fresh CODEX_HOME, here, in ci-x64 and in the release script (slice 65, decision 1404)', () => {
    // One action serves both arches: the package and the target triple come from the arch input.
    expect(action).toContain('codex-darwin-$ARCH/vendor/$TRIPLE/bin/codex')
    // The release script serves both arches (it signs the x64 app on the arm64 Mac): the path is built from the arch table.
    expect(releaseScript).toContain('@openai/$CODEX_PKG/vendor/$CODEX_TARGET/bin/codex')
    for (const s of ['codex-darwin-arm64 CODEX_TARGET=aarch64-apple-darwin', 'codex-darwin-x64 CODEX_TARGET=x86_64-apple-darwin']) expect(releaseScript).toContain(s)
    for (const text of [ci, ciX64, releaseScript]) expect(text).toContain('CODEX_HOME=$(mktemp -d)')
  })

  it('checks the bundled Copilot runtime over the protocol and its licence, here, in ci-x64 and in the release script (slice 69, decision 1404)', () => {
    expect(action).toContain('copilot-sdk-darwin-$ARCH/prebuilds/darwin-$ARCH/copilot-runtime')
    expect(releaseScript).toContain('@github/$COPILOT_PKG/prebuilds/$COPILOT_DIR/copilot-runtime')
    for (const s of ['copilot-sdk-darwin-arm64 COPILOT_DIR=darwin-arm64', 'copilot-sdk-darwin-x64 COPILOT_DIR=darwin-x64']) expect(releaseScript).toContain(s)
    for (const text of [ci, ciX64, releaseScript]) expect(text).toContain('scripts/check-copilot-runtime.mjs')
    for (const text of [ci, ciX64, releaseScript]) expect(text).toContain('GitHub-Copilot-LICENSE.md')
  })

  it('takes the wanted Codex version from package.json in the release script, and skips starting x64 binaries only without Rosetta', () => {
    // The signing Mac installs only its own arch's optional packages, so node_modules cannot name the version of the other arch.
    expect(releaseScript).toContain("require('./package.json').optionalDependencies['@openai/$CODEX_PKG']")
    expect(releaseScript).not.toContain('./node_modules/@openai/')
    expect(releaseScript).toContain('arch -x86_64 /usr/bin/true')
    expect(releaseScript).toContain('skipped starting the bundled Codex and Copilot')
  })

  it('can be dispatched, cancels superseded runs and has read-only permissions', () => {
    expect(ciYml).toContain('workflow_dispatch')
    expect(ciYml).toMatch(/concurrency:\s*\n\s+group: ci-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: true/)
    expect(ciYml).toMatch(/permissions:\s*\n\s+contents: read/)
  })

  it('runs its checks through the composite action, which records the seven steps in order (slice 86b)', () => {
    expect(ciYml).toContain('uses: ./.github/actions/ci-checks')
    expect(ciYml).not.toContain('npm run typecheck')
    const keys = [...action.matchAll(/echo "([a-z ]+)" >> "\$RUNNER_TEMP\/ci-checks\.done"/g)].map((m) => m[1])
    expect(keys).toEqual(['npm ci', 'typecheck', 'test', 'build', 'package', 'bundle check', 'smoke'])
  })
})

describe('the windows workflow (slice 113, P7, P9; decision 1402)', () => {
  it('is its own workflow, so the CI run that release and dev-loop wait on never contains a Windows job', () => {
    expect(ciYml).not.toContain('\n  windows:')
    expect(code(ciYml)).not.toContain('Windows')
    expect(winYml).toContain('name: CI Windows')
    expect(winYml).not.toMatch(/^name: CI$/m)
  })

  it('is report only, on the self-hosted Windows runner (the Actions budget ran out, decision 1404), and runs the Windows script', () => {
    expect(winYml).toContain('runs-on: [self-hosted, Windows, X64]')
    expect(winYml).toContain('continue-on-error: true')
    expect(winYml).toContain('run: node scripts/ci-windows.mjs')
  })

  it('cancels superseded runs, so runs queued while the runner is offline do not pile up, and has read-only permissions', () => {
    expect(winYml).toMatch(/concurrency:\s*\n\s+group: ci-windows-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: true/)
    expect(winYml).toMatch(/permissions:\s*\n\s+contents: read/)
    expect(winYml).not.toContain('secrets.')
  })

  it('leaves the Mac build job on the self-hosted runner', () => {
    expect(ciYml).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
  })

  it('names the Mac job ci-mac, a check name no other workflow uses (the main ruleset requires it, decision 2071)', () => {
    expect(ciYml).toMatch(/^jobs:\n(?:  #.*\n)*  ci-mac:\n/m)
    for (const file of ['ci-x64.yml', 'ci-windows.yml', 'release.yml', 'agents-bump.yml']) {
      expect(readFileSync(resolve(root, `.github/workflows/${file}`), 'utf8'), file).not.toMatch(/^  ci-mac:$/m)
    }
  })
})

describe('workflow and script hygiene', () => {
  it('pins every action to a commit SHA with the version in a comment', () => {
    for (const [name, text] of [['ci.yml', ciYml], ['ci-x64.yml', ciX64], ['ci-windows.yml', winYml], ['release.yml', release], ['agents-bump.yml', bump], ['ci-checks/action.yml', action]] as const) {
      const uses = text.split('\n').filter((l) => /^\s*(-\s+)?uses:/.test(l))
      // The composite action runs only shell steps, so it may have no `uses:` at all; if it ever gets one, it is pinned too.
      if (!name.includes('action')) expect(uses.length, name).toBeGreaterThan(0)
      // A local composite action (./.github/actions/...) lives in this repo and has no SHA.
      for (const l of uses.filter((u) => !/uses:\s*\.\//.test(u))) expect(l, `${name}: ${l}`).toMatch(/@[0-9a-f]{40} # v/)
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

  it('has one signed Mac job, publish, on the Mac Mini; windows, intel and sign-intel follow it (decisions 1415, 1416, 1566, slice 136)', () => {
    expect(release).toContain('\n  windows:')
    expect(job('windows')).toContain('runs-on: [self-hosted, Windows, X64]')
    expect(job('windows')).toContain('needs: publish\n')
    expect(job('publish')).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
    expect(job('sign-intel')).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
    for (const n of ['build-arm64', 'build-x64', 'sign-x64', 'publish-x64']) expect(release).not.toContain(`\n  ${n}:`)
  })

  it('has the optional intel job only after publish, unsigned (decisions 1566, slice 136)', () => {
    const intel = job('intel')
    expect(intel).toContain('needs: publish\n')
    expect(intel).toContain('runs-on: [self-hosted, claunes-x64]') // old name: the runner labels stay (slice 191 reworks the runners)
    expect(intel).toContain('scripts/build-app-copy.sh --adhoc')
    expect(intel).toContain('check-bundle-arch.sh "$APP" x86_64')
    expect(intel).toContain('-intel-unsigned.zip')
    expect(intel).not.toContain('secrets.')
    // The Intel runner is named only in the intel job, and only sign-intel needs it: the arm64 release never depends on the Intel Mac.
    expect(code(release.replace(intel, ''))).not.toContain('claunes-x64') // old name: the runner labels stay (slice 191 reworks the runners)
  })

  it('moves nothing through Actions artifacts (decisions 494, 1416)', () => {
    expect(code(release)).not.toContain('upload-artifact')
    expect(code(release)).not.toContain('download-artifact')
  })

  it('publish builds, signs, verifies and publishes the arm64 zip in one job, then removes its keychain (decision 1416)', () => {
    const p = job('publish')
    expect(p).not.toMatch(/^\s+needs:/m)
    expect(p).toContain('contents: write')
    for (const s of ['scripts/release.sh "$IDENTITY"', 'stapler validate', 'check-bundle-arch.sh "$APP" arm64', 'gh release create "$TAG"', '--verify-tag', '--clobber']) expect(p).toContain(s)
    for (const s of ['dist/waldo.Dozer-$VERSION.zip"', 'dist/waldo.Dozer-$VERSION.zip.sha256"']) expect(p).toContain(s)
    expect(p).not.toContain('-intel')
    const at = (s: string): number => p.indexOf(s)
    expect(at('name: Verify')).toBeGreaterThan(-1)
    expect(at('name: Verify')).toBeLessThan(at('name: Publish GitHub Release'))
    expect(at('name: Publish GitHub Release')).toBeLessThan(at('name: Clean up keychain'))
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
