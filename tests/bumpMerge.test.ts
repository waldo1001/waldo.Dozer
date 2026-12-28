import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { alreadyReported, commentBody, mergeVerdict, providerOf } from '../scripts/lib/bumpMerge.mjs'
import type { PinFacts, PrFacts, Run, Status } from '../scripts/lib/bumpMerge.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

const SHA = 'a'.repeat(40)
const MERGE_BASE = 'c'.repeat(40)
const OLD = 'b'.repeat(40)
const SDK = '@anthropic-ai/claude-agent-sdk'
const ARGV = 'src/main/setups/argv.ts'
const BINARY = 'src/main/codex/binary.ts'
const RUNTIME = 'src/main/copilot/runtime.ts'
const PIN = 'docs/codex-protocol/VERSION'
const SCOPE = 'docs/codex-protocol/scope.json'
const CODEX_BRANCH = 'agents/codex-0.180.0'
const CODEX_TITLE = 'Agents: Codex 0.178.0 -> 0.180.0'

// Small but faithful package.json and lock: the shapes of the real bump PRs 178 (Claude) and 179 (Codex).
const url = (name: string, v: string): string => `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${v}.tgz`
interface Versions { claude: string; codex: string; copilot: string; react: string }
const OLD_V: Versions = { claude: '0.3.355', codex: '0.178.0', copilot: '1.0.34', react: '19.3.1' }
const manifests = (over: Partial<Versions> = {}) => {
  const v = { ...OLD_V, ...over }
  const alias = (arch: string): string => `npm:@openai/codex@${v.codex}-darwin-${arch}`
  const pkg = {
    version: '1.2.0',
    scripts: { test: 'node scripts/run-tests.mjs' },
    dependencies: { [SDK]: v.claude, '@github/copilot-sdk': v.copilot, react: v.react },
    optionalDependencies: { '@github/copilot-sdk-darwin-arm64': v.copilot, '@github/copilot-sdk-darwin-x64': v.copilot, '@openai/codex-darwin-arm64': alias('arm64'), '@openai/codex-darwin-x64': alias('x64') }
  }
  const entry = (name: string, version: string) => ({ version, resolved: url(name, version), integrity: `sha512-${Buffer.from(name + version).toString('base64')}` })
  const lock = {
    lockfileVersion: 3,
    packages: {
      '': { version: '1.2.0', dependencies: { ...pkg.dependencies }, optionalDependencies: { ...pkg.optionalDependencies } },
      [`node_modules/${SDK}`]: { ...entry(SDK, v.claude), optionalDependencies: { [`${SDK}-darwin-arm64`]: v.claude } },
      [`node_modules/${SDK}-darwin-arm64`]: entry(`${SDK}-darwin-arm64`, v.claude),
      'node_modules/@github/copilot-sdk': { ...entry('@github/copilot-sdk', v.copilot), optionalDependencies: { '@github/copilot-sdk-darwin-arm64': v.copilot } },
      'node_modules/@github/copilot-sdk-darwin-arm64': entry('@github/copilot-sdk-darwin-arm64', v.copilot),
      'node_modules/@openai/codex-darwin-arm64': { name: '@openai/codex', ...entry('@openai/codex', `${v.codex}-darwin-arm64`) },
      'node_modules/@openai/codex-darwin-x64': { name: '@openai/codex', ...entry('@openai/codex', `${v.codex}-darwin-x64`) },
      'node_modules/react': entry('react', v.react)
    }
  }
  return { pkg, lock }
}
type Manifests = ReturnType<typeof manifests>
const json = (o: unknown): string => JSON.stringify(o, null, 2)
/** The two manifests at main and at the head; `edit` changes the head's before they are written. */
const contentsOf = (over: Partial<Versions>, edit: (head: Manifests) => void = () => {}) => {
  const base = manifests()
  const head = manifests(over)
  edit(head)
  return { 'package.json': { base: json(base.pkg), head: json(head.pkg) }, 'package-lock.json': { base: json(base.lock), head: json(head.lock) } }
}
const NEW_CLAUDE = { claude: '0.3.357' }
const codexContents = () => ({
  ...contentsOf({ codex: '0.180.0' }),
  [BINARY]: { base: "export const PINNED_CODEX_VERSION = '0.178.0'\n", head: "export const PINNED_CODEX_VERSION = '0.180.0'\n" }
})
const BOTH = ['package.json', 'package-lock.json']

const claude = (over: Partial<PrFacts> = {}): PrFacts => ({
  number: 7,
  headPulls: [7],
  baseChanged: false,
  state: 'OPEN',
  isCrossRepository: false,
  author: 'app/github-actions',
  title: 'Agents: Claude 0.3.355 -> 0.3.357',
  headRefName: 'agents/claude-0.3.357',
  baseRefName: 'main',
  headRefOid: SHA,
  files: [...BOTH, 'docs/SDK-FACTS.md', 'tests/argvSecrets.test.ts'],
  argvDiff: '',
  contents: contentsOf(NEW_CLAUDE),
  ...over
})

const FILES: Record<string, string> = { 'ci-mac': 'ci.yml', build: 'ci-x64.yml', windows: 'ci-windows.yml' }
let id = 0
/** One run per workflow file, each holding its jobs. */
const runsFor = (names: string[], conclusion = 'success', branch = 'agents/claude-0.3.357'): Run[] => {
  const byPath = new Map<string, string[]>()
  for (const n of names) {
    const path = `.github/workflows/${FILES[n] ?? 'bump-gates.yml'}`
    byPath.set(path, [...(byPath.get(path) ?? []), n])
  }
  return [...byPath].map(([path, jobs]) => ({ id: ++id, path, event: 'pull_request', pull_requests: [{ number: 7, base: 'main' }], head_branch: branch, head_sha: SHA, status: 'completed', conclusion, jobs: jobs.map((name) => ({ name, status: 'completed', conclusion })) }))
}
const CI = ['ci-mac', 'build', 'windows']
const claudeRuns = (): Run[] => runsFor([...CI, 'bump-probes', 'bump-mock-turn'])
const failJob = (runs: Run[], name: string, conclusion = 'failure'): Run[] => runs.map((r) => ({ ...r, jobs: r.jobs.map((j) => (j.name === name ? { ...j, conclusion } : j)) }))
const status = (creator = 'waldo1001', state = 'success'): Status => ({ id: ++id, context: 'dozer/claude-reread', state, creator })
const judge = (pr: PrFacts, runs = claudeRuns(), statuses = [status()]) => mergeVerdict(pr, runs, statuses)

describe('mergeVerdict', () => {
  it('holds for a Claude bump with all jobs green and the status by waldo1001', () => {
    expect(judge(claude())).toEqual({ ok: true, sha: SHA, provider: 'claude', reasons: [] })
  })

  it('refuses a status created by someone else', () => {
    const v = judge(claude(), claudeRuns(), [status('someone-else')])
    expect(v.ok).toBe(false)
    expect(v.reasons).toEqual(['dozer/claude-reread not set by waldo1001'])
  })

  it('takes the newest status of the context', () => {
    expect(judge(claude(), claudeRuns(), [status(), status('waldo1001', 'failure')]).reasons).toEqual([`dozer/claude-reread is failure on ${SHA}`])
    expect(judge(claude(), claudeRuns(), []).reasons).toEqual(['dozer/claude-reread not set by waldo1001'])
  })

  it('names a file that a bump may not change', () => {
    const v = judge(claude({ files: [...BOTH, 'src/main/sessions/manager.ts'] }))
    expect(v.reasons).toEqual(['src/main/sessions/manager.ts is not a file a claude bump may change'])
  })

  it('refuses a file name that holds a newline', () => {
    const name = 'package.json\npackage-lock.json'
    expect(judge(claude({ files: [...BOTH, name] })).reasons).toEqual([`${name} is not a file a claude bump may change`])
  })

  it('refuses the re-read files on a codex bump', () => {
    const pr = claude({ title: 'Agents: Codex 0.178.0 -> 0.180.0', headRefName: 'agents/codex-0.180.0', files: ['docs/SDK-FACTS.md'] })
    const runs = runsFor([...CI, 'bump-codex-protocol', 'bump-codex-probe'], 'success', 'agents/codex-0.180.0')
    expect(judge(pr, runs, []).reasons).toEqual(['docs/SDK-FACTS.md is not a file a codex bump may change'])
  })

  it('allows only comment changes in argv.ts', () => {
    const diff = (a: string, b: string): string => `@@ -1,2 +1,2 @@\n-${a}\n+${b}\n const x = 1\n`
    const pr = claude({ files: [...BOTH, ARGV], argvDiff: diff('// 0.3.355', '// 0.3.357') })
    expect(judge(pr).ok).toBe(true)
    expect(judge({ ...pr, argvDiff: diff("const k = '--a'", "const k = '--b'") }).reasons).toEqual([`${ARGV} changes more than comments`])
    expect(judge({ ...pr, argvDiff: null }).ok).toBe(false)
  })

  it('wants the run of ci-mac on this very commit', () => {
    const runs = claudeRuns().map((r) => (r.path.endsWith('/ci.yml') ? { ...r, head_sha: OLD } : r))
    expect(judge(claude(), runs).reasons).toEqual([`ci-mac not green on ${SHA}`])
  })

  it('takes the latest run of a workflow: a failed later run after a success is not ok', () => {
    const earlier = claudeRuns()
    const later = failJob(runsFor(['bump-probes', 'bump-mock-turn']), 'bump-probes')
    expect(judge(claude(), [...later, ...earlier]).reasons).toEqual([`bump-probes not green on ${SHA}`])
  })

  it('refuses a job of the right name from another workflow, or no run at all', () => {
    const forged = claudeRuns().map((r) => (r.path.endsWith('/ci.yml') ? { ...r, path: '.github/workflows/evil.yml' } : r))
    expect(judge(claude(), forged).reasons).toEqual([`ci-mac not green on ${SHA}`])
    expect(judge(claude(), claudeRuns().filter((r) => !r.path.endsWith('/ci-windows.yml'))).reasons).toEqual([`windows not green on ${SHA}`])
  })

  describe('which runs count', () => {
    const as = (event: string, pull_requests: Run['pull_requests']): Run[] => claudeRuns().map((r) => (r.path.endsWith('/ci.yml') ? { ...r, event, pull_requests } : r))
    const refused = [`ci-mac not green on ${SHA}`]

    it.each([
      ['whose PR has another base', [{ number: 7, base: 'evil' }]],
      ['of another PR', [{ number: 8, base: 'main' }]],
      ['with no PR', []],
      ['shared with an open PR of another base', [{ number: 7, base: 'main' }, { number: 8, base: 'evil' }]]
    ])('refuses a passing pull_request run %s', (_, prs) => {
      expect(judge(claude(), as('pull_request', prs)).reasons).toEqual(refused)
    })

    it('takes the newest run that counts, not a newer one that does not', () => {
      const failed = failJob(claudeRuns(), 'ci-mac')
      const forged = as('pull_request', [{ number: 7, base: 'evil' }]).filter((r) => r.path.endsWith('/ci.yml'))
      expect(judge(claude(), [...failed, ...forged]).reasons).toEqual(refused)
    })

    it('counts a workflow_dispatch or push run of the head, and no other event', () => {
      for (const event of ['workflow_dispatch', 'push']) expect(judge(claude(), as(event, [])).reasons).toEqual([])
      expect(judge(claude(), as('pull_request_target', [{ number: 7, base: 'main' }])).reasons).toEqual(refused)
    })
  })

  it('does not count a skipped job', () => {
    expect(judge(claude(), failJob(claudeRuns(), 'build', 'skipped')).reasons).toEqual([`build not green on ${SHA}`])
  })

  it('waits while any run of the head is queued or in progress', () => {
    const extra: Run = { id: ++id, path: '.github/workflows/other.yml', event: 'push', pull_requests: [], head_branch: 'x', head_sha: SHA, status: 'in_progress', conclusion: null, jobs: [] }
    expect(judge(claude(), [...claudeRuns(), extra]).reasons).toEqual(['.github/workflows/other.yml still in_progress'])
  })

  it('refuses a fork, another author, another base, a closed PR and a branch that is no bump', () => {
    const check = (over: Partial<PrFacts>): string[] => judge(claude(over), runsFor([...CI, 'bump-probes', 'bump-mock-turn'], 'success', over.headRefName)).reasons
    expect(check({ isCrossRepository: true })).toEqual(['the PR comes from another repository'])
    expect(check({ author: 'waldo1001' })).toEqual(['author waldo1001 is not app/github-actions'])
    expect(check({ baseRefName: 'dev' })).toEqual(['base dev is not main'])
    expect(check({ state: 'CLOSED' })).toEqual(['the PR is not open (CLOSED)'])
    expect(check({ headRefName: 'feat/x' })).toEqual(['branch feat/x is not a bump branch'])
  })

  it.each(['Agents: Claude 0.3.355 -> 0.3.357 [skip ci]', 'agents: Claude 1 -> 2', 'Fix things', 'Agents: Claude 1 -> 2\nmore'])('refuses the title %j', (title) => {
    expect(judge(claude({ title })).reasons).toEqual(['the title is not "Agents: <Claude|Codex|Copilot> <from> -> <to>"'])
  })

  it('refuses a PR with no file', () => {
    expect(judge(claude({ files: [] })).reasons).toEqual(['the PR changes no file'])
  })

  it('knows the provider from the branch', () => {
    expect(providerOf('agents/copilot-1.2.3')).toBe('copilot')
    expect(providerOf('agents/codex-0.1.0-beta.1')).toBe('codex')
    expect(providerOf('agents/claude-')).toBeNull()
    expect(providerOf('agents/claude-1/evil')).toBeNull()
  })

  const copilot = (over: Partial<PrFacts> = {}): PrFacts =>
    claude({ title: 'Agents: Copilot 1.0.34 -> 1.0.35', headRefName: 'agents/copilot-1.0.35', files: [...BOTH, RUNTIME], contents: { ...contentsOf({ copilot: '1.0.35' }), [RUNTIME]: runtime('1.0.35', '1.0.113') }, ...over })
  const runtime = (sdk: string, cli: string) => ({
    base: "export const PINNED_COPILOT_SDK_VERSION = '1.0.34'\nexport const PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'\nconst a = 1\n",
    head: `export const PINNED_COPILOT_SDK_VERSION = '${sdk}'\nexport const PINNED_COPILOT_RUNTIME_VERSION = '${cli}'\nconst a = 1\n`
  })

  it('wants the probe of a Copilot bump', () => {
    expect(judge(copilot(), runsFor([...CI, 'bump-copilot-probe'], 'success', 'agents/copilot-1.0.35'), []).reasons).toEqual([])
    expect(judge(copilot(), runsFor(CI, 'success', 'agents/copilot-1.0.35'), []).reasons).toEqual([`bump-copilot-probe not green on ${SHA}`])
  })

  describe('content gate', () => {
    const PKG = 'package.json changes more than the claude versions'
    const LOCK = 'package-lock.json changes more than the claude versions'
    const withHead = (edit: (head: Manifests) => void): string[] => judge(claude({ contents: contentsOf(NEW_CLAUDE, edit) })).reasons

    it('passes a pure bump of each provider', () => {
      expect(judge(claude()).reasons).toEqual([])
      const codex = claude({
        title: 'Agents: Codex 0.178.0 -> 0.180.0',
        headRefName: 'agents/codex-0.180.0',
        files: [...BOTH, BINARY],
        contents: {
          // npm writes a mirror of an optional package into the root `dependencies` of the lock (PRs 105 and 179).
          ...contentsOf({ codex: '0.180.0' }, (h) => {
            Object.assign(h.lock.packages['']!.dependencies, { '@openai/codex-darwin-x64': h.pkg.optionalDependencies['@openai/codex-darwin-x64'] })
          }),
          [BINARY]: { base: "export const PINNED_CODEX_VERSION = '0.178.0'\n", head: "export const PINNED_CODEX_VERSION = '0.180.0'\n" }
        }
      })
      expect(judge(codex, runsFor([...CI, 'bump-codex-protocol', 'bump-codex-probe'], 'success', 'agents/codex-0.180.0'), []).reasons).toEqual([])
    })

    it('refuses a downgrade, and compares numbers, not text', () => {
      const down = judge(claude({ contents: contentsOf({ claude: '0.3.354' }) })).reasons
      expect(down).toContain(`${SDK} does not go up: 0.3.355 -> 0.3.354`)
      expect(judge(claude({ contents: contentsOf({ claude: '0.3.1000' }) })).reasons).toEqual([])
      expect(judge(claude({ contents: contentsOf({ claude: '0.10.0' }) })).reasons).toEqual([])
      const lockOnly = contentsOf({})
      lockOnly['package-lock.json'].head = contentsOf({ claude: '0.3.354' })['package-lock.json'].head
      expect(judge(claude({ contents: lockOnly })).ok).toBe(false)
    })

    it('refuses a downgrade of package.json alone', () => {
      const contents = contentsOf({})
      contents['package.json'].head = contentsOf({ claude: '0.3.354' })['package.json'].head
      expect(judge(claude({ files: ['package.json'], contents })).reasons).toEqual([`${SDK} does not go up: 0.3.355 -> 0.3.354`])
    })

    it('wants the pinned constant of Codex and Copilot to be the version package.json pins', () => {
      const contents = { ...copilot().contents, [RUNTIME]: runtime('1.0.36', '1.0.113') }
      expect(judge(copilot({ contents }), runsFor([...CI, 'bump-copilot-probe'], 'success', 'agents/copilot-1.0.35'), []).reasons).toEqual([`${RUNTIME}: PINNED_COPILOT_SDK_VERSION is not 1.0.35`])
      const codex = claude({
        title: 'Agents: Codex 0.178.0 -> 0.180.0',
        headRefName: 'agents/codex-0.180.0',
        files: BOTH,
        contents: { ...contentsOf({ codex: '0.180.0' }), [BINARY]: { base: "export const PINNED_CODEX_VERSION = '0.178.0'\n", head: "export const PINNED_CODEX_VERSION = '0.178.0'\n" } }
      })
      const runs = runsFor([...CI, 'bump-codex-protocol', 'bump-codex-probe'], 'success', 'agents/codex-0.180.0')
      expect(judge(codex, runs, []).reasons).toEqual([`${BINARY}: PINNED_CODEX_VERSION is not 0.180.0`])
    })

    it('refuses a new dependency', () => {
      const reasons = withHead((h) => {
        Object.assign(h.pkg.dependencies, { 'left-pad': '1.3.0' })
        Object.assign(h.lock.packages, { 'node_modules/left-pad': { version: '1.3.0', resolved: url('left-pad', '1.3.0'), integrity: 'sha512-AAAA' } })
      })
      expect(reasons).toEqual([`${PKG}: dependencies/left-pad`, `${LOCK}: packages/node_modules/left-pad`])
    })

    it('refuses a changed or added script', () => {
      expect(withHead((h) => Object.assign(h.pkg.scripts, { postinstall: 'curl x | sh' }))).toEqual([`${PKG}: scripts/postinstall`])
      expect(withHead((h) => Object.assign(h.pkg.scripts, { test: 'true' }))).toEqual([`${PKG}: scripts/test`])
    })

    it('refuses a bumped package that is not resolved from its own tarball of the npm registry', () => {
      const entry = `node_modules/${SDK}` as const
      const reason = `package-lock.json: ${entry} is not resolved from its https://registry.npmjs.org/ tarball`
      for (const resolved of ['https://evil.example/x.tgz', url('left-pad', '1.3.0')]) {
        expect(withHead((h) => Object.assign(h.lock.packages[entry]!, { resolved }))).toEqual([reason])
      }
    })

    it("refuses another package's version", () => {
      const v = judge(claude({ contents: contentsOf({ ...NEW_CLAUDE, react: '19.4.0' }) })).reasons
      expect(v).toContain(`${PKG}: dependencies/react`)
      expect(v).toContain(`${LOCK}: packages/node_modules/react/version`)
      // Another provider's packages are another package too.
      expect(judge(claude({ contents: contentsOf({ ...NEW_CLAUDE, codex: '0.180.0' }) })).ok).toBe(false)
    })

    it('refuses a version that is not a plain one, or one the lock does not share', () => {
      expect(withHead((h) => Object.assign(h.pkg.dependencies, { [SDK]: 'git+https://evil.example/x.git' }))).toContain(`${PKG}: dependencies/${SDK}`)
      expect(withHead((h) => Object.assign(h.lock.packages[`node_modules/${SDK}`]!, { version: '9.9.9' }))).toContain(`${LOCK}: packages/node_modules/${SDK}/version`)
    })

    it('refuses other keys of a bumped entry', () => {
      const reasons = withHead((h) => Object.assign(h.lock.packages[`node_modules/${SDK}`]!, { hasInstallScript: true }))
      expect(reasons).toEqual([`${LOCK}: packages/node_modules/${SDK}/hasInstallScript`])
    })

    it('refuses code in a pinned-version file, and the file of another provider', () => {
      const contents = { ...copilot().contents, [RUNTIME]: { base: runtime('1.0.35', '1.0.113').base, head: `${runtime('1.0.35', '1.0.113').head}process.exit(1)\n` } }
      expect(judge(copilot({ contents }), runsFor([...CI, 'bump-copilot-probe'], 'success', 'agents/copilot-1.0.35'), []).reasons).toEqual([`${RUNTIME} changes more than its pinned version`])
      const other = claude({ files: [...BOTH, RUNTIME], contents: { ...contentsOf(NEW_CLAUDE), [RUNTIME]: runtime('1.0.35', '1.0.113') } })
      expect(judge(other).reasons).toEqual([`${RUNTIME} changes more than its pinned version`])
    })

    it('refuses a gated file that was not read', () => {
      expect(judge(claude({ contents: {} })).reasons).toEqual(['package.json was not read', 'package-lock.json was not read'])
    })
  })

  // Slice 237 (decisions 2656, 2657): the protocol diff waldo approved, pinned by one commit on top.
  describe('the pin commit of a Codex bump', () => {
    const pin = (over: Partial<PinFacts> = {}): PinFacts => ({ headParents: [OLD], headFiles: [PIN], pinVersion: '0.180.0', binaryVersion: '0.180.0', approved: true, foreign: [], ...over })
    const codex = (over: Partial<PrFacts> = {}): PrFacts =>
      claude({ title: CODEX_TITLE, headRefName: CODEX_BRANCH, files: [...BOTH, BINARY, PIN], contents: codexContents(), ...over })
    const codexRuns = (names = [...CI, 'bump-codex-protocol', 'bump-codex-probe']): Run[] => runsFor(names, 'success', CODEX_BRANCH)

    it('passes a green Codex bump with a good pin', () => {
      expect(judge(codex({ pin: pin() }), codexRuns(), [])).toEqual({ ok: true, sha: SHA, provider: 'codex', reasons: [] })
    })

    it('wants the pin commit read', () => {
      expect(judge(codex(), codexRuns(), []).reasons).toEqual(['the pin commit was not read'])
      expect(judge(codex({ pin: null }), codexRuns(), []).reasons).toEqual(['the pin commit was not read'])
    })

    it('gives the reason the pin commit is refused for, once', () => {
      const files = [...BOTH, BINARY, PIN, 'docs/codex-protocol/files.sha256']
      expect(judge(codex({ files, pin: pin({ approved: false }) }), codexRuns(), []).reasons).toEqual(['waldo approved neither the pin commit nor the commit before it'])
    })

    it('still wants the protocol and probe gates on the head', () => {
      expect(judge(codex({ pin: pin() }), codexRuns([...CI, 'bump-codex-probe']), []).reasons).toEqual([`bump-codex-protocol not green on ${SHA}`])
    })

    it('still refuses any other file of a codex bump', () => {
      const files = [...BOTH, BINARY, PIN, 'src/main/sessions/manager.ts']
      expect(judge(codex({ files, pin: pin() }), codexRuns(), []).reasons).toEqual(['src/main/sessions/manager.ts is not a file a codex bump may change'])
    })

    it('refuses the same file on a Claude bump', () => {
      expect(judge(claude({ files: [...BOTH, PIN], pin: pin() })).reasons).toEqual([`${PIN} is not a file a claude bump may change`])
    })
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
describe('scripts/bump-merge.mjs', { timeout: 120_000 }, () => {
  const script = resolve(__dirname, '../scripts/bump-merge.mjs')
  type Commit = { parents?: string[]; files?: [string, string | null][]; dismissedBy?: string | null; approvedOn?: string }
  type TreeEntry = { path: string; mode: string; type: string }
  /** The pin folder of a good head, as git lists it. */
  const PIN_TREE: TreeEntry[] = [
    ...['VERSION', 'files.sha256', 'scope.json', 'v2/A.ts'].map((path) => ({ path, mode: '100644', type: 'blob' })),
    { path: 'v2', mode: '040000', type: 'tree' }
  ]
  // `codex`: a Codex bump instead of the Claude one; with a `commit`, its head is the pin commit of slice 237.
  const fixture = (opts: { prFails?: boolean; extraFile?: string; mainMoved?: boolean; otherPr?: number; events?: string[]; runBranch?: string; codex?: boolean; commit?: Commit; extra?: TreeEntry[]; truncated?: boolean; scope?: string } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'bump-merge-'))
    const gh = join(dir, 'gh.mjs')
    const posted = join(dir, 'posted.json')
    const calls = join(dir, 'calls.txt')
    const title = opts.codex ? CODEX_TITLE : 'Agents: Claude 0.3.355 -> 0.3.357'
    const headRefName = opts.codex ? CODEX_BRANCH : 'agents/claude-0.3.357'
    const pr = { state: 'OPEN', isCrossRepository: false, author: { login: 'app/github-actions' }, title, headRefName, headRefOid: SHA, baseRefName: 'main' }
    const base = opts.codex ? runsFor([...CI, 'bump-codex-protocol', 'bump-codex-probe'], 'success', CODEX_BRANCH) : claudeRuns()
    const runs = base.map((r) => (opts.runBranch && r.path.endsWith('/ci.yml') ? { ...r, head_branch: opts.runBranch } : r))
    const commit = opts.commit
    const commitFiles: [string, string | null][] = commit ? (commit.files ?? [[PIN, null], ['docs/codex-protocol/files.sha256', null]]) : []
    const pin = (line: string) => ({ base: line, head: line })
    const contents: Record<string, { base: string; head: string }> = {
      ...contentsOf(NEW_CLAUDE),
      [BINARY]: pin("export const PINNED_CODEX_VERSION = '0.178.0'\n"),
      [RUNTIME]: pin("export const PINNED_COPILOT_SDK_VERSION = '1.0.34'\n")
    }
    if (opts.codex) Object.assign(contents, codexContents(), { [PIN]: { base: '0.178.0\n', head: '0.180.0\n' } })
    contents[SCOPE] = pin(opts.scope ?? '{"names":[],"files":["v2/A.ts"]}\n')
    const files = [...BOTH, ...(opts.codex ? [BINARY] : []), ...commitFiles.map(([f]) => f), ...(opts.extraFile ? [opts.extraFile] : [])]
    // main went on after the bump branch was cut: a release and a new pin.
    const moved = Object.fromEntries(Object.entries(contents).map(([f, c]) => [f, c.base.replaceAll('"1.2.0"', '"1.3.0"').replaceAll('"react": "19.3.1"', '"react": "19.3.1", "rolldown": "1.2.16"')]))
    const data = {
      mergeBase: MERGE_BASE,
      pulls: [7, ...(opts.otherPr ? [opts.otherPr] : [])].join('\n'),
      events: (opts.events ?? ['labeled']).map((e) => JSON.stringify(e)).join('\n'),
      moved: opts.mainMoved ? moved : {},
      pr,
      files: files.map((f) => JSON.stringify([f, null])).join('\n'),
      runs: runs.map(({ jobs: _jobs, ...r }) => JSON.stringify(r)).join('\n'),
      jobs: Object.fromEntries(runs.map((r) => [r.id, r.jobs.map((j) => JSON.stringify(j)).join('\n')])),
      statuses: JSON.stringify(status()),
      contents,
      tree: JSON.stringify({ sha: SHA, tree: [...PIN_TREE, ...(opts.extra ?? [])], truncated: opts.truncated ?? false }),
      parents: (commit?.parents ?? [OLD]).join('\n'),
      commitFiles: commitFiles.map((f) => JSON.stringify(f)).join('\n'),
      // The pin push dismissed waldo's approval of the parent (ruleset: dismiss_stale_reviews_on_push).
      // `approvedOn` (slice 244): instead, one approval of that commit that nothing dismissed, and no review of the parent.
      reviews: JSON.stringify({ id: 11, login: 'waldo1001', state: commit?.approvedOn ? 'APPROVED' : 'DISMISSED', commit_id: commit?.approvedOn ?? OLD, submitted_at: '2026-12-25T10:00:00Z' }),
      dismissals: JSON.stringify({ review_id: 11, state: 'approved', dismissal_commit_id: commit?.dismissedBy === undefined ? SHA : commit.dismissedBy })
    }
    writeFileSync(
      gh,
      `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
const d = ${JSON.stringify(data)}
const a = process.argv.slice(2).join(' ')
const posted = ${JSON.stringify(posted)}
appendFileSync(${JSON.stringify(calls)}, a + '\\n')
const content = /contents\\/(\\S+)\\?ref=(\\S+)/.exec(a)
if (a.startsWith('pr view')) { if (${opts.prFails ?? false}) { console.error('no such PR'); process.exit(1) } console.log(JSON.stringify(d.pr)) }
else if (content) process.stdout.write(content[2] === 'main' ? (d.moved[content[1]] ?? d.contents[content[1]].base) : d.contents[content[1]][content[2] === d.mergeBase ? 'base' : 'head'])
else if (a.includes('.merge_base_commit.sha')) console.log(d.mergeBase)
else if (a.includes('/git/trees/${SHA}:docs/codex-protocol?recursive=1')) console.log(d.tree)
else if (a.includes('/compare/main...${SHA}')) console.log(d.files)
else if (a.includes('/jobs')) console.log(d.jobs[/runs\\/(\\d+)\\/jobs/.exec(a)[1]])
else if (a.includes('/actions/runs?head_sha=${SHA}')) console.log(d.runs)
else if (a.includes('/pulls?head={owner}:' + encodeURIComponent(d.pr.headRefName) + '&state=all')) console.log(d.pulls)
else if (a.includes('/pulls/7/reviews')) console.log(d.reviews)
else if (a.includes('/issues/7/events') && a.includes('review_dismissed')) console.log(d.dismissals)
else if (a.includes('/issues/7/events')) console.log(d.events)
else if (a.includes('/commits/${SHA} ')) console.log(a.includes('.parents') ? d.parents : d.commitFiles)
else if (a.includes('/statuses')) console.log(d.statuses)
else if (a.includes('-X POST') && a.includes('/issues/7/comments')) appendFileSync(posted, JSON.stringify(process.argv.at(-1).slice('body='.length)) + '\\n')
else if (a.includes('/issues/7/comments')) process.stdout.write(existsSync(posted) ? readFileSync(posted, 'utf8') : '')
else { console.error('unexpected ' + a); process.exit(1) }
`
    )
    return { dir, gh, posted, title, calls }
  }
  /** What only the pin of a Codex bump makes the command ask. */
  const PIN_ASKS = [`/commits/${SHA} `, 'contents/docs/codex-protocol/VERSION', '/pulls/7/reviews', 'review_dismissed', `/git/trees/${SHA}:docs/codex-protocol`, 'contents/docs/codex-protocol/scope.json']
  const asked = (calls: string): string[] => PIN_ASKS.filter((route) => readFileSync(calls, 'utf8').includes(route))
  const env = (gh: string, extra: Record<string, string> = {}) => ({ ...process.env, BUMP_MERGE_GH: gh, GITHUB_OUTPUT: '', ...extra })
  const verdict = (gh: string, out: string): unknown => JSON.parse(execFileSync(process.execPath, [script, 'verdict', '--pr', '7'], { encoding: 'utf8', env: env(gh, { GITHUB_OUTPUT: out }) }))

  it('prints the verdict and writes the outputs with the judged title, exit 0', () => {
    const { dir, gh, title } = fixture()
    const out = join(dir, 'output')
    expect(verdict(gh, out)).toEqual({ ok: true, sha: SHA, provider: 'claude', reasons: [] })
    expect(readFileSync(out, 'utf8')).toBe(`ok=true\nsha=${SHA}\nreasons=[]\ntitle=${title}\n`)
  })

  const refusal = (opts: Parameters<typeof fixture>[0]): unknown => {
    const { dir, gh } = fixture(opts)
    return verdict(gh, join(dir, 'output'))
  }

  it('refuses when the head branch has another PR, also a closed one', () => {
    expect(refusal({ otherPr: 5 })).toMatchObject({ ok: false, reasons: ['the branch agents/claude-0.3.357 has another PR: #5'] })
  })

  it.each(['base_ref_changed', 'automatic_base_change_succeeded'])('refuses a PR whose base changed (%s)', (event) => {
    expect(refusal({ events: [event] })).toMatchObject({ ok: false, reasons: ['the base of the PR was changed'] })
  })

  it('does not count a pull_request run from another head branch at the same commit', () => {
    expect(refusal({ runBranch: 'agents/claude-evil' })).toMatchObject({ ok: false, reasons: [`ci-mac not green on ${SHA}`] })
  })

  it('judges a bump behind main against its merge base, not against main', () => {
    const { dir, gh } = fixture({ mainMoved: true })
    expect(verdict(gh, join(dir, 'output'))).toMatchObject({ ok: true, reasons: [] })
  })

  // GIT_DIR points the script's git at a scratch clone of a local origin, so the real remote of this checkout is never asked.
  const argvRepo = () => {
    const { dir, gh } = fixture({ extraFile: ARGV })
    onTestFinished(() => rmGitTree(dir))
    const origin = join(dir, 'origin.git')
    const work = join(dir, 'work')
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: work, encoding: 'utf8' }).trim()
    const argv = (text: string): string => {
      mkdirSync(dirname(join(work, ARGV)), { recursive: true })
      writeFileSync(join(work, ARGV), text)
      git('add', '-A')
      git('commit', '-q', '-m', 'argv')
      return git('rev-parse', 'HEAD')
    }
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
    execFileSync('git', ['init', '-q', '-b', 'main', work])
    git('remote', 'add', 'origin', origin)
    const old = argv("// read for 0.3.355\nexport const a = 'x'\n")
    git('push', '-q', 'origin', 'main')
    const verdictOf = (head: string): unknown => {
      writeFileSync(gh, readFileSync(gh, 'utf8').replaceAll(SHA, head))
      const scratch = env(gh, { GIT_DIR: join(work, '.git'), GIT_ALLOW_PROTOCOL: 'file' })
      return JSON.parse(execFileSync(process.execPath, [script, 'verdict', '--pr', '7'], { encoding: 'utf8', env: scratch }))
    }
    return { work, git, argv, old, verdictOf }
  }

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('reads the diff of argv.ts against the branch main, not against a tag named origin/main', () => {
    const { work, git, argv, verdictOf } = argvRepo()
    git('checkout', '-q', '-b', 'agents/claude-0.3.357')
    const code = argv("// read for 0.3.355\nexport const a = 'y'\n")
    const head = argv("// read for 0.3.357\nexport const a = 'y'\n")
    git('push', '-q', 'origin', 'HEAD:refs/pull/7/head')
    tagLikeBranch(work, 'origin/main', code)
    expect(verdictOf(head)).toEqual({ ok: false, sha: head, provider: 'claude', reasons: [`${ARGV} changes more than comments`] })
  })

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  it('fetches the branch main, not a tag named main: a change of argv.ts that is on main already is not the change of the PR', () => {
    const { work, git, argv, old, verdictOf } = argvRepo()
    argv("// read for 0.3.355\nexport const a = 'y'\n")
    git('push', '-q', 'origin', 'main')
    git('checkout', '-q', '-b', 'agents/claude-0.3.357')
    const head = argv("// read for 0.3.357\nexport const a = 'y'\n")
    git('push', '-q', 'origin', 'HEAD:refs/pull/7/head')
    tagMainWhereItWas(work, old)
    expect(verdictOf(head)).toEqual({ ok: true, sha: head, provider: 'claude', reasons: [] })
  })

  it('keeps a file name with a newline one name, and refuses it', () => {
    const { dir, gh } = fixture({ extraFile: 'package.json\npackage-lock.json' })
    const out = join(dir, 'output')
    expect(verdict(gh, out)).toMatchObject({ ok: false, reasons: ['package.json\npackage-lock.json is not a file a claude bump may change'] })
    expect(readFileSync(out, 'utf8').split('\n')).toHaveLength(4)
  })

  describe('the pin commit of a Codex bump', () => {
    const judged = (opts: Parameters<typeof fixture>[0]) => {
      const { dir, gh, calls } = fixture(opts)
      return { result: verdict(gh, join(dir, 'output')), asked: asked(calls) }
    }

    it('reads the commit, the pinned version, the reviews and the dismissals, and says ok', () => {
      expect(judged({ codex: true, commit: {} })).toEqual({ result: { ok: true, sha: SHA, provider: 'codex', reasons: [] }, asked: PIN_ASKS })
    })

    it('takes both names of a renamed file of the commit', () => {
      const commit: Commit = { files: [['docs/codex-protocol/v2/A.ts', 'src/main/codex/A.ts']] }
      expect(judged({ codex: true, commit }).result).toMatchObject({ ok: false, reasons: ['the pin commit also changes src/main/codex/A.ts'] })
    })

    it('refuses a merge commit, and an approval that something else dismissed', () => {
      expect(judged({ codex: true, commit: { parents: [OLD, MERGE_BASE] } }).result).toMatchObject({ ok: false, reasons: ['the pin commit is not a commit with one parent'] })
      for (const dismissedBy of [MERGE_BASE, null]) {
        expect(judged({ codex: true, commit: { dismissedBy } }).result).toMatchObject({ ok: false, reasons: ['waldo approved neither the pin commit nor the commit before it'] })
      }
    })

    it('takes an approval of the pin commit when waldo never approved the commit before it (decision 2688)', () => {
      expect(judged({ codex: true, commit: { approvedOn: SHA } }).result).toEqual({ ok: true, sha: SHA, provider: 'codex', reasons: [] })
      expect(judged({ codex: true, commit: { approvedOn: MERGE_BASE } }).result).toMatchObject({ ok: false, reasons: ['waldo approved neither the pin commit nor the commit before it'] })
    })

    // Slice 247 (decision 2704).
    it('refuses what git lists in the pin folder beside the pin', () => {
      const extra = [{ path: 'evil', mode: '160000', type: 'commit' }]
      expect(judged({ codex: true, commit: {}, extra }).result).toEqual({ ok: false, sha: SHA, provider: 'codex', reasons: ['docs/codex-protocol/ holds what is not part of the pin: evil'] })
    })

    it.each([
      ['git cut the list off', { truncated: true }],
      ['scope.json is not JSON', { scope: 'x' }],
      ['the files of scope.json are no list', { scope: '{"files":"v2/A.ts"}' }]
    ])('exits 2 when %s', (_, broken) => {
      const { gh } = fixture({ codex: true, commit: {}, ...broken })
      const run = spawnSync(process.execPath, [script, 'verdict', '--pr', '7'], { encoding: 'utf8', env: env(gh) })
      expect(run.status).toBe(2)
      expect(run.stderr).toContain('#7 could not be read')
    })

    it('asks none of it for a PR without a pin file', () => {
      expect(judged({}).asked).toEqual([])
      expect(judged({ codex: true })).toEqual({ result: { ok: true, sha: SHA, provider: 'codex', reasons: [] }, asked: [] })
      expect(judged({ extraFile: PIN })).toEqual({ result: { ok: false, sha: SHA, provider: 'claude', reasons: [`${PIN} is not a file a claude bump may change`] }, asked: [] })
    })
  })

  it('exits 2 when the PR could not be read', () => {
    const { gh } = fixture({ prFails: true })
    expect(spawnSync(process.execPath, [script, 'verdict', '--pr', '7'], { env: env(gh) }).status).toBe(2)
  })

  const report = (gh: string, sha: string, reasons: string) =>
    execFileSync(process.execPath, [script, 'report', '--pr', '7', '--sha', sha], { env: env(gh, { REASONS: reasons, RUN_URL: 'https://run.example/1' }) })
  const comments = (posted: string): string[] => (existsSync(posted) ? readFileSync(posted, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string) : [])

  it('comments once per head', () => {
    const { gh, posted } = fixture()
    report(gh, SHA, '["one","two"]')
    report(gh, SHA, '["one","two"]')
    expect(comments(posted)).toEqual([commentBody(SHA, ['one', 'two'])])
  })

  it('reports a verdict that did not finish, and still reports the real reasons of that head later', () => {
    const { gh, posted } = fixture()
    report(gh, '', '')
    report(gh, '', '')
    report(gh, SHA, '["one"]')
    expect(comments(posted)).toHaveLength(2)
    expect(comments(posted)[0]).toContain('the verdict did not finish, see https://run.example/1')
    expect(comments(posted)[1]).toBe(commentBody(SHA, ['one']))
  })
})
