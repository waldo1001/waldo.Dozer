import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIX_JOBS, issueOfBranch } from '../scripts/lib/fixMerge.mjs'

// Slice 251b (rule 5): the invariants of the workflow that proves a fix, read from the YAML text (the `yaml` package is not a dependency).
const path = resolve(__dirname, '../.github/workflows/fix-gates.yml')
const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
const job = (name: string): string => new RegExp(`\\n {2}${name}:\\n((?: {4}.*\\n|\\n)*(?: {4}.*)?)`).exec(code)?.[1] ?? ''
/** The steps of a job, each the text from its `- ` on. */
const steps = (of: string): string[] => (of.split('\n    steps:\n')[1] ?? '').split(/\n(?= {6}- )/).filter((s) => s.trim() !== '')
/** The `run:` of a step: its one line, or the lines of its block. */
function runOf(step: string): string {
  const block = /\n {8}run: \|\n((?: {10}.*\n?|\n)*)/.exec(`\n${step}`)
  if (block) return block[1]!.split('\n').map((l) => l.slice(10)).join('\n')
  return /(?:^|\n)(?: {6}- | {8})run: (.*)/.exec(step)?.[1] ?? ''
}

const red = job('red-on-main')
const all = steps(red)
const checkouts = all.filter((s) => s.includes('actions/checkout'))

describe('fix-gates.yml', () => {
  it('runs on a pull request into main and on nothing else, with read permission only', () => {
    expect(code).toContain('\non:\n  pull_request:\n    branches: [main]\n')
    expect(code).not.toContain('pull_request_target')
    expect([...code.matchAll(/^ {2}([\w-]+):(?: .*)?$/gm)].map((m) => m[1])).toEqual(['pull_request', 'contents', 'red-on-main'])
    expect(code).toContain('\npermissions:\n  contents: read\n')
    expect(code.match(/permissions:/g)).toHaveLength(1)
    expect(code).not.toMatch(/: write\b/)
  })

  it('has one job, the one the fix merge reads on the head, on a hosted Mac for at most 20 minutes and without a secret', () => {
    expect(FIX_JOBS).toContainEqual(['.github/workflows/fix-gates.yml', 'red-on-main'])
    expect(code.split('\njobs:\n')[1]?.match(/^ {2}[\w-]+:$/gm)).toEqual(['  red-on-main:'])
    // The job's name is its key: a `name:` would be another check for the fix merge.
    expect(red).not.toMatch(/^ {4}name:/m)
    expect(red).toContain('runs-on: macos-26\n')
    expect(red).toContain('timeout-minutes: 20\n')
    expect(code).not.toContain('self-hosted')
    expect(code).not.toContain('secrets.')
    expect(code).not.toContain('github.token')
    expect(code).not.toContain('GH_TOKEN')
    expect(code).not.toContain('environment:')
  })

  it('runs for a fix/ branch of waldo1001 in this repo only', () => {
    expect(red).toContain(
      "    if: startsWith(github.head_ref, 'fix/') && github.event.pull_request.user.login == 'waldo1001' && github.event.pull_request.head.repo.full_name == github.repository\n"
    )
    expect(code.match(/^ {4}if:/gm)).toHaveLength(1)
  })

  it('pins its actions and pastes no expression into a script', () => {
    for (const use of code.match(/\buses: .*/g) ?? []) expect(use).toMatch(/uses: actions\/[\w-]+@[0-9a-f]{40} # v\d/)
    for (const step of all) expect(runOf(step)).not.toContain('${{')
  })

  it('compares the branch first, through an env variable, and gates every later step on it', () => {
    expect(all.length).toBeGreaterThan(1)
    expect(all[0]).toContain('id: branch\n')
    expect(all[0]).toContain('REF: ${{ github.head_ref }}\n')
    expect(runOf(all[0]!)).not.toBe('')
    // A value with ": " stands in a block scalar, or GitHub refuses the file.
    expect(all[0]).toContain('run: |\n')
  })

  it('lets nothing keep the proof from counting', () => {
    // Every condition of every step, whole: one more `&&` would let the proof step be left out, and a green job would follow.
    const conditions = (step: string): string[] => [...step.matchAll(/^ *(?:- )?if: (.*)$/gm)].map((m) => m[1]!)
    expect(all.map(conditions)).toEqual([[], ...all.slice(1).map(() => ["steps.branch.outputs.run == 'true'"])])
    // A step or a job that may fail ends green, and a shell of its own need not run the script.
    expect(code).not.toContain('continue-on-error')
    expect(code).not.toContain('shell:')
    expect(code).not.toContain('defaults:')
  })

  it('judges with main\'s script on the head commit of the PR, both checked out without credentials', () => {
    expect(checkouts).toHaveLength(2)
    expect(checkouts[0]).toContain('ref: main\n')
    expect(checkouts[0]).toContain('path: gate\n')
    expect(checkouts[1]).toContain('ref: ${{ github.event.pull_request.head.sha }}\n')
    expect(checkouts[1]).toContain('path: pr\n')
    // The merge base needs the history, and origin/main.
    expect(checkouts[1]).toContain('fetch-depth: 0')
    for (const step of checkouts) expect(step).toContain('persist-credentials: false')
    const commands = all.map(runOf)
    const install = commands.findIndex((c) => c.trim() === 'npm ci')
    expect(all[install]).toContain('working-directory: pr')
    const proof = commands.findIndex((c) => c.trim() === 'node gate/scripts/fix-gates.mjs prove --dir pr --base-ref refs/remotes/origin/main')
    expect(proof).toBeGreaterThan(install)
    expect(install).toBeGreaterThan(all.indexOf(checkouts[1]!))
    const node = all.findIndex((s) => s.includes('actions/setup-node'))
    expect(all[node]).toContain('node-version: 24')
    expect(node).toBeLessThan(install)
    // Nothing runs the judging script of the PR.
    expect(code).not.toContain('pr/scripts')
  })
})

// The first step is bash: it runs here as the runner runs it (`bash -e`).
describe.skipIf(process.platform === 'win32')('the branch step, run by bash (not on Windows: the job runs on a Mac)', () => {
  function branch(ref: string): { out: string; output: string; status: number | null } {
    const dir = mkdtempSync(join(tmpdir(), 'fix-gates-branch-'))
    try {
      const output = join(dir, 'output')
      const r = spawnSync('bash', ['-e', '-c', runOf(all[0] ?? '')], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', REF: ref, GITHUB_OUTPUT: output, LC_ALL: 'C' } })
      return { out: r.stdout, output: existsSync(output) ? readFileSync(output, 'utf8') : '', status: r.status }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const names = [
    'fix/12-crash-on-empty-name',
    'fix/1-a',
    'fix/1234567-x',
    `fix/12-${'a'.repeat(61)}`,
    'fix/12-9',
    `fix/12-${'a'.repeat(62)}`,
    'fix/12345678-x',
    'fix/012-x',
    'fix/0-x',
    'fix/12',
    'fix/12-',
    'fix/12--x',
    'fix/12--',
    'fix/12-Crash',
    'fix/12-a_b',
    'fix/12-a.b',
    'fix/12-a/b',
    'fix/watch-issue-12',
    'fix/x-12',
    'fix/-12-x',
    'Fix/12-x',
    'feature/fix/12-x',
    'fix/12-x ',
    'fix/12-x";echo "owned',
    'fix/$(echo 12)-x'
  ]

  it('takes exactly the branch names that the fix merge takes, and ends green for every other', () => {
    for (const name of names) {
      const got = branch(name)
      const fix = issueOfBranch(name) !== null
      expect({ name, ...got }).toEqual({ name, status: 0, output: fix ? 'run=true\n' : '', out: fix ? '' : `red-on-main: ${name} is no fix branch of an issue\n` })
    }
    // Both kinds were among them.
    expect(names.filter((n) => issueOfBranch(n) !== null).length).toBeGreaterThan(3)
  })

  it('sets the locale that keeps [a-z] to lower case', () => {
    expect(all[0]).toContain('LC_ALL: C\n')
  })
})
