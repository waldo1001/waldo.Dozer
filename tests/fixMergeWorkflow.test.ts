import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 251c (rule 6, decisions 2722-2736): the invariants of the fix merge workflow, read from the YAML text (the `yaml` package is not a
// dependency). The workflow holds the key of the Dozer App, so every job, step, condition and permission is compared whole. Its shell steps
// also run here, as the runner runs them (`bash -e`), and its expressions are evaluated.
const path = resolve(__dirname, '../.github/workflows/fix-merge.yml')
const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
const job = (name: string): string => new RegExp(`\\n {2}${name}:\\n((?: {4}.*\\n|\\n)*(?: {4}.*)?)`).exec(code)?.[1] ?? ''
const trimEnd = (s: string): string => s.replace(/\n+$/, '')
/** A job without its steps: its conditions, needs, environment, permissions and outputs. */
const head = (name: string): string => trimEnd(job(name).split('\n    steps:\n')[0] ?? '')
/** The steps of a job, each the text from its `- ` on. */
const steps = (name: string): string[] =>
  (job(name).split('\n    steps:\n')[1] ?? '')
    .split(/\n(?= {6}- )/)
    .map(trimEnd)
    .filter((s) => s.trim() !== '')
const JOBS = ['verdict', 'merge', 'report']

const CHECKOUT = '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:'
const FULL_CHECKOUT = `${CHECKOUT}\n          fetch-depth: 0\n          persist-credentials: false`
const NODE = '      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0\n        with:\n          node-version: 24'
const READS = ['    permissions:', '      contents: read', '      pull-requests: read', '      issues: read', '      actions: read', '      statuses: read']

/** The `run:` of a step: its one line, or the lines of its block. */
function runOf(step: string): string {
  const block = /\n {8}run: \|\n((?: {10}.*\n?|\n)*)/.exec(`\n${step}`)
  if (block) return block[1]!.split('\n').map((l) => l.slice(10)).join('\n')
  return /(?:^|\n)(?: {6}- | {8})run: (.*)/.exec(step)?.[1] ?? ''
}
/** The one step of a job that holds `needle`; '' when there is none or more than one. */
const stepWith = (of: string, needle: string): string => {
  const found = steps(of).filter((s) => s.includes(needle))
  return found.length === 1 ? found[0]! : ''
}

describe('fix-merge.yml', () => {
  it('is started by hand with a PR number, one run at a time, with no permissions of its own', () => {
    const top = code.slice(0, code.indexOf('\njobs:\n')).replace(/\n+/g, '\n').trim()
    expect(top).toBe(
      [
        'name: Fix merge',
        'on:',
        '  workflow_dispatch:',
        '    inputs:',
        '      pr:',
        '        description: The number of the fix PR',
        '        type: number',
        '        required: true',
        'concurrency: fix-merge',
        'permissions: {}'
      ].join('\n')
    )
  })

  it('has the jobs verdict, merge and report, all on a hosted runner', () => {
    expect(code.split('\njobs:\n')[1]?.match(/^ {2}[\w-]+:$/gm)).toEqual(JOBS.map((name) => `  ${name}:`))
    for (const name of JOBS) {
      expect(head(name)).toContain('    runs-on: ubuntu-latest')
      expect(head(name)).toContain('    timeout-minutes: 10')
    }
    expect(code).not.toContain('self-hosted')
    for (const use of code.match(/\buses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40} # v\d/)
  })

  it('has the condition on refs/heads/main in each of the three jobs', () => {
    for (const name of JOBS) expect(job(name).match(/^ {4}if: .*$/gm)?.join()).toContain("github.ref == 'refs/heads/main'")
  })

  it('judges with read permissions, a full history and no secret, and names what it gives', () => {
    expect(head('verdict')).toBe(
      [
        "    if: github.ref == 'refs/heads/main'",
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10',
        ...READS,
        '    outputs:',
        '      ok: ${{ steps.verdict.outputs.ok }}',
        '      sha: ${{ steps.verdict.outputs.sha }}',
        '      reasons: ${{ steps.verdict.outputs.reasons }}',
        '      issue: ${{ steps.verdict.outputs.issue }}',
        '      title: ${{ steps.verdict.outputs.title }}'
      ].join('\n')
    )
    expect(steps('verdict')).toEqual([
      FULL_CHECKOUT,
      NODE,
      [
        '      - name: Judge the head of the PR',
        '        id: verdict',
        '        env:',
        '          GH_TOKEN: ${{ github.token }}',
        '          PR: ${{ inputs.pr }}',
        '          FIX_MERGE: ${{ vars.FIX_MERGE }}',
        '        run: node scripts/fix-merge.mjs verdict --pr "$PR"'
      ].join('\n')
    ])
  })

  it('merges only when the first verdict was ok, in the protected environment, with read permissions of its own token', () => {
    expect(head('merge')).toBe(
      [
        '    needs: verdict',
        "    if: github.ref == 'refs/heads/main' && needs.verdict.outputs.ok == 'true'",
        '    environment: dozer-app',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10',
        ...READS,
        '    outputs:',
        '      reasons: ${{ steps.again.outputs.reasons }}',
        '      sha: ${{ steps.again.outputs.sha }}'
      ].join('\n')
    )
    // The environment, and with it the key, is in no other job.
    expect(code.match(/environment:/g)).toHaveLength(1)
  })

  it('has these five steps in merge: checkout, node, the second verdict, the token, the merge, and then the revoke', () => {
    expect(steps('merge')).toEqual([
      FULL_CHECKOUT,
      NODE,
      [
        '      - name: Judge the head again, right before the merge',
        '        id: again',
        '        env:',
        '          GH_TOKEN: ${{ github.token }}',
        '          PR: ${{ inputs.pr }}',
        '          FIX_MERGE: ${{ vars.FIX_MERGE }}',
        '          JUDGED: ${{ needs.verdict.outputs.sha }}',
        '        run: |',
        '          node scripts/fix-merge.mjs verdict --pr "$PR"',
        '          if ! grep -qx \'ok=true\' "$GITHUB_OUTPUT" || ! grep -qx "sha=$JUDGED" "$GITHUB_OUTPUT"; then',
        '            echo "::error::a gate no longer holds for $JUDGED, nothing was merged"',
        '            exit 1',
        '          fi'
      ].join('\n'),
      [
        '      - name: Token of the Dozer App',
        '        id: token',
        '        env:',
        '          DOZER_APP_ID: ${{ secrets.DOZER_APP_ID }}',
        '          DOZER_APP_PRIVATE_KEY: ${{ secrets.DOZER_APP_PRIVATE_KEY }}',
        '        run: node scripts/bump-merge.mjs token'
      ].join('\n'),
      [
        '      - name: Merge the judged commit',
        '        env:',
        '          GH_TOKEN: ${{ steps.token.outputs.token }}',
        '          PR: ${{ inputs.pr }}',
        '          SHA: ${{ needs.verdict.outputs.sha }}',
        '          TITLE: ${{ steps.again.outputs.title }}',
        '          ISSUE: ${{ steps.again.outputs.issue }}',
        '        run: |',
        '          gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$SHA" --subject "$TITLE (#$PR)" --body "Fixes #$ISSUE"'
      ].join('\n'),
      [
        '      - name: Revoke the token',
        "        if: always() && steps.token.outputs.token != ''",
        '        env:',
        '          GH_TOKEN: ${{ steps.token.outputs.token }}',
        '        run: gh api -X DELETE installation/token --silent'
      ].join('\n')
    ])
  })

  it('reports whenever merge did not succeed, with write permission on pull requests alone', () => {
    expect(head('report')).toBe(
      [
        '    needs: [verdict, merge]',
        "    if: always() && github.ref == 'refs/heads/main' && needs.merge.result != 'success'",
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10',
        '    permissions:',
        '      pull-requests: write'
      ].join('\n')
    )
    expect(steps('report')).toEqual([
      `${CHECKOUT}\n          persist-credentials: false`,
      NODE,
      [
        '      - name: Say why it was not merged',
        '        env:',
        '          GH_TOKEN: ${{ github.token }}',
        '          PR: ${{ inputs.pr }}',
        "          SHA: ${{ needs.merge.outputs.reasons != '' && needs.merge.outputs.reasons != '[]' && needs.merge.outputs.sha || needs.verdict.outputs.sha }}",
        "          REASONS: ${{ needs.merge.outputs.reasons != '' && needs.merge.outputs.reasons != '[]' && needs.merge.outputs.reasons || needs.verdict.outputs.reasons }}",
        '          RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
        '        run: node scripts/fix-merge.mjs report --pr "$PR" --sha "$SHA"'
      ].join('\n')
    ])
  })

  it('installs no package where it judges or merges, and pastes no expression into a script', () => {
    for (const name of ['verdict', 'merge']) expect(job(name)).not.toMatch(/\bnpm\b/)
    for (const name of JOBS) for (const step of steps(name)) expect(runOf(step)).not.toContain('${{')
  })

  it('gives the App key to the token step alone and the App token to the merge and its revoke alone', () => {
    expect(code.match(/secrets\.\w+/g)).toEqual(['secrets.DOZER_APP_ID', 'secrets.DOZER_APP_PRIVATE_KEY'])
    expect(stepWith('merge', 'secrets.')).toContain('id: token\n')
    const holders = steps('merge').filter((s) => s.includes('steps.token.outputs.token'))
    expect(holders.map((s) => /- name: (.*)/.exec(s)?.[1])).toEqual(['Merge the judged commit', 'Revoke the token'])
    expect(code.match(/steps\.token\.outputs\.token/g)).toHaveLength(3)
    for (const name of ['verdict', 'report']) expect(job(name)).not.toContain('steps.token')
    // No checkout takes a ref, so neither job that reads or merges a PR runs a line of it.
    expect(code).not.toContain(' ref:')
  })

  it('judges a second time, with the job token, before the App token is made', () => {
    const merge = job('merge')
    const second = merge.indexOf('node scripts/fix-merge.mjs verdict --pr "$PR"')
    expect(second).toBeGreaterThan(-1)
    expect(merge.indexOf('node scripts/bump-merge.mjs token')).toBeGreaterThan(second)
    expect(merge.indexOf('gh pr merge')).toBeGreaterThan(merge.indexOf('node scripts/bump-merge.mjs token'))
    const again = stepWith('merge', 'fix-merge.mjs verdict')
    expect(again).toContain('GH_TOKEN: ${{ github.token }}\n')
    expect(again).toContain('FIX_MERGE: ${{ vars.FIX_MERGE }}\n')
    // TITLE and ISSUE are those of this second verdict.
    const merged = stepWith('merge', 'gh pr merge')
    expect(merged).toContain('TITLE: ${{ steps.again.outputs.title }}\n')
    expect(merged).toContain('ISSUE: ${{ steps.again.outputs.issue }}\n')
    expect(again).toContain('id: again\n')
  })

  it('merges the judged commit only, squashed, without the admin bypass or auto-merge', () => {
    const lines = text.split('\n').filter((l) => l.includes('gh pr merge'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('--match-head-commit "$SHA"')
    expect(lines[0]).toContain('--body "Fixes #$ISSUE"')
    expect(lines[0]).not.toContain('run:')
    for (const flag of ['--admin', '--auto']) expect(text).not.toContain(flag)
    // Rule 6: a draft is a brake here, so nothing marks it ready. And it never releases, tags or approves.
    expect(text).not.toMatch(/gh (pr ready|pr review|release)|git tag/)
  })

  it('has no line whose plain run value holds " #", which YAML would read as the start of a comment', () => {
    for (const line of text.split('\n')) expect(line).not.toMatch(/run: [^|>].* #/)
  })

  it('lets nothing keep a step from counting', () => {
    // A step or a job that may fail ends green, and a shell of its own need not stop at the first failure.
    for (const word of ['continue-on-error', 'shell:', 'defaults:', 'pull_request_target', 'failure()', 'cancelled()']) expect(code).not.toContain(word)
    // The only condition of a step is that of the revoke.
    const conditions = JOBS.flatMap((name) => steps(name).flatMap((s) => [...s.matchAll(/^ *(?:- )?if: (.*)$/gm)].map((m) => m[1])))
    expect(conditions).toEqual(["always() && steps.token.outputs.token != ''"])
  })
})

// ---------------------------------------------------------------- what the jobs do with a result

type Needs = Record<string, { result: 'success' | 'failure' | 'cancelled' | 'skipped'; outputs: Record<string, string> }>
type Value = string | boolean

/** The part of GitHub's expression language that the workflow uses: `||`, `&&`, `==`, `!=`, `always()`, strings and contexts. */
function evaluate(expression: string, ref: string, needs: Needs): Value {
  const term = (t: string): Value => {
    const compare = /^(.+?) (==|!=) (.+)$/.exec(t)
    if (compare) {
      const same = term(compare[1]!) === term(compare[3]!)
      return compare[2] === '==' ? same : !same
    }
    if (t === 'always()') return true
    if (t === 'github.ref') return ref
    const literal = /^'(.*)'$/.exec(t)
    if (literal) return literal[1]!
    const need = /^needs\.(\w+)\.(?:(result)|outputs\.(\w+))$/.exec(t)
    // An output that was never set is empty.
    if (need) return need[2] ? needs[need[1]!]!.result : (needs[need[1]!]!.outputs[need[3]!] ?? '')
    throw new Error(`the test does not know ${t}`)
  }
  let value: Value = false
  for (const either of expression.split(' || ')) {
    value = true
    for (const t of either.split(' && ')) {
      value = term(t)
      if (!value) break
    }
    if (value) break
  }
  return value
}

const MAIN_REF = 'refs/heads/main'
/** Does the job run? Without a status function GitHub asks for the success of every need first. */
function runs(name: string, needs: Needs, ref = MAIN_REF): boolean {
  const condition = /^ {4}if: (.*)$/m.exec(head(name))?.[1]
  const needed = (/^ {4}needs: (.*)$/m.exec(head(name))?.[1] ?? '').match(/\w+/g) ?? []
  if (!/(always|success|failure|cancelled)\(\)/.test(condition ?? '') && needed.some((n) => needs[n]!.result !== 'success')) return false
  return condition === undefined || Boolean(evaluate(condition, ref, needs))
}

const SHA = 'a'.repeat(40)
const NEW_SHA = 'b'.repeat(40)
const judged = (ok: string, reasons: string, sha = SHA) => ({ result: 'success' as const, outputs: { ok, sha, reasons } })
const green = judged('true', '[]')

describe('which job runs after which result', () => {
  it('starts merge only after a successful verdict that was ok, and only on main', () => {
    expect(runs('merge', { verdict: green })).toBe(true)
    expect(runs('merge', { verdict: judged('false', '["dry run: every gate holds, waldo merges"]') })).toBe(false)
    for (const result of ['failure', 'cancelled', 'skipped'] as const) expect(runs('merge', { verdict: { ...green, result } })).toBe(false)
    expect(runs('merge', { verdict: green }, 'refs/heads/fix/1-x')).toBe(false)
  })

  it('reports after every merge that did not succeed, and never on another branch', () => {
    for (const result of ['failure', 'cancelled', 'skipped'] as const) {
      for (const verdict of [green, { ...green, result }]) expect(runs('report', { verdict, merge: { result, outputs: {} } })).toBe(true)
    }
    expect(runs('report', { verdict: green, merge: { result: 'success', outputs: {} } })).toBe(false)
    expect(runs('report', { verdict: green, merge: { result: 'failure', outputs: {} } }, 'refs/heads/other')).toBe(false)
    expect(runs('verdict', {}, 'refs/heads/other')).toBe(false)
    expect(runs('verdict', {})).toBe(true)
  })

  /** REASONS and SHA of the report step. */
  const told = (verdict: Needs[string], merge: Needs[string]) => {
    const step = stepWith('report', 'fix-merge.mjs report')
    const value = (name: string) => evaluate(new RegExp(`${name}: \\$\\{\\{ (.*) \\}\\}`).exec(step)?.[1] ?? "'?'", MAIN_REF, { verdict, merge })
    return { reasons: value('REASONS'), sha: value('SHA') }
  }
  const skippedMerge = { result: 'skipped' as const, outputs: {} }

  it('tells the reasons of the first verdict when merge did not run', () => {
    expect(told(judged('false', '["the PR is a draft"]'), skippedMerge)).toEqual({ reasons: '["the PR is a draft"]', sha: SHA })
  })

  it('tells the reasons and the head of the second verdict when it refused', () => {
    const merge = { result: 'failure' as const, outputs: { sha: NEW_SHA, reasons: '["a release is running (u)"]' } }
    expect(told(green, merge)).toEqual({ reasons: '["a release is running (u)"]', sha: NEW_SHA })
  })

  it('says that the run did not finish, on the judged head, when the second verdict gave no reason', () => {
    // The merge itself failed; the head moved and the new one passes; the second verdict could not be read; a job that never got to it.
    const silent: Record<string, string>[] = [{ sha: SHA, reasons: '[]' }, { sha: NEW_SHA, reasons: '[]' }, {}]
    for (const outputs of silent) {
      expect(told(green, { result: 'failure', outputs })).toEqual({ reasons: '[]', sha: SHA })
    }
    // The verdict itself did not finish: no reason and no head, so the script takes the head of now.
    expect(told({ result: 'failure', outputs: {} }, skippedMerge)).toEqual({ reasons: '', sha: '' })
  })
})

// The shell steps of merge, run as the runner runs them, with a stand-in for `node` and `gh`.
describe.skipIf(process.platform === 'win32')('the shell of merge, run by bash (not on Windows: the job runs on Ubuntu)', () => {
  function shell(script: string, tool: string, body: string, env: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'fix-merge-step-'))
    try {
      writeFileSync(join(dir, tool), `#!/bin/sh\n${body}\n`)
      chmodSync(join(dir, tool), 0o755)
      const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`, GITHUB_OUTPUT: join(dir, 'output'), CALLS: join(dir, 'calls'), ...env } })
      const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').split('\0').slice(0, -1) : []
      return { status: r.status, out: r.stdout, calls }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** The step that judges again, with a `node` that writes `outputs` and ends with `exit`. */
  const again = (outputs: string[], exit = 0) =>
    shell(
      runOf(stepWith('merge', 'fix-merge.mjs verdict')),
      'node',
      `printf '%s\\0' "$@" > "$CALLS"\n${outputs.map((l) => `printf '%s\\n' '${l}' >> "$GITHUB_OUTPUT"`).join('\n')}\nexit ${exit}`,
      { PR: '7', JUDGED: SHA }
    )

  it('goes on only when the second verdict is ok for the judged head', () => {
    const passed = again(['ok=true', `sha=${SHA}`, 'reasons=[]'])
    expect(passed.status).toBe(0)
    expect(passed.out).not.toContain('::error::')
    expect(passed.calls).toEqual(['scripts/fix-merge.mjs', 'verdict', '--pr', '7'])
  })

  it.each([
    ['a gate that no longer holds', ['ok=false', `sha=${SHA}`, 'reasons=["the label waits: owner is on #7"]']],
    ['another head', ['ok=true', `sha=${NEW_SHA}`, 'reasons=[]']],
    ['no head', ['ok=true', 'reasons=[]']],
    ['a reason that only names ok=true', ['ok=false', `sha=${SHA}`, 'reasons=["ok=true"]']],
    ['no output at all', []]
  ])('stops with an error on %s', (_, outputs) => {
    const got = again(outputs)
    expect(got.status).not.toBe(0)
    expect(got.out).toContain('::error::')
  })

  it('stops when the second verdict could not be read, whatever it wrote before', () => {
    expect(again([], 2).status).toBe(2)
    expect(again(['ok=true', `sha=${SHA}`], 2).status).toBe(2)
  })

  it('merges with one gh command: the judged commit, the title with the PR number and the issue', () => {
    const got = shell(runOf(stepWith('merge', 'gh pr merge')), 'gh', 'printf \'%s\\0\' "$@" >> "$CALLS"', {
      PR: '7',
      GITHUB_REPOSITORY: 'owner/repo',
      SHA,
      TITLE: 'Fix #12: a "quoted" $(name) `here`',
      ISSUE: '12'
    })
    expect(got.status).toBe(0)
    expect(got.calls).toEqual(['pr', 'merge', '7', '--repo', 'owner/repo', '--squash', '--delete-branch', '--match-head-commit', SHA, '--subject', 'Fix #12: a "quoted" $(name) `here` (#7)', '--body', 'Fixes #12'])
  })
})
