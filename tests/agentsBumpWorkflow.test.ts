import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 86b: the invariants of the weekly agent bump workflow and the composite action, read from the YAML text
// (the `yaml` package is not a dependency), like ciWorkflow.test.ts.
const root = resolve(__dirname, '..')
const bump = readFileSync(resolve(root, '.github/workflows/agents-bump.yml'), 'utf8')
const action = readFileSync(resolve(root, '.github/actions/ci-checks/action.yml'), 'utf8')
const code = (text: string): string => text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
const lines = (text: string): string[] => code(text).split('\n')
/** The text of one job: from `  <name>:` to the next job (two-space key) or the end. */
const job = (name: string): string => {
  const start = bump.indexOf(`\n  ${name}:\n`)
  const rest = bump.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z]+:\n/)
  return next === -1 ? rest : rest.slice(0, next + 1)
}
/** The steps of a job text, each from its `- ` line to the next one. */
const steps = (text: string): string[] => text.split(/\n(?=      - )/).slice(1)

/** The tripwire step of the bump job, comment lines dropped. */
const tripwire = (): string => code(steps(job('bump')).find((st) => st.includes('id: tripwire'))!)

describe('agents-bump.yml', () => {
  it('runs on a weekday schedule (Monday to Friday 05:00 UTC) and can be dispatched with a dry_run input', () => {
    expect(bump).toContain("- cron: '0 5 * * 1-5'")
    expect(bump).toContain('workflow_dispatch:')
    expect(bump).toMatch(/dry_run:\s*\n(\s+.*\n)*?\s+type: boolean\s*\n\s+default: false/)
    expect(bump).toContain('Run everything except push, PR and close')
  })

  it('has read-only top-level permissions and an agents-bump concurrency group that never cancels', () => {
    expect(bump).toMatch(/\npermissions:\s*\n\s+contents: read\s*\n/)
    expect(bump).toMatch(/concurrency:\s*\n\s+group: agents-bump\s*\n\s+cancel-in-progress: false/)
  })

  it('runs the providers one at a time and lets the others continue after a failure', () => {
    expect(bump).toContain('max-parallel: 1')
    expect(bump).toContain('fail-fast: false')
    expect(bump).toContain('matrix:')
    expect(bump).toContain('provider: ${{ fromJSON(needs.detect.outputs.providers) }}')
  })

  it('only the bump job may write, and only contents and pull requests', () => {
    expect(bump).toMatch(/permissions:\s*\n\s+contents: write\s*\n\s+pull-requests: write/)
    expect(code(bump).match(/contents: write/g)).toHaveLength(1)
  })

  it('skips the bump job when nothing is pending', () => {
    expect(bump).toContain("if: needs.detect.outputs.providers != '[]'")
  })

  it('uses the composite action with continue-on-error, so a failed check still opens a draft PR', () => {
    expect(bump).toMatch(/id: ci\s*\n\s+continue-on-error: true\s*\n\s+uses: \.\/\.github\/actions\/ci-checks/)
  })

  it('runs the probe with continue-on-error and removes its scratch folder', () => {
    expect(bump).toMatch(/id: probe\s*\n\s+continue-on-error: true/)
    expect(bump).toContain('trap')
    for (const s of ['scripts/probe-argv-secrets.ts', 'scripts/probe-codex.ts', 'scripts/probe-copilot.ts', 'out/probe/codex.cjs', 'out/probe/copilot.cjs']) {
      expect(bump).toContain(s)
    }
    expect(code(bump)).not.toMatch(/--live/)
  })

  it('guards the push with !inputs.dry_run and passes --dry-run to the PR step, which then neither creates nor closes', () => {
    const l = lines(bump)
    const push = l.findIndex((x) => x.includes('push origin'))
    expect(push).toBeGreaterThan(0)
    expect(l.slice(Math.max(0, push - 8), push).join('\n')).toContain('!inputs.dry_run')
    expect(code(bump)).toContain("DRY_RUN: ${{ inputs.dry_run && '--dry-run' || '' }}")
    expect(code(bump)).toMatch(/agents-pr\.mjs open [^\n]*\$DRY_RUN/)
    // The only pushes of the whole file are guarded.
    expect(l.filter((x) => /\bpush origin\b/.test(x))).toHaveLength(1)
  })

  it('builds the claude probe under out/ so the SDK resolves from the repo, not from /tmp (F1)', () => {
    const build = lines(bump).find((l) => l.includes('probe-argv-secrets.ts'))!
    expect(build).toContain('--file out/probe/argv-secrets.mjs')
    expect(build).not.toMatch(/--file "?\$S/)
    expect(code(bump)).toContain('node out/probe/argv-secrets.mjs "$S/fixture"')
    expect(code(bump)).not.toContain('probe.mjs')
  })

  it('opens the PR only when the push worked, or in a dry run (F2)', () => {
    expect(bump).toMatch(/- name: Push the branch\s*\n\s+id: push\n/)
    expect(code(bump)).toContain("if: ${{ !cancelled() && steps.bump.outcome == 'success' && (inputs.dry_run || steps.push.outcome == 'success') }}")
  })

  it('D1: the bump job persists no credentials, has no job-level token, and gives the token to the push and open steps only', () => {
    const b = job('bump')
    expect(b).toMatch(/uses: actions\/checkout@[0-9a-f]{40} # v7\.0\.1\s*\n\s+with:\s*\n\s+fetch-depth: 0\s*\n\s+persist-credentials: false/)
    const head = b.slice(0, b.indexOf('    steps:'))
    expect(head).not.toContain('GH_TOKEN')
    const withToken = steps(b).filter((st) => st.includes('GH_TOKEN'))
    expect(withToken.map((st) => /name: (.*)/.exec(st)![1])).toEqual(['Push the branch', 'Open the pull request'])
  })

  it('D1: the push uses the gh credential helper, with no token in argv', () => {
    expect(code(bump)).toContain(`git -c core.hooksPath=/dev/null -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin "$BRANCH"`)
    expect(code(bump)).not.toMatch(/x-access-token|https:\/\/[^ ]*@github|extraheader/)
  })

  it('D1: the detect job keeps its read-only token', () => {
    const d = job('detect')
    expect(d).toContain('GH_TOKEN: ${{ github.token }}')
    expect(d).toMatch(/pull-requests: read/)
  })

  it('D2: the CI step excludes the tripwire test for claude only, and a tripwire step runs it on its own', () => {
    expect(code(bump)).toMatch(/uses: \.\/\.github\/actions\/ci-checks\s*\n\s+with:\s*\n\s+test-exclude: \$\{\{ matrix\.provider == 'claude' && 'tests\/argvSecrets\.test\.ts' \|\| '' \}\}/)
    expect(bump).toMatch(/id: tripwire\s*\n\s+if: \$\{\{ !cancelled\(\) && steps\.bump\.outcome == 'success' && matrix\.provider == 'claude' \}\}/)
    expect(tripwire()).not.toContain('continue-on-error')
    expect(code(bump)).toContain('npm test -- tests/argvSecrets.test.ts')
    expect(code(bump)).toContain('--tripwire "$TRIPWIRE_OUTCOME"')
    expect(code(bump)).toContain("TRIPWIRE_OUTCOME: ${{ steps.tripwire.outputs.result || 'skipped' }}")
  })

  it('87: the tripwire runs quietly (no github-actions reporter), always exits 0 and reports one result and one summary line', () => {
    const t = tripwire()
    expect(t).toContain('--reporter=default')
    expect(t).toContain('echo "result=success" >> "$GITHUB_OUTPUT"')
    expect(t).toContain('echo "result=failure" >> "$GITHUB_OUTPUT"')
    expect(t).toContain('echo "Tripwire argvSecrets passed." >> "$GITHUB_STEP_SUMMARY"')
    expect(t).toContain('echo "Tripwire argvSecrets failed as expected on a Claude bump: update tests/argvSecrets.test.ts (decision 980)." >> "$GITHUB_STEP_SUMMARY"')
    expect(t).toMatch(/if npm test -- tests\/argvSecrets\.test\.ts --reporter=default; then/)
    expect(t).not.toMatch(/exit [1-9]/)
  })

  it('D2: the composite action takes an optional test-exclude input and ci.yml passes none', () => {
    expect(action).toMatch(/inputs:\s*\n\s+test-exclude:\s*\n(\s+.*\n)*?\s+default: ''/)
    expect(action).toContain('npm test -- --exclude "$TEST_EXCLUDE"')
    expect(action).toContain('TEST_EXCLUDE: ${{ inputs.test-exclude }}')
    const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')
    expect(ci).not.toContain('test-exclude')
  })

  it('D3 (the expression is wrapped in ${{ }} because a bare ! starts a YAML tag): a cancelled run does not push, open a PR, probe or run the tripwire: no always() is left', () => {
    expect(code(bump)).not.toContain('always()')
    for (const name of ['Probe (no login)', 'Push the branch', 'Open the pull request']) {
      const st = steps(job('bump')).find((x) => x.includes(`name: ${name}`))!
      expect(st, name).toContain('if: ${{ !cancelled() &&')
    }
  })

  it('touches no secret other than github.token and uploads no artifact', () => {
    expect(code(bump)).not.toMatch(/\$\{\{\s*secrets\.|^\s*secrets:/m)
    expect(code(bump)).not.toContain('upload-artifact')
    expect(code(bump).match(/\$\{\{ github\.token \}\}/g)!.length).toBeGreaterThanOrEqual(2)
    expect(code(bump)).not.toMatch(/--live|security |codesign|notarytool|CSC_/)
  })

  it('checks gh on the runner and never runs npm ci in detect', () => {
    expect(bump).toContain('command -v gh')
    const detect = bump.slice(bump.indexOf('  detect:'), bump.indexOf('  bump:'))
    expect(detect).not.toContain('npm ci')
  })

  it('names the pinned checkout and setup-node of ci.yml and fetches the full history for the bump job', () => {
    expect(bump).toContain('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1')
    expect(bump).toContain('actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0')
    expect(bump).toContain('fetch-depth: 0')
  })

  it('runs on the self-hosted dozer runner only', () => {
    const runs = lines(bump).filter((l) => l.includes('runs-on:'))
    expect(runs.length).toBeGreaterThanOrEqual(2)
    for (const l of runs) expect(l).toContain('[self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
  })
})

describe('ci-checks action', () => {
  it('is a composite action and every run step names its shell', () => {
    expect(action).toContain('using: composite')
    const runs = lines(action).filter((l) => /^\s+(-\s+)?run:/.test(l))
    const shells = lines(action).filter((l) => /^\s+shell: bash\s*$/.test(l))
    expect(runs.length).toBe(7)
    expect(shells.length).toBe(runs.length)
  })

  it('records the steps that passed, in order, in $RUNNER_TEMP/ci-checks.done', () => {
    const keys = [...action.matchAll(/echo "([a-z ]+)" >> "\$RUNNER_TEMP\/ci-checks\.done"/g)].map((m) => m[1])
    expect(keys).toEqual(['npm ci', 'typecheck', 'test', 'build', 'package', 'bundle check', 'smoke'])
  })

  it('keeps no artifact and signs with no identity', () => {
    expect(code(action)).not.toContain('upload-artifact')
    expect(code(action)).not.toMatch(/\$\{\{\s*secrets\b/)
  })
})
