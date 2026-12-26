import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Slice 242: the bump PR body says how the PR lands instead of a manual checklist (decisions 2600-2604, 2606, 2614, 2670-2672).
// The fake gh and fixtures of tests/agentsPrScript.test.ts, run with --dry-run. No real gh, no GitHub.
const root = resolve(__dirname, '..')
const SCRIPT = resolve(root, 'scripts/agents-pr.mjs')
const FAKE_GH = resolve(root, 'tests/fakes/fakeGh.mjs')
const REPO = 'https://github.com/waldo1001/waldo.Dozer'
const MERGE_LINK = `${REPO}/blob/main/.github/workflows/bump-merge.yml`
const REREAD_LINK = `${REPO}/blob/main/.claude/skills/bump-reread/SKILL.md`
const DECISION_6 = 'Decision 6: nothing here reaches the app until this is merged and released.'

const BUMPS = {
  claude: {
    provider: 'claude',
    from: '0.3.318',
    to: '0.3.327',
    branch: 'agents/claude-0.3.327',
    packages: [{ name: '@anthropic-ai/claude-agent-sdk', from: '0.3.318', to: '0.3.327' }],
    extra: { label: 'bundled CLI', from: '2.1.318', to: '2.1.327' }
  },
  codex: {
    provider: 'codex',
    from: '0.169.0',
    to: '0.170.0',
    branch: 'agents/codex-0.170.0',
    packages: [{ name: '@openai/codex', from: '0.169.0', to: '0.170.0' }]
  },
  copilot: {
    provider: 'copilot',
    from: '1.0.34',
    to: '1.0.35',
    branch: 'agents/copilot-1.0.35',
    packages: [{ name: '@github/copilot-sdk', from: '1.0.34', to: '1.0.35' }],
    extra: { label: 'runtime', from: '1.0.112', to: '1.0.113' }
  }
} as const

type Provider = keyof typeof BUMPS
const PROVIDERS: Provider[] = ['claude', 'codex', 'copilot']

const dirs: string[] = []
const bodies = {} as Record<Provider, string>

/** The PR body as --dry-run prints it: between the `draft:` block and the `would close:` line. */
function body(provider: Provider): string {
  const dir = mkdtempSync(join(tmpdir(), 'dozer-pr-landing-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'bump.json'), JSON.stringify(BUMPS[provider]))
  writeFileSync(join(dir, 'done'), ['npm ci', 'typecheck', 'test', 'build', 'package', 'bundle check', 'smoke'].map((k) => `${k}\n`).join(''))
  const r = spawnSync(
    'node',
    [
      SCRIPT,
      'open',
      '--bump', join(dir, 'bump.json'),
      '--done', join(dir, 'done'),
      '--ci', 'success',
      '--probe', 'success',
      '--run-url', 'https://github.com/x/y/actions/runs/5',
      ...(provider === 'claude' ? ['--tripwire', 'success'] : []),
      '--dry-run'
    ],
    { encoding: 'utf8', env: { ...process.env, AGENTS_BUMP_GH: FAKE_GH, FAKE_GH_LOG: join(dir, 'gh.log') } }
  )
  expect(r.stderr).toBe('')
  expect(r.status).toBe(0)
  return r.stdout.slice(r.stdout.indexOf('\n\n') + 2, r.stdout.lastIndexOf('\nwould close: '))
}

beforeAll(() => {
  chmodSync(FAKE_GH, 0o755)
  for (const p of PROVIDERS) bodies[p] = body(p)
})
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('agents-pr.mjs body: how the bump lands (slice 242)', () => {
  it('links the bump merge workflow and the bump-reread skill in the Claude body', () => {
    expect(bodies.claude).toContain('## How this lands')
    expect(bodies.claude).toContain(MERGE_LINK)
    expect(bodies.claude).toContain(REREAD_LINK)
  })

  it('links the bump merge workflow, and no re-read, in the Codex and Copilot bodies', () => {
    for (const p of ['codex', 'copilot'] as const) {
      expect(bodies[p]).toContain('## How this lands')
      expect(bodies[p]).toContain(MERGE_LINK)
      expect(bodies[p]).not.toContain('bump-reread')
    }
  })

  it('has no checklist line and no "Before you merge" in any of the three bodies', () => {
    for (const p of PROVIDERS) {
      expect(bodies[p].split('\n').filter((l) => l.startsWith('- [ ] '))).toEqual([])
      expect(bodies[p]).not.toContain('Before you merge')
    }
  })

  it('says in the Claude tripwire note that the automated re-read updates the test', () => {
    expect(bodies.claude).toContain('the automated re-read updates it (decision 2606)')
  })

  it('ends all three bodies with the Decision 6 line', () => {
    for (const p of PROVIDERS) expect(bodies[p].trimEnd().endsWith(DECISION_6)).toBe(true)
  })

  it('writes the section exactly, with the re-read line after a blank line for Claude only', () => {
    const lands = `## How this lands\n\nNothing to check by hand (decisions 2600-2604, 2614). When every gate holds on the head, the bump autopilot starts the [bump merge workflow](${MERGE_LINK}), which merges it with the Dozer App. A gate that fails leaves the PR for waldo, with the reasons in a comment of that workflow.\n\n`
    const reread = `The SDK is re-read first by the [bump-reread skill](${REREAD_LINK}): one commit on this branch, then the status \`dozer/claude-reread\`.\n\n`
    const section = (p: Provider): string => bodies[p].slice(bodies[p].indexOf('## How this lands'))
    expect(section('claude')).toBe(`${lands}${reread}${DECISION_6}\n`)
    for (const p of ['codex', 'copilot'] as const) expect(section(p)).toBe(`${lands}${DECISION_6}\n`)
  })
})
