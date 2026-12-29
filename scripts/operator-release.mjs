#!/usr/bin/env node
// Slice 230a (decisions 2608, 2609, 2613, 2619, 2631): the steps of .github/workflows/operator-release.yml. The merge itself is `gh`
// in the workflow.
//
//   node scripts/operator-release.mjs check       exit 0 releasable, 1 not; prints the next version and the changelog lines
//   node scripts/operator-release.mjs open-work   exit 0 when no pull request and no issue is open, 1 with their numbers (2754)
//   node scripts/operator-release.mjs prepare     branch release/X.Y.Z, commit "Release X.Y.Z", push, open the PR (env GH_TOKEN: the App)
//   node scripts/operator-release.mjs wait-head --sha <sha> --version <v> --pr <n>   wait for ci-mac on the PR head
//   node scripts/operator-release.mjs gate --pr <n> --sha <sha> --base <sha> --version <v>   env LINES: the changelog lines (JSON)
//   node scripts/operator-release.mjs wait-main --pr <n>                           wait for CI on the merge commit
//   node scripts/operator-release.mjs tag --version <v> --sha <sha> --base <sha>   create vX.Y.Z (env GH_TOKEN: the App)
//
//   prepare and tag write to GitHub and run only in GitHub Actions. exit 1 anything that failed, 64 usage.
//   env DOZER_APP_SLUG (else the repo variable of that name, 2633), GITHUB_REPOSITORY (else asked of gh)
//   env OPERATOR_RELEASE_GH, _NPM, _ROOT, _POLL_MS, _WAIT_MS: tests (a .mjs binary runs through node)
//
// No installed package is imported: `prepare` and `tag` run in the job that holds the App's key, which installs none.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  addUnreleased, changelogLines, judgeCommits, lastReleaseTag, nextPatch, openWork, RELEASE_FILES, releaseGate, runState
} from './lib/operatorRelease.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = process.env.OPERATOR_RELEASE_ROOT || resolve(here, '..')
const USAGE = 'usage: operator-release.mjs check | open-work | prepare | wait-head --sha <sha> --version <v> --pr <n> | gate --pr <n> --sha <sha> --base <sha> --version <v> | wait-main --pr <n> | tag --version <v> --sha <sha> --base <sha>'
const SDK = '@anthropic-ai/claude-agent-sdk'

class Usage extends Error {}

const env = { ...process.env, npm_config_update_notifier: 'false' }
const exec = (bin, args, extra = {}) =>
  execFileSync(bin, args, { cwd: root, encoding: 'utf8', env: { ...env, ...extra }, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const tool = (bin, args) => (/\.m?js$/.test(bin) ? exec(process.execPath, [bin, ...args]) : exec(bin, args))
const gh = (args) => tool(process.env.OPERATOR_RELEASE_GH || 'gh', args)
const npm = (args) => tool(process.env.OPERATOR_RELEASE_NPM || 'npm', args)
// gh is the only credential helper, also for a checkout without stored credentials; the token never reaches argv or a gitconfig.
const git = (args, extra) =>
  exec('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', ...args], extra)
const lines = (text) => text.split('\n').filter(Boolean)
const api = (path) => JSON.parse(gh(['api', path]))
const list = (path, jq) => lines(gh(['api', '--paginate', path, '--jq', `${jq} | @json`])).map((l) => JSON.parse(l))
const content = (file, ref) => gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/${file}?ref=${ref}`])
const output = (values) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''))
}

const repository = () => process.env.GITHUB_REPOSITORY || gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim()

function appSlug() {
  if (process.env.DOZER_APP_SLUG) return process.env.DOZER_APP_SLUG
  try {
    return gh(['variable', 'get', 'DOZER_APP_SLUG']).trim()
  } catch {
    return ''
  }
}

/** The versions main pins, so a provider bumped twice gives its newest one. */
function versionsAt(base, providers) {
  const show = (file) => git(['show', `${base}:${file}`])
  const constant = (file, name) => {
    const value = new RegExp(`^export const ${name} = '([^']+)'$`, 'm').exec(show(file))?.[1]
    if (!value) throw new Error(`${name} not found in ${file}`)
    return value
  }
  const versions = {}
  if (providers.includes('claude')) {
    const sdk = JSON.parse(show('package.json')).dependencies[SDK]
    const cli = npm(['view', `${SDK}@${sdk}`, 'claudeCodeVersion']).trim()
    if (!/^\d+\.\d+\.\d+$/.test(cli)) throw new Error(`the bundled CLI of ${SDK} ${sdk} is not known`)
    versions.claude = { sdk, cli }
  }
  if (providers.includes('codex')) versions.codex = constant('src/main/codex/binary.ts', 'PINNED_CODEX_VERSION')
  if (providers.includes('copilot')) {
    const file = 'src/main/copilot/runtime.ts'
    versions.copilot = { sdk: constant(file, 'PINNED_COPILOT_SDK_VERSION'), runtime: constant(file, 'PINNED_COPILOT_RUNTIME_VERSION') }
  }
  return versions
}

/** What a release of origin/main would be, or why there is none. */
function releasable() {
  git(['fetch', '--quiet', '--tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'])
  const base = git(['rev-parse', 'refs/remotes/origin/main']).trim()
  const tag = lastReleaseTag(lines(git(['tag', '--merged', base])))
  if (!tag) throw new Error('main has no v* tag')
  const repo = repository()
  const slug = appSlug()
  const providers = new Set()
  const commits = lines(git(['rev-list', '--reverse', '--parents', `${tag}..${base}`]))
  if (commits.length === 0) throw new Error('nothing to release')
  // Oldest first, one at a time: the first commit that is not a bump merge ends it.
  for (const line of commits) {
    const [sha, ...parents] = line.split(' ')
    const pulls = api(`repos/{owner}/{repo}/commits/${sha}/pulls`)
    // The list leaves out who merged, so the PR of this commit is read by itself.
    const own = pulls.filter((p) => p.merge_commit_sha === sha).map((p) => api(`repos/{owner}/{repo}/pulls/${p.number}`))
    const judged = judgeCommits([{ sha, parents, pulls: own }], { slug, repo })
    if (!judged.ok) throw new Error(judged.message)
    for (const p of judged.providers) providers.add(p)
  }
  const version = nextPatch(tag.slice(1))
  const current = git(['show', `${base}:VERSION`]).trim()
  if (current !== tag.slice(1)) throw new Error(`VERSION on main is ${current}, the last tag is ${tag}`)
  if (git(['tag', '--list', `v${version}`]).trim()) throw new Error(`the tag v${version} exists already`)
  const added = changelogLines([...providers], versionsAt(base, [...providers]))
  addUnreleased(git(['show', `${base}:CHANGELOG.md`]), added)
  return { base, tag, version, lines: added }
}

/** Decision 2754. Only before a release starts: the release PR of `prepare` is an open pull request itself. */
function refuseOpenWork() {
  // GitHub lists a pull request as an issue too, so this one list holds both.
  const refused = openWork(list('repos/{owner}/{repo}/issues?state=open&per_page=100', '.[] | {number, pull: (.pull_request != null)}'))
  if (refused) throw new Error(refused)
}

function check() {
  const next = releasable()
  refuseOpenWork()
  console.log(`releasable: ${next.version} (since ${next.tag}, main ${next.base})`)
  for (const line of next.lines) console.log(line)
}

function onlyInActions() {
  if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('this step writes to GitHub and runs only in GitHub Actions (decision 2613)')
}

function prepare() {
  onlyInActions()
  const { base, version, lines: added } = releasable()
  const branch = `release/${version}`
  const slug = appSlug()
  const id = gh(['api', `users/${slug}%5Bbot%5D`, '--jq', '.id']).trim()
  if (!/^\d+$/.test(id)) throw new Error(`the user of ${slug}[bot] was not found`)
  const name = `${slug}[bot]`
  const email = `${id}+${name}@users.noreply.github.com`
  const author = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email }
  git(['checkout', '--quiet', '-b', branch, base])
  const log = join(root, 'CHANGELOG.md')
  writeFileSync(log, addUnreleased(readFileSync(log, 'utf8'), added))
  // bump-version.sh refuses an uncommitted changelog, so the lines are committed first and the version joins that commit.
  git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', `Release ${version}`, '--', 'CHANGELOG.md'], author)
  exec(join(here, 'bump-version.sh'), [version, '--root', root])
  git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--amend', '--no-edit', '--', ...RELEASE_FILES], author)
  const sha = git(['rev-parse', 'HEAD']).trim()
  // Never with force: a branch left by a failed run stops this one (waldo deletes it).
  git(['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`])
  const body = `Release of the bumps on main since the last tag (decision 2608).\n\n${added.join('\n')}`
  const url = gh(['pr', 'create', '--base', 'main', '--head', branch, '--title', `Release ${version}`, '--body', body]).trim()
  const pr = /\/pull\/(\d+)$/.exec(url)?.[1]
  if (!pr) throw new Error(`gh pr create gave no PR: ${url}`)
  console.log(`opened ${url}`)
  output({ version, pr, sha, base, lines: JSON.stringify(added) })
}

/** Polls until the CI run is over: at most 45 minutes. */
async function waitFor(want, job) {
  const poll = Number(process.env.OPERATOR_RELEASE_POLL_MS || 30_000)
  const until = Date.now() + Number(process.env.OPERATOR_RELEASE_WAIT_MS || 45 * 60_000)
  for (;;) {
    const runs = list(`repos/{owner}/{repo}/actions/runs?head_sha=${want.sha}&per_page=100`, '.workflow_runs[] | {id, path, event, head_branch, head_sha, status, conclusion, pull_requests: [.pull_requests[] | {number, base: .base.ref}]}')
    if (job) for (const r of runs) r.jobs = list(`repos/{owner}/{repo}/actions/runs/${r.id}/jobs?per_page=100`, '.jobs[] | {name, status, conclusion}')
    const state = runState(runs, want, job)
    if (state === 'success') return
    if (state === 'action_required') throw new Error(`${job ?? 'CI'} waits for approval (action_required) on ${want.sha}`)
    if (state === 'failure') throw new Error(`${job ?? 'CI'} did not pass on ${want.sha}`)
    if (Date.now() >= until) throw new Error(`${job ?? 'CI'} did not finish on ${want.sha} in time`)
    await new Promise((done) => setTimeout(done, poll))
  }
}

function gate({ pr, sha, base, version }) {
  const pull = api(`repos/{owner}/{repo}/pulls/${pr}`)
  if (pull.head.sha !== sha || pull.base.ref !== 'main') throw new Error(`#${pr} is no longer the commit that was built`)
  const main = api('repos/{owner}/{repo}/git/ref/heads/main').object.sha
  if (main !== base) throw new Error(`main moved from ${base} to ${main}`)
  const files = list(`repos/{owner}/{repo}/compare/${base}...${sha}`, '.files[] | [.filename, .previous_filename]').flat().filter((f) => f !== null)
  const contents = Object.fromEntries(RELEASE_FILES.map((f) => [f, { base: content(f, base), head: content(f, sha) }]))
  const refused = releaseGate({ files, contents, version, lines: JSON.parse(process.env.LINES ?? '[]') })
  if (refused.length > 0) throw new Error(refused.join('; '))
}

async function waitMain(pr) {
  const pull = api(`repos/{owner}/{repo}/pulls/${pr}`)
  if (pull.merged !== true) throw new Error(`#${pr} is not merged`)
  const sha = pull.merge_commit_sha
  await waitFor({ sha, event: 'push', branch: 'main' })
  output({ sha })
}

function tag({ version, sha, base }) {
  onlyInActions()
  const commit = api(`repos/{owner}/{repo}/git/commits/${sha}`)
  // The release holds what was checked and nothing else: main did not move between the check and the merge.
  if (commit.parents.length !== 1 || commit.parents[0].sha !== base) throw new Error(`${sha} is not on ${base}: main moved, so v${version} is not created`)
  if (content('VERSION', sha) !== `${version}\n`) throw new Error(`VERSION of ${sha} is not ${version}`)
  gh(['api', '-X', 'POST', 'repos/{owner}/{repo}/git/refs', '-f', `ref=refs/tags/v${version}`, '-f', `sha=${sha}`])
  console.log(`tagged ${sha} as v${version}`)
}

const PATTERNS = { pr: /^[1-9]\d*$/, sha: /^[0-9a-f]{40}$/, base: /^[0-9a-f]{40}$/, version: /^\d+\.\d+\.\d+$/ }

/** The named options of `args`, every one of `names` and nothing else. */
function options(args, names) {
  const found = {}
  for (let i = 0; i < args.length; i += 2) {
    const name = names.find((n) => args[i] === `--${n}`)
    if (!name || !PATTERNS[name].test(args[i + 1] ?? '')) throw new Usage()
    found[name] = args[i + 1]
  }
  if (Object.keys(found).length !== names.length) throw new Usage()
  return found
}

/** Each command with the step it names when it fails; `check` prints its reason alone. */
const COMMANDS = {
  check: { options: [], run: check },
  'open-work': {
    options: [],
    run: () => {
      refuseOpenWork()
      console.log('no open pull request and no open issue')
    }
  },
  prepare: { options: [], step: 'open PR', run: prepare },
  'wait-head': {
    options: ['sha', 'version', 'pr'],
    step: 'ci-mac',
    run: ({ sha, version, pr }) => waitFor({ sha, event: 'pull_request', branch: `release/${version}`, pr: Number(pr) }, 'ci-mac')
  },
  gate: { options: ['pr', 'sha', 'base', 'version'], step: 'file gate', run: gate },
  'wait-main': { options: ['pr'], step: 'CI on main', run: ({ pr }) => waitMain(pr) },
  tag: { options: ['version', 'sha', 'base'], step: 'tag', run: tag }
}

async function main([name, ...args]) {
  const command = Object.hasOwn(COMMANDS, name ?? '') ? COMMANDS[name] : null
  try {
    if (!command) throw new Usage()
    await command.run(options(args, command.options))
  } catch (error) {
    if (error instanceof Usage) {
      console.error(USAGE)
      process.exit(64)
    }
    console.error(`operator-release: ${String(error.stderr || error.message).trim()}`)
    if (command.step) console.error(`operator-release: ${command.step} failed`)
    process.exit(1)
  }
}

main(process.argv.slice(2))
