import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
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

// Slice 191 (decision 2183): each of the three CI workflows has a first job `pick` that chooses our own runner or GitHub's.
// Decision 2225: only an explicit `own` from `pick` picks our runner; any other output (empty after a failed pick, `hosted`, anything) gets the hosted label.
const ownOrHosted = (own: string, hosted: string): string => `runs-on: \${{ needs.pick.outputs.runner == 'own' && fromJSON('${own}') || '${hosted}' }}`
const RUNS_ON = {
  ci: ownOrHosted('["self-hosted","claunes"]', 'macos-26'),
  x64: ownOrHosted('["self-hosted","claunes-x64"]', 'macos-26-intel'),
  windows: ownOrHosted('["self-hosted","Windows","X64"]', 'windows-2025'),
}
const groupOf = (name: string): string => `${name}-\${{ github.ref }}\${{ inputs.runner == 'hosted' && '-hosted' || '' }}`
const GROUP = { ci: groupOf('ci'), x64: groupOf('ci-x64'), windows: groupOf('ci-windows') }
const FORK_LINE = "FORK: ${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository }}"
const GH_TOKEN_LINE = 'GH_TOKEN: ${{ secrets.RUNNER_STATUS_TOKEN }}'
// The `run:` script of `pick`, the same text in all three files (slice 191, rule 1).
const PICK_RUN = [
  'r=own',
  'if [ "$WANT" = hosted ]; then r=hosted',
  'elif [ "$PRIVATE" != true ] && [ "$FORK" = true ]; then r=hosted',
  'elif [ "$PRIVATE" != true ] && [ "$WANT" = auto ]; then',
  '  n=$(gh api "repos/$GITHUB_REPOSITORY/actions/runners" --jq "[.runners[] | select(.status == \\"online\\") | select(any(.labels[]; .name == \\"$LABEL\\"))] | length" 2>/dev/null || echo 0)',
  '  [ "${n:-0}" -gt 0 ] || r=hosted',
  '  echo "online runners with label $LABEL: ${n:-0}"',
  'fi',
  'echo "runner=$r" >> "$GITHUB_OUTPUT"',
  'echo "runner: $r"',
].join('\n')
const WORKFLOWS = [
  { file: 'ci.yml', text: ciYml, label: 'claunes', job: 'ci-mac', runsOn: RUNS_ON.ci, group: GROUP.ci, own: '["self-hosted","claunes"]', hosted: 'macos-26', byDefault: 'auto' },
  { file: 'ci-x64.yml', text: ciX64Yml, label: 'claunes-x64', job: 'build', runsOn: RUNS_ON.x64, group: GROUP.x64, own: '["self-hosted","claunes-x64"]', hosted: 'macos-26-intel', byDefault: 'hosted' },
  { file: 'ci-windows.yml', text: winYml, label: 'Windows', job: 'windows', runsOn: RUNS_ON.windows, group: GROUP.windows, own: '["self-hosted","Windows","X64"]', hosted: 'windows-2025', byDefault: 'hosted' },
]
/** The text of one job of a workflow file: from its key to the next job key (or the end). */
const jobText = (text: string, name: string): string => {
  const start = text.indexOf(`\n  ${name}:\n`)
  expect(start, name).toBeGreaterThan(-1)
  const rest = text.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}
/** The `run: |` script of `pick`, unindented. */
const pickRun = (text: string): string => {
  const pick = jobText(text, 'pick')
  const at = pick.indexOf('\n        run: |\n')
  expect(at, 'run block of pick').toBeGreaterThan(-1)
  const lines = pick.slice(at + '\n        run: |\n'.length).split('\n')
  // The script ends at the first line that is not indented as its body (a comment or key of the next job is not part of it).
  const end = lines.findIndex((l) => l.trim() !== '' && !l.startsWith(' '.repeat(10)))
  return (end < 0 ? lines : lines.slice(0, end)).map((l) => l.replace(/^ {10}/, '')).join('\n').trimEnd()
}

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
    for (const s of [RUNS_ON.ci, 'default: arm64', 'claude-agent-sdk-darwin-$ARCH', 'x64) TRIPLE=x86_64-apple-darwin; MACHO=x86_64', 'arm64) TRIPLE=aarch64-apple-darwin; MACHO=arm64', 'scripts/check-bundle-arch.sh "$APP" "$MACHO"']) expect(ci).toContain(s)
    expect(code(ciYml)).not.toContain('arch: x64')
    expect(code(ci)).not.toContain('claunes-x64')
    expect(code(ci)).not.toContain('matrix')
  })

  it('has the optional x64 CI as its own workflow on an Intel Mac (decision 549)', () => {
    expect(ciX64).toContain('name: CI x64\n')
    for (const s of [RUNS_ON.x64, 'uses: ./.github/actions/ci-checks', 'arch: x64', 'group: ci-x64-']) expect(ciX64Yml).toContain(s)
    expect(code(ciX64Yml)).not.toContain('npm run typecheck')
    expect(ciX64Yml).toContain('gunter-mac-intel') // the runner's name since slice 190
    expect(ciX64Yml).not.toContain('gunter-intel-claunes')
  })

  it('skips only the test step on x64; ci.yml and the agent bump still run the suite (decision 2484)', () => {
    expect(action).toMatch(/inputs:\s*\n(?:\s+.*\n)*?\s+skip-tests:\s*\n(?:\s+.*\n)*?\s+default: 'false'/)
    expect(action).toMatch(/- name: test\s*\n\s+if: \$\{\{ inputs\.skip-tests != 'true' \}\}\s*\n/)
    // Only the test step is conditional: npm ci, typecheck, build, package, bundle check and smoke always run.
    expect(action.match(/inputs\.skip-tests/g)).toHaveLength(1)
    expect(code(ciX64Yml)).toMatch(/uses: \.\/\.github\/actions\/ci-checks\s*\n\s+with:\s*\n\s+arch: x64\s*\n\s+skip-tests: 'true'/)
    expect(ciYml).not.toContain('skip-tests')
    expect(bump).not.toContain('skip-tests')
  })

  it('keeps the agent bump and every release job that signs or publishes on the Mac Mini; verify, promote, intel and windows run hosted (decisions 2183, 2247, slice 229)', () => {
    expect(code(bump)).not.toMatch(/macos-\d|windows-20\d\d|ubuntu-latest|inputs\.runner/)
    const runsOn = [...code(release).matchAll(/^    runs-on: (.*)$/gm)].map((m) => m[1])
    expect(runsOn).toEqual(['[self-hosted, claunes]', 'macos-26', 'ubuntu-latest', 'macos-26-intel', '[self-hosted, claunes]', 'windows-2025'])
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
    expect(ciYml).toContain(`group: ${GROUP.ci}\n  cancel-in-progress: true`)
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

  it('is report only, GitHub-hosted by default (decision 2247), and runs the Windows script', () => {
    expect(winYml).toContain(RUNS_ON.windows)
    expect(winYml).toContain('continue-on-error: true')
    expect(winYml).toContain('run: node scripts/ci-windows.mjs')
  })

  it('cancels superseded runs, so runs queued while the runner is offline do not pile up, and has read-only permissions', () => {
    expect(winYml).toContain(`group: ${GROUP.windows}\n  cancel-in-progress: true`)
    expect(winYml).toMatch(/permissions:\s*\n\s+contents: read/)
  })

  it('leaves the Mac build job on our own runner unless pick says hosted', () => {
    expect(ciYml).toContain(RUNS_ON.ci)
    expect(ciYml).toContain('needs: pick\n')
  })

  it('names the Mac job ci-mac, a check name no other workflow uses (the main ruleset requires it, decision 2071)', () => {
    expect(ciYml).toMatch(/^jobs:\n(?:.*\n)*?  ci-mac:\n/m)
    for (const file of ['ci-x64.yml', 'ci-windows.yml', 'release.yml', 'agents-bump.yml']) {
      expect(readFileSync(resolve(root, `.github/workflows/${file}`), 'utf8'), file).not.toMatch(/^  ci-mac:$/m)
    }
  })
})

describe('which runner a CI workflow uses (slice 191, decision 2183)', () => {
  it.each(WORKFLOWS)('$file: pick runs on ubuntu-latest, the job needs it and asks for the runner of rule 1', ({ text, runsOn }) => {
    expect(jobText(text, 'pick')).toContain('    runs-on: ubuntu-latest\n')
    expect(text).toContain('    needs: pick\n')
    expect(text).toContain(`    ${runsOn}\n`)
  })

  it.each(WORKFLOWS)('$file: exactly two lines contain runs-on:', ({ text }) => {
    expect(text.split('\n').filter((l) => l.includes('runs-on:'))).toHaveLength(2)
  })

  it.each(WORKFLOWS)('$file: pick knows a fork and its own runner label', ({ text, label }) => {
    expect(text).toContain(`          ${FORK_LINE}\n`)
    expect(text).toContain(`          LABEL: ${label}\n`)
  })

  it.each(WORKFLOWS)('$file: the run block of pick is the one of rule 1', ({ text }) => {
    expect(pickRun(text)).toBe(PICK_RUN)
  })

  it.each(WORKFLOWS)('$file: a manual start can force own or hosted, and the group keeps hosted runs apart', ({ text, group, byDefault }) => {
    expect(text).toContain('options: [auto, own, hosted]')
    // Decision 2247: only Apple Silicon (CI) defaults to our own machine; a push or a pull request has no input and takes the same default.
    expect(text).toContain(`        default: ${byDefault}\n`)
    expect(text).toContain(`          WANT: \${{ inputs.runner || '${byDefault}' }}\n`)
    expect(text).toContain(`group: ${group}\n  cancel-in-progress: true`)
  })

  it.each(WORKFLOWS)('$file: the only secret is the read-only token in the GH_TOKEN line of pick', ({ text }) => {
    const lines = code(text).split('\n').filter((l) => l.includes('secrets.'))
    expect(lines.map((l) => l.trim())).toEqual([GH_TOKEN_LINE])
    expect(jobText(text, 'pick')).toContain(`          ${GH_TOKEN_LINE}\n`)
  })

  it.each(WORKFLOWS)('$file: a failed pick is never skipped over: the real job runs after it and fails at once (decision 2225)', ({ text, job }) => {
    const j = jobText(text, job)
    expect(j).toContain('    needs: pick\n    if: ${{ !cancelled() }}\n')
    const steps = j.slice(j.indexOf('    steps:\n') + '    steps:\n'.length)
    // The first step, before checkout, stops the job unless pick succeeded.
    expect(steps.startsWith("      - name: Stop when pick did not succeed\n        if: ${{ needs.pick.result != 'success' }}\n")).toBe(true)
    const first = steps.slice(0, steps.indexOf('\n      - ', 5))
    expect(first).toContain('RESULT: ${{ needs.pick.result }}')
    expect(first).toMatch(/exit (\/b )?1\b/)
    expect(first).toContain('decision 2225')
  })

  it.each(WORKFLOWS)('$file: a runner output other than own (empty after a failed pick, hosted, anything) gets the hosted label', ({ text, own, hosted }) => {
    const line = text.split('\n').find((l) => l.includes('needs.pick.outputs.runner'))
    const m = /runs-on: \$\{\{ needs\.pick\.outputs\.runner == '([^']*)' && fromJSON\('([^']*)'\) \|\| '([^']*)' \}\}/.exec(line ?? '')
    expect(m, line).not.toBeNull()
    // The expression as GitHub evaluates `a == b && x || y`: x only when the output is exactly `own`.
    const [, wanted = '', ownLabels = '', hostedLabel = ''] = m ?? []
    const labels = (output: string | undefined): unknown => (output === wanted ? JSON.parse(ownLabels) : hostedLabel)
    expect(labels('own')).toEqual(JSON.parse(own))
    for (const out of [undefined, '', 'hosted', 'Own', 'own '] as const) expect(labels(out), String(out)).toBe(hosted)
  })

  // The script runs under bash with a fake `gh` first on PATH; POSIX file modes and /bin/sh-style scripts do not run on the Windows job.
  describe.skipIf(process.platform === 'win32').each(WORKFLOWS)('the pick script of $file', ({ text }) => {
    // The script is the one in the workflow file, so a change there that the equality test above missed still shows here.
    const script = (): string => pickRun(text)
    const run = (want: string, isPrivate: boolean, fork: boolean, gh: { count: number } | 'fails'): { runner: string; ghCalled: boolean } => {
      const dir = mkdtempSync(join(tmpdir(), 'dozer-pick-'))
      try {
        const bin = join(dir, 'bin')
        spawnSync('mkdir', ['-p', bin])
        const calls = join(dir, 'gh-calls')
        const body = gh === 'fails' ? 'exit 1' : `echo ${gh.count}`
        writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho called >> "${calls}"\n${body}\n`)
        chmodSync(join(bin, 'gh'), 0o755)
        const out = join(dir, 'output')
        writeFileSync(out, '')
        // GitHub runs a `run:` step with these flags (the default bash shell).
        const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script()], {
          env: { PATH: `${bin}:${process.env.PATH ?? ''}`, GITHUB_OUTPUT: out, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 'x', WANT: want, FORK: String(fork), PRIVATE: String(isPrivate), LABEL: 'claunes' },
          encoding: 'utf8',
        })
        expect(r.status, r.stderr).toBe(0)
        const runner = /^runner=(.*)$/m.exec(readFileSync(out, 'utf8'))?.[1] ?? ''
        let ghCalled = true
        try { readFileSync(calls) } catch { ghCalled = false }
        return { runner, ghCalled }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    it('auto, public, not a fork, one runner online: own', () => expect(run('auto', false, false, { count: 1 })).toEqual({ runner: 'own', ghCalled: true }))
    it('auto, public, no runner online: hosted', () => expect(run('auto', false, false, { count: 0 }).runner).toBe('hosted'))
    it('auto, public, the API call fails: hosted', () => expect(run('auto', false, false, 'fails').runner).toBe('hosted'))
    it('auto, public, a fork, one runner online: hosted', () => expect(run('auto', false, true, { count: 1 }).runner).toBe('hosted'))
    it('own, public, a fork: hosted (an outside PR never reaches our machines)', () => expect(run('own', false, true, { count: 1 }).runner).toBe('hosted'))
    it('own, public, not a fork: own, without asking the API', () => expect(run('own', false, false, { count: 0 })).toEqual({ runner: 'own', ghCalled: false }))
    it('auto, private, a fork: own, without calling gh', () => expect(run('auto', true, true, { count: 0 })).toEqual({ runner: 'own', ghCalled: false }))
    it('hosted, private: hosted', () => expect(run('hosted', true, false, { count: 1 }).runner).toBe('hosted'))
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
    expect(job('windows')).toContain('runs-on: windows-2025\n')
    expect(job('windows')).not.toContain('secrets.')
    expect(job('windows')).toContain('needs: publish\n')
    expect(job('publish')).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
    expect(job('sign-intel')).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
    for (const n of ['build-arm64', 'build-x64', 'sign-x64', 'publish-x64']) expect(release).not.toContain(`\n  ${n}:`)
  })

  it('has the optional intel job only after publish, unsigned (decisions 1566, slice 136)', () => {
    const intel = job('intel')
    expect(intel).toContain('needs: publish\n')
    expect(intel).toContain('runs-on: macos-26-intel\n')
    expect(intel).toContain('scripts/build-app-copy.sh --adhoc')
    expect(intel).toContain('check-bundle-arch.sh "$APP" x86_64')
    expect(intel).toContain('-intel-unsigned.zip')
    expect(intel).not.toContain('secrets.')
    // The Intel image is named only in the intel job, and only sign-intel needs it: the arm64 release never depends on it.
    expect(code(release.replace(intel, ''))).not.toContain('macos-26-intel')
    expect(code(release)).not.toContain('claunes-x64') // old name: the runner labels stay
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
