#!/usr/bin/env node
// Slice 86b (decisions 6, 444; P1-P20 of docs/slices/86-agent-cli-bump.md): the pull-request half of the weekly agent bump workflow
// (.github/workflows/agents-bump.yml). `pending` drops the providers whose newest version already has an open PR; `open` writes the PR
// body (versions, changelog links, every check with its result, the landing note) and opens the PR, as a draft when a check, the probe or
// (claude) the tripwire did not pass, then closes the older bump PRs of the same provider. It never merges and never touches a secret: the only credential
// is the GH_TOKEN of the workflow, read by `gh` itself.
//
//   node scripts/agents-pr.mjs pending --check <check.json>
//   node scripts/agents-pr.mjs open --bump <bump.json> --done <file> --ci <outcome> --probe <outcome> --run-url <url> [--tripwire <outcome>] [--dry-run]
//     --tripwire: the outcome of `npm test -- tests/argvSecrets.test.ts` (decision 985); required for claude, ignored for codex and copilot
//   env AGENTS_BUMP_GH  the gh binary (tests: tests/fakes/fakeGh.mjs)
//   exit 0 ok, 1 gh failure, 2 usage
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const USAGE =
  'usage: node scripts/agents-pr.mjs pending --check <check.json> | open --bump <bump.json> --done <file> --ci <outcome> --probe <outcome> --run-url <url> [--tripwire <outcome>] [--dry-run]'

/** The seven steps of the composite action .github/actions/ci-checks, in the order it records them in its done file (B2.2). */
const CI_KEYS = ['npm ci', 'typecheck', 'test', 'build', 'package', 'bundle check', 'smoke']

const TRIPWIRE =
  '**Tripwire (P17):** tests/argvSecrets.test.ts "the SDK mapping this model mirrors" fails on every Claude bump by design (decision 80); the automated re-read updates it (decision 2606).'

// Fixed links to main (decision 2670): the body is read on GitHub and must point at the real files.
const REPO_URL = 'https://github.com/waldo1001/waldo.Dozer'

// Slice 242 (decisions 2600-2604, 2606, 2614, 2672): no checklist, only how the PR lands.
const LANDS = `Nothing to check by hand (decisions 2600-2604, 2614). When every gate holds on the head, the bump autopilot starts the [bump merge workflow](${REPO_URL}/blob/main/.github/workflows/bump-merge.yml), which merges it with the Dozer App. A gate that fails leaves the PR for waldo, with the reasons in a comment of that workflow.`
const REREAD = `The SDK is re-read first by the [bump-reread skill](${REPO_URL}/blob/main/.claude/skills/bump-reread/SKILL.md): one commit on this branch, then the status \`dozer/claude-reread\`.`

const PROVIDERS = {
  claude: {
    label: 'Claude',
    probe: 'argv-secrets',
    links: (to) => [
      `https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/${to}`,
      'https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md'
    ],
    tripwire: true
  },
  codex: {
    label: 'Codex',
    probe: 'codex (default mode)',
    links: (to) => [`https://www.npmjs.com/package/@openai/codex/v/${to}`, 'https://github.com/openai/codex/releases'],
    tripwire: false
  },
  copilot: {
    label: 'Copilot',
    probe: 'copilot (default mode)',
    links: (to) => [`https://www.npmjs.com/package/@github/copilot-sdk/v/${to}`],
    tripwire: false
  }
}

class GhFailure extends Error {}

const ghBinary = () => process.env.AGENTS_BUMP_GH || 'gh'
// A test stand-in written in JavaScript runs through node: Windows cannot execute a .mjs file directly (EFTYPE). Any other binary is called as before.
const viaNode = (bin, args) => (/\.m?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args])

/** One gh call; a failure passes gh's stderr on and ends the script with exit 1 (through GhFailure). */
function gh(args) {
  try {
    return execFileSync(...viaNode(ghBinary(), args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    throw new GhFailure(String(error.stderr || error.message))
  }
}

/** Names of the branches of the repository (decision 987): `gh api` uses the same binary and token as every other call here, and tests fake it. */
const remoteBranches = () =>
  gh(['api', 'repos/{owner}/{repo}/branches', '--paginate', '--jq', '.[].name'])
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

const openPrs = () => JSON.parse(gh(['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName']) || '[]')

function parseFlags(argv, spec) {
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i]
    if (spec.booleans?.includes(name)) flags[name] = true
    else if ([...spec.values, ...(spec.optional ?? [])].includes(name) && argv[i + 1] !== undefined) flags[name] = argv[++i]
    else return null
  }
  return spec.values.every((v) => flags[v] !== undefined) ? flags : null
}

function pending(checkFile) {
  const { providers } = JSON.parse(readFileSync(checkFile, 'utf8'))
  const prs = openPrs()
  const branches = remoteBranches()
  const ids = []
  for (const p of providers) {
    if (p.status !== 'behind') continue
    const branch = `agents/${p.provider}-${p.latest}`
    const proposed = prs.find((pr) => pr.headRefName === branch)
    if (proposed) process.stderr.write(`${p.provider}: already proposed: #${proposed.number}\n`)
    else if (branches.includes(branch)) process.stderr.write(`${p.provider}: already proposed: branch ${branch} exists\n`)
    else ids.push(p.provider)
  }
  process.stdout.write(`${JSON.stringify(ids)}\n`)
}

/** pass when the step is in the done file; the first missing one is `fail` when the checks failed, every other missing one `not run`. */
function ciRows(done, ci) {
  const rows = []
  let missing = 0
  for (const key of CI_KEYS) {
    if (done.has(key)) rows.push([key, 'pass'])
    else rows.push([key, missing++ === 0 && ci === 'failure' ? 'fail' : 'not run'])
  }
  return rows
}

const probeResult = (outcome) => (outcome === 'success' ? 'pass' : outcome === 'failure' ? 'fail' : 'not run')

function buildBody(bump, meta, done, flags) {
  const out = []
  out.push(`## ${meta.label} ${bump.from} -> ${bump.to}`, '')
  out.push('| Package | From | To |', '|---|---|---|')
  for (const p of bump.packages) out.push(`| \`${p.name}\` | ${p.from} | ${p.to} |`)
  out.push('')
  if (bump.extra) out.push(`${bump.extra.label}: ${bump.extra.from} -> ${bump.extra.to}`, '')
  out.push(`Changelog: ${meta.links(bump.to).join(' · ')}`, '')
  out.push(`## Checks ([run](${flags['--run-url']}))`, '')
  out.push('| Step | Result |', '|---|---|')
  for (const [step, result] of ciRows(done, flags['--ci'])) {
    out.push(`| ${step} | ${result} |`)
    if (step === 'test' && meta.tripwire) out.push(`| tripwire argvSecrets | ${probeResult(flags['--tripwire'])} |`)
  }
  out.push(`| probe ${meta.probe} | ${probeResult(flags['--probe'])} |`, '')
  if (meta.tripwire) out.push(TRIPWIRE, '')
  out.push('## How this lands', '', LANDS, '')
  // Only the Claude bump has a tripwire, and the re-read that updates it.
  if (meta.tripwire) out.push(REREAD, '')
  out.push('Decision 6: nothing here reaches the app until this is merged and released.', '')
  return out.join('\n')
}

function open(flags) {
  const bump = JSON.parse(readFileSync(flags['--bump'], 'utf8'))
  const meta = PROVIDERS[bump.provider]
  if (!meta) return false
  const done = new Set(
    (() => {
      try {
        return readFileSync(flags['--done'], 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
      } catch {
        return []
      }
    })()
  )
  if (meta.tripwire && flags['--tripwire'] === undefined) return false
  const draft = flags['--ci'] !== 'success' || flags['--probe'] !== 'success' || (meta.tripwire && flags['--tripwire'] !== 'success')
  const title = `Agents: ${meta.label} ${bump.from} -> ${bump.to}`
  const body = buildBody(bump, meta, done, flags)
  const older = (newNumber) =>
    openPrs().filter((pr) => pr.number !== newNumber && pr.headRefName !== bump.branch && pr.headRefName.startsWith(`agents/${bump.provider}-`))

  if (flags['--dry-run']) {
    const would = older(-1).map((pr) => `#${pr.number}`)
    process.stdout.write(`DRY RUN\n${title}\ndraft: ${draft ? 'yes' : 'no'}\n\n${body}\nwould close: ${would.length ? would.join(', ') : 'none'}\n`)
    return true
  }

  const dir = mkdtempSync(join(tmpdir(), 'dozer-pr-'))
  try {
    const bodyFile = join(dir, 'body.md')
    writeFileSync(bodyFile, body)
    const before = openPrs()
    const url = gh(['pr', 'create', '--base', 'main', '--head', bump.branch, '--title', title, '--body-file', bodyFile, ...(draft ? ['--draft'] : [])])
    const number = Number(/\/pull\/(\d+)/.exec(url)?.[1])
    if (!Number.isInteger(number)) throw new GhFailure(`could not read the pull request number from: ${url}`)
    process.stdout.write(url.endsWith('\n') ? url : `${url}\n`)
    for (const pr of before) {
      if (pr.number === number || pr.headRefName === bump.branch || !pr.headRefName.startsWith(`agents/${bump.provider}-`)) continue
      gh(['pr', 'close', String(pr.number), '--comment', `Superseded by #${number}.`, '--delete-branch'])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return true
}

function main(argv) {
  const [command, ...rest] = argv
  try {
    if (command === 'pending') {
      const flags = parseFlags(rest, { values: ['--check'] })
      if (!flags) return usage()
      pending(flags['--check'])
      return 0
    }
    if (command === 'open') {
      const flags = parseFlags(rest, { values: ['--bump', '--done', '--ci', '--probe', '--run-url'], optional: ['--tripwire'], booleans: ['--dry-run'] })
      if (!flags || !open(flags)) return usage()
      return 0
    }
    return usage()
  } catch (error) {
    if (!(error instanceof GhFailure)) throw error
    process.stderr.write(error.message.endsWith('\n') ? error.message : `${error.message}\n`)
    return 1
  }
}

function usage() {
  process.stderr.write(`${USAGE}\n`)
  return 2
}

process.exitCode = main(process.argv.slice(2))
