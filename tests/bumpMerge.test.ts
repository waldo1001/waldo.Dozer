import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { alreadyReported, commentBody, mergeVerdict, providerOf } from '../scripts/lib/bumpMerge.mjs'
import type { CheckRun, PrFacts, Status } from '../scripts/lib/bumpMerge.mjs'

const SHA = 'a'.repeat(40)
const OLD = 'b'.repeat(40)

const claude = (over: Partial<PrFacts> = {}): PrFacts => ({
  state: 'OPEN',
  isCrossRepository: false,
  author: 'app/github-actions',
  headRefName: 'agents/claude-0.3.357',
  baseRefName: 'main',
  headRefOid: SHA,
  files: ['package.json', 'package-lock.json', 'docs/SDK-FACTS.md', 'tests/argvSecrets.test.ts'],
  argvDiff: '',
  ...over
})
let id = 0
const run = (name: string, conclusion: string | null = 'success', over: Partial<CheckRun> = {}): CheckRun => ({
  id: ++id,
  name,
  head_sha: SHA,
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
  app: 'github-actions',
  ...over
})
const claudeChecks = (): CheckRun[] => ['ci-mac', 'build', 'windows', 'bump-probes', 'bump-mock-turn'].map((n) => run(n))
const status = (creator = 'waldo1001', state = 'success'): Status => ({ id: ++id, context: 'dozer/claude-reread', state, creator })

describe('mergeVerdict', () => {
  it('holds for a Claude bump with all checks green and the status by waldo1001', () => {
    expect(mergeVerdict(claude(), claudeChecks(), [status()])).toEqual({ ok: true, sha: SHA, provider: 'claude', reasons: [] })
  })

  it('refuses a status created by someone else', () => {
    const v = mergeVerdict(claude(), claudeChecks(), [status('someone-else')])
    expect(v.ok).toBe(false)
    expect(v.reasons).toEqual(['dozer/claude-reread not set by waldo1001'])
  })

  it('takes the newest status of the context', () => {
    expect(mergeVerdict(claude(), claudeChecks(), [status(), status('waldo1001', 'failure')]).reasons).toEqual([`dozer/claude-reread is failure on ${SHA}`])
    expect(mergeVerdict(claude(), claudeChecks(), []).reasons).toEqual(['dozer/claude-reread not set by waldo1001'])
  })

  it('names a file that a bump may not change', () => {
    const v = mergeVerdict(claude({ files: ['package.json', 'src/main/sessions/manager.ts'] }), claudeChecks(), [status()])
    expect(v.ok).toBe(false)
    expect(v.reasons).toEqual(['src/main/sessions/manager.ts is not a file a claude bump may change'])
  })

  it('refuses the re-read files on a codex bump', () => {
    const pr = claude({ headRefName: 'agents/codex-0.2.0', files: ['docs/SDK-FACTS.md'] })
    const checks = ['ci-mac', 'build', 'windows', 'bump-codex-protocol', 'bump-codex-probe'].map((n) => run(n))
    expect(mergeVerdict(pr, checks, []).reasons).toEqual(['docs/SDK-FACTS.md is not a file a codex bump may change'])
    expect(mergeVerdict({ ...pr, files: ['src/main/codex/binary.ts'] }, checks, []).ok).toBe(true)
  })

  it('allows only comment changes in argv.ts', () => {
    const argv = 'src/main/setups/argv.ts'
    const diff = (a: string, b: string): string => `@@ -1,2 +1,2 @@\n-${a}\n+${b}\n const x = 1\n`
    const pr = claude({ files: ['package.json', argv], argvDiff: diff('// 0.3.355', '// 0.3.357') })
    expect(mergeVerdict(pr, claudeChecks(), [status()]).ok).toBe(true)
    const code = mergeVerdict({ ...pr, argvDiff: diff("const k = '--a'", "const k = '--b'") }, claudeChecks(), [status()])
    expect(code.reasons).toEqual([`${argv} changes more than comments`])
    expect(mergeVerdict({ ...pr, argvDiff: null }, claudeChecks(), [status()]).ok).toBe(false)
  })

  it('wants ci-mac green on this very commit', () => {
    const checks = claudeChecks().map((c) => (c.name === 'ci-mac' ? { ...c, head_sha: OLD } : c))
    expect(mergeVerdict(claude(), checks, [status()]).reasons).toEqual([`ci-mac not green on ${SHA}`])
  })

  it('takes the latest run of a check: a failed re-run after a success is not ok', () => {
    const v = mergeVerdict(claude(), [...claudeChecks(), run('bump-probes', 'failure')], [status()])
    expect(v.reasons).toEqual([`bump-probes not green on ${SHA}`])
  })

  it('does not count a required check of another app, or a skipped one', () => {
    const other = claudeChecks().map((c) => (c.name === 'windows' ? { ...c, app: 'some-app' } : c))
    expect(mergeVerdict(claude(), other, [status()]).reasons).toEqual([`windows not green on ${SHA}`])
    const skipped = claudeChecks().map((c) => (c.name === 'build' ? { ...c, conclusion: 'skipped' } : c))
    expect(mergeVerdict(claude(), skipped, [status()]).reasons).toEqual([`build not green on ${SHA}`])
  })

  it('waits while any check of the head is queued or in progress', () => {
    const v = mergeVerdict(claude(), [...claudeChecks(), run('extra', null)], [status()])
    expect(v.reasons).toEqual(['extra still in_progress'])
  })

  it('refuses a fork, another author, another base, a closed PR and a branch that is no bump', () => {
    const check = (over: Partial<PrFacts>): string[] => mergeVerdict(claude(over), claudeChecks(), [status()]).reasons
    expect(check({ isCrossRepository: true })).toEqual(['the PR comes from another repository'])
    expect(check({ author: 'waldo1001' })).toEqual(['author waldo1001 is not app/github-actions'])
    expect(check({ baseRefName: 'dev' })).toEqual(['base dev is not main'])
    expect(check({ state: 'CLOSED' })).toEqual(['the PR is not open (CLOSED)'])
    expect(check({ headRefName: 'feat/x' })).toEqual(['branch feat/x is not a bump branch'])
  })

  it('refuses a PR with no file', () => {
    expect(mergeVerdict(claude({ files: [] }), claudeChecks(), [status()]).reasons).toEqual(['the PR changes no file'])
  })

  it('knows the provider from the branch', () => {
    expect(providerOf('agents/copilot-1.2.3')).toBe('copilot')
    expect(providerOf('agents/codex-0.1.0-beta.1')).toBe('codex')
    expect(providerOf('agents/claude-')).toBeNull()
    expect(providerOf('agents/claude-1/evil')).toBeNull()
  })

  it('wants the probe of a Copilot bump', () => {
    const pr = claude({ headRefName: 'agents/copilot-1.2.3', files: ['package.json', 'src/main/copilot/runtime.ts'] })
    const checks = ['ci-mac', 'build', 'windows'].map((n) => run(n))
    expect(mergeVerdict(pr, [...checks, run('bump-copilot-probe')], []).ok).toBe(true)
    expect(mergeVerdict(pr, checks, []).reasons).toEqual([`bump-copilot-probe not green on ${SHA}`])
  })
})

describe('the report comment', () => {
  it('names every reason and marks the head, without mentioning anyone', () => {
    const body = commentBody(SHA, ['a', 'x/@types/y'])
    expect(body).toBe(`Not merged automatically (decision 2602): a; x/@​types/y. Waiting for waldo.\n\n<!-- dozer-bump-merge ${SHA} -->`)
    expect(alreadyReported([body], SHA)).toBe(true)
    expect(alreadyReported([body], OLD)).toBe(false)
  })
})

// The command line, against a fake gh (BUMP_MERGE_GH, a .mjs file run through node). No network, no token.
describe('scripts/bump-merge.mjs', () => {
  const script = resolve(__dirname, '../scripts/bump-merge.mjs')
  const fixture = (prFails = false) => {
    const dir = mkdtempSync(join(tmpdir(), 'bump-merge-'))
    const gh = join(dir, 'gh.mjs')
    const posted = join(dir, 'posted.json')
    const pr = { state: 'OPEN', isCrossRepository: false, author: { login: 'app/github-actions' }, headRefName: 'agents/copilot-1.2.3', headRefOid: SHA, baseRefName: 'main' }
    const checks = ['ci-mac', 'build', 'windows', 'bump-copilot-probe'].map((n) => JSON.stringify(run(n)))
    writeFileSync(
      gh,
      `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
const a = process.argv.slice(2).join(' ')
const posted = ${JSON.stringify(posted)}
if (a.startsWith('pr view')) { if (${prFails}) { console.error('no such PR'); process.exit(1) } console.log(${JSON.stringify(JSON.stringify(pr))}) }
else if (a.includes('/compare/main...${SHA}')) console.log('package.json')
else if (a.includes('/check-runs')) console.log(${JSON.stringify(checks.join('\n'))})
else if (a.includes('/statuses')) process.stdout.write('')
else if (a.includes('-X POST') && a.includes('/issues/7/comments')) appendFileSync(posted, JSON.stringify(process.argv.at(-1).slice('body='.length)) + '\\n')
else if (a.includes('/issues/7/comments')) process.stdout.write(existsSync(posted) ? readFileSync(posted, 'utf8') : '')
else { console.error('unexpected ' + a); process.exit(1) }
`
    )
    return { dir, gh, posted }
  }
  const env = (gh: string, extra: Record<string, string> = {}) => ({ ...process.env, BUMP_MERGE_GH: gh, GITHUB_OUTPUT: '', ...extra })

  it('prints the verdict and writes the outputs, exit 0', () => {
    const { dir, gh } = fixture()
    const out = join(dir, 'output')
    const stdout = execFileSync(process.execPath, [script, 'verdict', '--pr', '7'], { encoding: 'utf8', env: env(gh, { GITHUB_OUTPUT: out }) })
    expect(JSON.parse(stdout)).toEqual({ ok: true, sha: SHA, provider: 'copilot', reasons: [] })
    expect(readFileSync(out, 'utf8')).toBe(`ok=true\nsha=${SHA}\nreasons=[]\n`)
  })

  it('exits 2 when the PR could not be read', () => {
    const { gh } = fixture(true)
    expect(spawnSync(process.execPath, [script, 'verdict', '--pr', '7'], { env: env(gh) }).status).toBe(2)
  })

  it('comments once per head', () => {
    const { gh, posted } = fixture()
    const report = () => execFileSync(process.execPath, [script, 'report', '--pr', '7', '--sha', SHA], { env: env(gh, { REASONS: '["one","two"]' }) })
    report()
    report()
    expect(existsSync(posted)).toBe(true)
    expect(readFileSync(posted, 'utf8').trim().split('\n')).toHaveLength(1)
    expect(readFileSync(posted, 'utf8')).toContain('Not merged automatically (decision 2602): one; two. Waiting for waldo.')
  })
})
