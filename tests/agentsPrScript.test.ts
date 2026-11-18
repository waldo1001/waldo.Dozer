import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

// Slice 86b: scripts/agents-pr.mjs with the fake gh of tests/fakes/fakeGh.mjs. No real gh, no GitHub.
const root = resolve(__dirname, '..')
const SCRIPT = resolve(root, 'scripts/agents-pr.mjs')
const FAKE_GH = resolve(root, 'tests/fakes/fakeGh.mjs')
const USAGE =
  'usage: node scripts/agents-pr.mjs pending --check <check.json> | open --bump <bump.json> --done <file> --ci <outcome> --probe <outcome> --run-url <url> [--tripwire <outcome>] [--dry-run]'
const KEYS = ['npm ci', 'typecheck', 'test', 'build', 'package', 'bundle check', 'smoke']
const RUN_URL = 'https://github.com/x/y/actions/runs/5'

beforeAll(() => chmodSync(FAKE_GH, 0o755))

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const BUMPS = {
  claude: {
    provider: 'claude',
    changed: true,
    from: '0.3.318',
    to: '0.3.327',
    branch: 'agents/claude-0.3.327',
    packages: [{ name: '@anthropic-ai/claude-agent-sdk', from: '0.3.318', to: '0.3.327' }],
    extra: { label: 'bundled CLI', from: '2.1.318', to: '2.1.327' }
  },
  codex: {
    provider: 'codex',
    changed: true,
    from: '0.169.0',
    to: '0.170.0',
    branch: 'agents/codex-0.170.0',
    packages: [{ name: '@openai/codex', from: '0.169.0', to: '0.170.0' }]
  },
  copilot: {
    provider: 'copilot',
    changed: true,
    from: '1.0.34',
    to: '1.0.35',
    branch: 'agents/copilot-1.0.35',
    packages: [
      { name: '@github/copilot-sdk', from: '1.0.34', to: '1.0.35' },
      { name: '@github/copilot-sdk-darwin-arm64', from: '1.0.34', to: '1.0.35' }
    ],
    extra: { label: 'runtime', from: '1.0.112', to: '1.0.113' }
  }
} as const

interface Run {
  status: number | null
  stdout: string
  stderr: string
  calls: { args: string[]; body?: string }[]
}

function run(args: string[], env: Record<string, string> = {}): Run {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-agents-pr-'))
  dirs.push(dir)
  const log = join(dir, 'gh.log')
  const r = spawnSync('node', [SCRIPT, ...args.map((a) => a.replace('<dir>', dir))], {
    encoding: 'utf8',
    env: { ...process.env, AGENTS_BUMP_GH: FAKE_GH, FAKE_GH_LOG: log, ...env }
  })
  const calls = existsSync(log)
    ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : []
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls }
}

/** Runs `open` for a provider with fixture files under a fresh scratch dir. */
function open(provider: keyof typeof BUMPS, opts: { done?: string[]; ci?: string; probe?: string; tripwire?: string | null; dry?: boolean; env?: Record<string, string> } = {}): Run {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-agents-pr-in-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'bump.json'), JSON.stringify(BUMPS[provider]))
  writeFileSync(join(dir, 'done'), (opts.done ?? KEYS).map((k) => `${k}\n`).join(''))
  return run(
    [
      'open',
      '--bump', join(dir, 'bump.json'),
      '--done', join(dir, 'done'),
      '--ci', opts.ci ?? 'success',
      '--probe', opts.probe ?? 'success',
      '--run-url', RUN_URL,
      // D2: claude needs --tripwire; the other providers ignore it.
      ...(opts.tripwire === null ? [] : provider === 'claude' || opts.tripwire !== undefined ? ['--tripwire', opts.tripwire ?? 'success'] : []),
      ...(opts.dry ? ['--dry-run'] : [])
    ],
    opts.env
  )
}

const created = (r: Run) => r.calls.find((c) => c.args[0] === 'pr' && c.args[1] === 'create')

function pending(check: { provider: string; pinned: string; latest: string; status: string }[], env: Record<string, string> = {}): Run {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-agents-pr-in-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'check.json'), JSON.stringify({ providers: check }))
  return run(['pending', '--check', join(dir, 'check.json')], env)
}

const CLAUDE_BEHIND = { provider: 'claude', pinned: '0.3.318', latest: '0.3.327', status: 'behind' }
const CODEX_BEHIND = { provider: 'codex', pinned: '0.169.0', latest: '0.170.0', status: 'behind' }
const COPILOT_CURRENT = { provider: 'copilot', pinned: '1.0.34', latest: '1.0.34', status: 'current' }
const CHECK = [CLAUDE_BEHIND, CODEX_BEHIND, COPILOT_CURRENT]

describe('agents-pr.mjs pending', () => {
  it('drops a provider whose newest version already has an open PR and says so on stderr', () => {
    const r = pending(CHECK, { FAKE_GH_PRS: JSON.stringify([{ number: 12, headRefName: 'agents/claude-0.3.327' }]) })
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual(['codex'])
    expect(r.stderr).toContain('claude: already proposed: #12')
  })

  it('lists every provider that is behind when nothing is open', () => {
    const r = pending(CHECK)
    expect(JSON.parse(r.stdout)).toEqual(['claude', 'codex'])
  })

  it('prints [] when every provider is current', () => {
    const r = pending([{ ...CLAUDE_BEHIND, latest: '0.3.318', status: 'current' }, COPILOT_CURRENT])
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('[]')
  })

  it('drops a provider whose newest version already has a remote branch, even with no open PR (D4, a declined version)', () => {
    const r = pending(CHECK, { FAKE_GH_BRANCHES: 'main\nagents/claude-0.3.327\nagents/codex-0.169.5' })
    expect(JSON.parse(r.stdout)).toEqual(['codex'])
    expect(r.stderr).toContain('claude: already proposed: branch agents/claude-0.3.327 exists')
  })

  it('lists branches with gh api, paginated, names only (D4)', () => {
    const r = pending(CHECK)
    const api = r.calls.find((c) => c.args[0] === 'api')!
    expect(api.args).toEqual(['api', 'repos/{owner}/{repo}/branches', '--paginate', '--jq', '.[].name'])
  })

  it('names the open PR, not the branch, when both exist (D4)', () => {
    const r = pending(CHECK, {
      FAKE_GH_PRS: JSON.stringify([{ number: 12, headRefName: 'agents/claude-0.3.327' }]),
      FAKE_GH_BRANCHES: 'agents/claude-0.3.327'
    })
    expect(r.stderr).toContain('claude: already proposed: #12')
    expect(r.stderr).not.toContain('branch agents')
  })

  it('exits 1 with gh stderr when the branch listing fails (D4)', () => {
    const r = pending(CHECK, { FAKE_GH_FAIL: 'api' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('fake gh: api failed')
  })

  it('does not treat an open PR for an older version as proposed', () => {
    const r = pending(CHECK, { FAKE_GH_PRS: JSON.stringify([{ number: 3, headRefName: 'agents/claude-0.3.320' }]) })
    expect(JSON.parse(r.stdout)).toEqual(['claude', 'codex'])
  })
})

describe('agents-pr.mjs open', () => {
  it('opens a non-draft PR with the title when every check passed', () => {
    const r = open('claude')
    expect(r.status).toBe(0)
    const c = created(r)!
    expect(c.args).not.toContain('--draft')
    expect(c.args.slice(0, 8)).toEqual(['pr', 'create', '--base', 'main', '--head', 'agents/claude-0.3.327', '--title', 'Agents: Claude 0.3.318 -> 0.3.327'])
    expect(c.body).toContain('| npm ci | pass |')
    expect(c.body).toContain('| smoke | pass |')
    expect(c.body).toContain('| probe argv-secrets | pass |')
  })

  it('opens a draft naming the failed step, and marks the later steps not run', () => {
    const r = open('claude', { done: KEYS.slice(0, 2), ci: 'failure', probe: 'success' })
    const c = created(r)!
    expect(c.args).toContain('--draft')
    expect(c.body).toContain('| typecheck | pass |')
    expect(c.body).toContain('| test | fail |')
    expect(c.body).toContain('| build | not run |')
    expect(c.body).toContain('| smoke | not run |')
  })

  it('writes the exact body layout for claude, with the tripwire note and the checklist', () => {
    const body = created(open('claude'))!.body!
    expect(body.startsWith('## Claude 0.3.318 -> 0.3.327\n\n| Package | From | To |\n|---|---|---|\n| `@anthropic-ai/claude-agent-sdk` | 0.3.318 | 0.3.327 |\n\nbundled CLI: 2.1.318 -> 2.1.327\n\n')).toBe(true)
    expect(body).toContain(
      'Changelog: https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.327 · https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md'
    )
    expect(body).toContain(`## Checks ([run](${RUN_URL}))`)
    expect(body).toContain('**Tripwire (P17):** tests/argvSecrets.test.ts "the SDK mapping this model mirrors" fails on every Claude bump by design (decision 80).')
    expect(body).toContain('## Before you merge (test copy, Test-* profile, normal Terminal)')
    expect(body).toContain('- [ ] On a test copy (scripts/build-app-copy.sh, scratch CLAUNES_HOME, Test-* profile): one turn, an approval card, Stop, a resume after a restart, the / menu, the usage meter.')
    expect(body.trimEnd().endsWith('Decision 6: nothing here reaches the app until this is merged and released.')).toBe(true)
  })

  it('has no tripwire note for codex and lists three live probe items', () => {
    const body = created(open('codex'))!.body!
    expect(body).not.toContain('Tripwire')
    const live = body.split('\n').filter((l) => l.startsWith('- [ ] ') && l.includes('--live'))
    expect(live).toEqual([
      '- [ ] `node out/probe/codex.cjs --live "$S"` (from a normal Terminal, scratch $S under /tmp)',
      '- [ ] `node out/probe/codex.cjs --live-sessions "$S"` (from a normal Terminal, scratch $S under /tmp)',
      '- [ ] `node out/probe/codex.cjs --live-setup "$S"` (from a normal Terminal, scratch $S under /tmp)'
    ])
    expect(body).toContain('| probe codex (default mode) | pass |')
    expect(body).toContain('Changelog: https://www.npmjs.com/package/@openai/codex/v/0.170.0 · https://github.com/openai/codex/releases')
    expect(body).not.toContain('bundled CLI')
  })

  it('lists five live probe items and both packages for copilot', () => {
    const body = created(open('copilot'))!.body!
    expect(body).not.toContain('Tripwire')
    const live = body.split('\n').filter((l) => l.startsWith('- [ ] ') && l.includes('--live'))
    expect(live.map((l) => /--live[a-z-]*/.exec(l)![0])).toEqual(['--live', '--live-sessions', '--live-setup', '--live-handover', '--live-image'])
    expect(body).toContain('| `@github/copilot-sdk` | 1.0.34 | 1.0.35 |')
    expect(body).toContain('| `@github/copilot-sdk-darwin-arm64` | 1.0.34 | 1.0.35 |')
    expect(body).toContain('runtime: 1.0.112 -> 1.0.113')
    expect(body).toContain('| probe copilot (default mode) | pass |')
  })

  it('closes only the open PRs of the same provider and says Superseded by the new number', () => {
    const prs = [
      { number: 7, headRefName: 'agents/codex-0.169.5' },
      { number: 8, headRefName: 'agents/claude-0.3.320' }
    ]
    const r = open('codex', { env: { FAKE_GH_PRS: JSON.stringify(prs), FAKE_GH_NEW: '99' } })
    expect(r.status).toBe(0)
    const closes = r.calls.filter((c) => c.args[1] === 'close')
    expect(closes.map((c) => c.args)).toEqual([['pr', 'close', '7', '--comment', 'Superseded by #99.', '--delete-branch']])
  })

  it('does not close anything when the create fails, and exits 1 with gh stderr', () => {
    const prs = [{ number: 7, headRefName: 'agents/codex-0.169.5' }]
    const r = open('codex', { env: { FAKE_GH_PRS: JSON.stringify(prs), FAKE_GH_FAIL: 'create' } })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('fake gh: create failed')
    expect(r.calls.filter((c) => c.args[1] === 'close')).toEqual([])
  })

  it('--dry-run prints DRY RUN, the title, the draft flag, the body and what it would close, and only lists PRs', () => {
    const prs = [{ number: 7, headRefName: 'agents/codex-0.169.5' }]
    const r = open('codex', { dry: true, env: { FAKE_GH_PRS: JSON.stringify(prs) } })
    expect(r.status).toBe(0)
    expect(r.stdout.startsWith('DRY RUN')).toBe(true)
    expect(r.stdout).toContain('Agents: Codex 0.169.0 -> 0.170.0')
    expect(r.stdout).toContain('draft: no')
    expect(r.stdout).toContain('## Codex 0.169.0 -> 0.170.0')
    expect(r.stdout).toContain('would close: #7')
    expect(r.calls.map((c) => c.args.slice(0, 2).join(' '))).toEqual(['pr list'])
  })

  it('--dry-run says would close: none and draft: yes when a check failed', () => {
    const r = open('codex', { dry: true, ci: 'failure', done: ['npm ci'] })
    expect(r.stdout).toContain('draft: yes')
    expect(r.stdout).toContain('would close: none')
  })

  it('claude: the tripwire is its own row after test, and a failed tripwire makes a draft (D2)', () => {
    const ok = created(open('claude'))!.body!
    expect(ok).toContain('| test | pass |\n| tripwire argvSecrets | pass |\n| build | pass |')
    const bad = created(open('claude', { tripwire: 'failure' }))!
    expect(bad.args).toContain('--draft')
    expect(bad.body).toContain('| tripwire argvSecrets | fail |')
  })

  it('claude: a skipped tripwire is not run and a draft (D2)', () => {
    const c = created(open('claude', { tripwire: 'skipped' }))!
    expect(c.args).toContain('--draft')
    expect(c.body).toContain('| tripwire argvSecrets | not run |')
  })

  it('claude without --tripwire is a usage error (D2)', () => {
    const r = open('claude', { tripwire: null })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain(USAGE)
    expect(created(r)).toBeUndefined()
  })

  it('codex and copilot ignore --tripwire: no row, no draft (D2)', () => {
    for (const p of ['codex', 'copilot'] as const) {
      const c = created(open(p, { tripwire: 'failure' }))!
      expect(c.args).not.toContain('--draft')
      expect(c.body).not.toContain('tripwire argvSecrets')
    }
  })

  it('a skipped probe is not run, and the PR is a draft', () => {
    const r = open('codex', { probe: 'skipped' })
    const c = created(r)!
    expect(c.args).toContain('--draft')
    expect(c.body).toContain('| probe codex (default mode) | not run |')
  })

  it('a failed probe shows fail', () => {
    const c = created(open('codex', { probe: 'failure' }))!
    expect(c.args).toContain('--draft')
    expect(c.body).toContain('| probe codex (default mode) | fail |')
  })

  it('a cancelled ci with nothing done marks the first step not run', () => {
    const c = created(open('codex', { ci: 'cancelled', done: [] }))!
    expect(c.args).toContain('--draft')
    expect(c.body).toContain('| npm ci | not run |')
  })

  it('does not leave its temp body file behind', () => {
    const r = open('codex')
    const args = created(r)!.args
    const file = args[args.indexOf('--body-file') + 1] ?? ''
    expect(file).not.toBe('')
    expect(existsSync(file)).toBe(false)
  })
})

describe('agents-pr.mjs usage', () => {
  it.each([[[]], [['frobnicate']], [['pending']], [['open', '--bump', 'x']], [['pending', '--check', 'x', '--bogus']]])('%j exits 2 with the usage line', (args) => {
    const r = run(args)
    expect(r.status).toBe(2)
    expect(r.stderr).toContain(USAGE)
    expect(r.calls).toEqual([])
  })
})
