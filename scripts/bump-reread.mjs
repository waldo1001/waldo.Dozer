#!/usr/bin/env node
// Slice 226 (decisions 2606, 2607, 2625): the deterministic half of the automated re-read of a Claude SDK bump PR. The judgement is the
// skill .claude/skills/bump-reread. This script never pushes, never merges and reads no secret.
//
//   node scripts/bump-reread.mjs prepare <pr>            prints the scratch folder; exit 0, 3 not a Claude bump on a clean head
//   node scripts/bump-reread.mjs check-push <worktree>   exit 0 the changes may be pushed, 4 refused (one line per file)
//   node scripts/bump-reread.mjs mark <pr> <sha> --verdict LAND|BLOCK|STOP [--reason <text>]   exit 0, 5 sha is not the head, 3 not a Claude bump
//   node scripts/bump-reread.mjs remark <pr> [--verdict LAND]   exit 0 allowed (and marked), 3 not a Claude bump, 5 head moved, 6 refused
//   env BUMP_REREAD_GH  the gh binary (tests: a fake; a .mjs file runs through node)
//   env BUMP_REREAD_RETRY_MS  the wait between reads of the PR head while GitHub is behind the branch (default 5000; tests: 1)
//   exit 1 anything else that failed, 64 usage
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { EventEmitter } from 'node:events'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  allowedPush,
  ARGV_FILE,
  ARGV_SAMPLES,
  argvChangeIsCommentOnly,
  argvKeys,
  cleanHeadRefusal,
  isClaudeBump,
  markArgs,
  remarkRefusal,
  sdkDelivery,
  STATUS_CONTEXT,
  tripwireStrings,
  useParser,
  VERDICTS
} from './lib/bumpReread.mjs'
import { loadParser } from './lib/rereadParser.mjs'

const self = fileURLToPath(import.meta.url)
const repo = resolve(dirname(self), '..')
const SDK = '@anthropic-ai/claude-agent-sdk'
const TRIPWIRE_FILE = 'tests/argvSecrets.test.ts'
const PROBE_CHECK = 'bump-probes'
const USAGE =
  'usage: bump-reread.mjs prepare <pr> | check-push <worktree> | mark <pr> <sha> --verdict LAND|BLOCK|STOP [--reason <text>] | remark <pr> [--verdict LAND]'

class Exit extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const MAX = 64 * 1024 * 1024
const run = (bin, args, options = {}) => execFileSync(bin, args, { encoding: 'utf8', maxBuffer: MAX, stdio: ['ignore', 'pipe', 'pipe'], ...options })
const gh = (args) => {
  const bin = process.env.BUMP_REREAD_GH || 'gh'
  return /\.m?js$/.test(bin) ? run(process.execPath, [bin, ...args], { cwd: repo }) : run(bin, args, { cwd: repo })
}
const git = (args, cwd = repo) => run('git', args, { cwd })

function pullRequest(number, fields) {
  if (!/^[1-9]\d*$/.test(number ?? '')) throw new Exit(64, USAGE)
  const pr = JSON.parse(gh(['pr', 'view', number, '--json', ['author', 'headRefName', 'headRefOid', 'isCrossRepository', ...fields].join(',')]))
  pr.author = pr.author?.login ?? ''
  if (!isClaudeBump(pr)) throw new Exit(3, `#${number} is not a Claude bump PR (author ${pr.author}, branch ${pr.headRefName})`)
  if (!/^[0-9a-f]{40}$/.test(pr.headRefOid)) throw new Exit(1, `#${number}: no head commit`)
  return pr
}

/** `npm install` into a folder of its own, running no install script. */
const npmInstall = (folder, packages) => run('npm', ['install', '--save-exact', '--ignore-scripts', '--no-audit', '--no-fund', ...packages], { cwd: folder })

/** Slice 239a: this checkout may lack the pinned rolldown, so `prepare` and `check-push` bring the parser first. `mark` and `remark` need none. */
const bringParser = async () => useParser(await loadParser({ repo, cacheRoot: join(tmpdir(), 'dozer-bump-reread-tools'), install: npmInstall }))

// ---------------------------------------------------------------- prepare

/** The exact SDK version of a commit and what to install for it (the SDK and its peers as the lock of that commit has them). */
function versionsAt(commit) {
  const show = (file) => JSON.parse(git(['show', `${commit}:${file}`]))
  const version = show('package.json').dependencies?.[SDK]
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? '')) throw new Exit(1, `${commit}: package.json does not pin ${SDK} to an exact version`)
  const packages = show('package-lock.json').packages ?? {}
  const peers = Object.keys(packages[`node_modules/${SDK}`]?.peerDependencies ?? {})
  return { version, install: [`${SDK}@${version}`, ...peers.flatMap((p) => (packages[`node_modules/${p}`] ? [`${p}@${packages[`node_modules/${p}`].version}`] : []))] }
}

/** Installs one SDK in `<scratch>/<side>`, running no install script, and returns its folder. */
function install(scratch, side, packages) {
  const folder = join(scratch, side)
  mkdirSync(folder)
  writeFileSync(join(folder, 'package.json'), '{ "private": true }\n')
  console.error(`installing ${packages[0]} ...`)
  npmInstall(folder, packages)
  return join(folder, 'node_modules', SDK)
}

/** `git diff --no-index` exits 1 when the files differ. */
function textDiff(cwd, a, b) {
  try {
    return git(['diff', '--no-index', '--no-ext-diff', '--no-color', a, b], cwd)
  } catch (error) {
    if (error.status === 1) return error.stdout
    throw error
  }
}

/** What each sample of each key puts on the command line with one SDK; a child of its own with a scratch HOME, so no real config is read. */
function capture(scratch, side, sdkDir, keys) {
  const home = join(scratch, `capture-${side}`)
  mkdirSync(join(home, 'config'), { recursive: true })
  const out = join(home, 'args.json')
  const env = { HOME: home, CLAUDE_CONFIG_DIR: join(home, 'config'), TMPDIR: home, PATH: '/usr/bin:/bin' }
  run(process.execPath, [self, '__capture', sdkDir, out, JSON.stringify(keys)], { cwd: home, env, timeout: 300_000 })
  return JSON.parse(readFileSync(out, 'utf8'))
}

/**
 * The child of `capture`: `spawnClaudeCodeProcess` records the arguments and starts nothing, the prompt never yields, so no `claude`
 * runs, no model is called and no login is needed.
 */
async function captureArgs(sdkDir, out, keys) {
  const { query } = await import(pathToFileURL(join(sdkDir, 'sdk.mjs')).href)
  const argsOf = async (options) => {
    let seen
    const spawnClaudeCodeProcess = ({ args }) => {
      seen = args
      const child = new EventEmitter()
      Object.assign(child, { stdin: new PassThrough(), stdout: new PassThrough(), killed: false, exitCode: null, kill: () => true })
      return child
    }
    const prompt = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) }
    const canUseTool = options.canUseTool ? { canUseTool: async () => ({ behavior: 'deny', message: '' }) } : {}
    const session = query({ prompt, options: { settingsDelivery: 'argv', ...options, ...canUseTool, env: { ...process.env }, spawnClaudeCodeProcess } })
    for (let i = 0; i < 500 && !seen; i++) await new Promise((done) => setTimeout(done, 10))
    session.close?.()
    return seen ?? null
  }
  const result = { '': [await argsOf({})] }
  for (const key of keys) {
    if (!ARGV_SAMPLES[key]) continue
    result[key] = []
    for (const sample of ARGV_SAMPLES[key]) {
      try {
        result[key].push(await argsOf(sample))
      } catch (error) {
        result[key].push(`threw: ${String(error.message).replaceAll(sdkDir, '<sdk>')}`)
      }
    }
  }
  writeFileSync(out, JSON.stringify(result))
  process.exit(0) // the sessions above never end by themselves
}

/** The answer of the CI check `bump-probes` (slice 224) on that head: its conclusion and its table. Read-only calls. */
function probeCheck(head) {
  try {
    const runs = JSON.parse(gh(['api', `repos/{owner}/{repo}/commits/${head}/check-runs?check_name=${PROBE_CHECK}`])).check_runs ?? []
    const newest = [...runs].sort((a, b) => b.id - a.id)[0]
    if (!newest) return { check: 'missing', lines: [] }
    const check = newest.status === 'completed' ? newest.conclusion : 'pending'
    let lines = []
    if (newest.status === 'completed') {
      try {
        lines = gh(['run', 'view', '--job', String(newest.id), '--log']).split('\n').filter((l) => /\| probe|bump-probes: /.test(l)).map((l) => l.split('\t').at(-1))
      } catch {
        console.error('the log of the check could not be read')
      }
    }
    return { check, lines }
  } catch (error) {
    console.error(`the check ${PROBE_CHECK} could not be read: ${error.stderr || error.message}`)
    return { check: 'unknown', lines: [] }
  }
}

function prepare(number) {
  const pr = pullRequest(number, ['files', 'state', 'baseRefName'])
  const dirty = cleanHeadRefusal((pr.files ?? []).map((f) => f.path))
  if (dirty) throw new Exit(3, `#${number}: ${dirty}`)
  const head = pr.headRefOid
  git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`, `pull/${number}/head`])
  const base = git(['merge-base', MAIN, head]).trim()
  const from = versionsAt(base)
  const to = versionsAt(head)
  if (from.version === to.version) throw new Exit(3, `#${number} does not change ${SDK}`)

  const scratch = mkdtempSync(join(tmpdir(), 'bump-reread-'))
  const sdk = { old: install(scratch, 'old', from.install), new: install(scratch, 'new', to.install) }
  const cli = (side) => JSON.parse(readFileSync(join(sdk[side], 'package.json'), 'utf8')).claudeCodeVersion ?? null
  writeFileSync(
    join(scratch, 'versions.json'),
    `${JSON.stringify({ pr: Number(number), state: pr.state, branch: pr.headRefName, head, base, from: from.version, to: to.version, cliFrom: cli('old'), cliTo: cli('new') }, null, 2)}\n`
  )

  const relative = (side) => join(side, 'node_modules', SDK, 'sdk.d.ts')
  writeFileSync(join(scratch, 'sdk.d.ts.diff'), textDiff(scratch, relative('old'), relative('new')))

  const code = Object.fromEntries(Object.entries(sdk).map(([side, dir]) => [side, readFileSync(join(dir, 'sdk.mjs'), 'utf8')]))
  const strings = tripwireStrings(git(['show', `${head}:${TRIPWIRE_FILE}`]))
  if (strings.length === 0) throw new Exit(1, `no pinned string found in ${TRIPWIRE_FILE}`)
  writeFileSync(
    join(scratch, 'sdk.mjs.strings.json'),
    `${JSON.stringify(strings.map((string) => ({ string, old: code.old.includes(string), new: code.new.includes(string) })), null, 2)}\n`
  )

  const source = git(['show', `${head}:${ARGV_FILE}`])
  const keys = argvKeys(source)
  if (keys.length === 0) throw new Exit(1, `no ARGV_KEYS found in ${ARGV_FILE}`)
  console.error('capturing the command line of each option on both SDKs ...')
  const args = { old: capture(scratch, 'old', sdk.old, keys), new: capture(scratch, 'new', sdk.new, keys) }
  const plain = (side, key) => JSON.stringify(args[side][key] ?? null)
  const captured = (side, key) => Array.isArray(args[side][key]) && args[side][key].every(Array.isArray)
  const report = Object.fromEntries(
    keys.map((key) => {
      const ok = captured('old', key) && captured('new', key)
      return [
        key,
        {
          changed: !ok ? 'unknown' : plain('old', key) === plain('new', key) ? 'no' : 'yes',
          // false: the sample added nothing to the arguments, so "no" says nothing about this key.
          exercised: ok && args.old[key].some((a) => JSON.stringify(a) !== JSON.stringify(args.old[''][0])),
          old: args.old[key] ?? null,
          new: args.new[key] ?? null
        }
      ]
    })
  )
  const argv = {
    baseline: { changed: plain('old', '') === plain('new', '') ? 'no' : 'yes', old: args.old[''][0], new: args.new[''][0] },
    keys: report,
    delivery: sdkDelivery(source),
    probes: probeCheck(head)
  }
  writeFileSync(join(scratch, 'argv.json'), `${JSON.stringify(argv, null, 2)}\n`)
  console.log(scratch)
}

// ---------------------------------------------------------------- check-push

/** `git diff --raw -z --no-renames`: the path and the new mode of every changed file. */
function changes(worktree, range) {
  const parts = git(['diff', '--raw', '-z', '--no-renames', '--no-ext-diff', ...range], worktree).split('\0')
  const out = []
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ path: parts[i + 1], mode: parts[i].split(' ')[1] })
  return out
}

function checkPush(worktree) {
  if (!worktree) throw new Exit(64, USAGE)
  let base
  try {
    base = git(['merge-base', 'HEAD', '@{upstream}'], worktree).trim()
  } catch {
    throw new Exit(4, `${worktree}: the branch tracks no remote branch, so what it started on is unknown`)
  }
  // Decision 2607: only on the bump PR's own branch, never on main.
  if (!git(['rev-parse', '--symbolic-full-name', '@{upstream}'], worktree).startsWith('refs/remotes/origin/agents/claude-') || git(['rev-parse', '--abbrev-ref', 'HEAD'], worktree).trim() === 'main') {
    throw new Exit(4, `${worktree}: the branch must track origin/agents/claude-* and must not be main`)
  }
  // What HEAD would push, and what the folder holds besides: one can hide the other.
  const changed = [...changes(worktree, [base, 'HEAD']), ...changes(worktree, ['HEAD'])]
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], worktree).split('\0').filter(Boolean)
  const lines = new Map()
  for (const file of allowedPush([...changed.map((c) => c.path), ...untracked]).refused) lines.set(file, 'the re-read may not change this file')
  for (const { path, mode } of changed) if (!lines.has(path) && mode !== '100644') lines.set(path, 'removed or no longer a plain file')
  const full = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U1000000']
  const commentOnly = [[base, 'HEAD'], [base]].every((range) => argvChangeIsCommentOnly(git([...full, ...range, '--', ARGV_FILE], worktree)))
  if (!lines.has(ARGV_FILE) && !commentOnly) lines.set(ARGV_FILE, 'a line that is not a comment changed')
  if (lines.size === 0) return console.log('check-push: allowed')
  for (const [file, why] of lines) console.log(`${file}: ${why}`)
  throw new Exit(4, '')
}

// ---------------------------------------------------------------- mark

/** Decision 2660: the reads of the PR head after the first one, 5 s apart, so 60 s. */
const READS = 12
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * The commit the branch is at on GitHub, or 'no such branch' for the refusal. A git that cannot read `origin` throws, so `mark` exits 1
 * and can be run again: exit 5 would say the head moved, which voids the review.
 */
function branchHead(name) {
  const ref = `refs/heads/${name}`
  const found = git(['ls-remote', 'origin', ref]).split('\n').map((l) => l.split('\t')).find(([, at]) => at === ref)
  return found ? found[0] : 'no such branch'
}

/**
 * The PR once its head is `sha`. Right after a push GitHub can still answer the old head, so this waits, but only when the branch itself
 * is already at `sha` (decision 2661): any other difference is a head that really moved.
 */
function waitForHead(number, sha) {
  let pr = pullRequest(number, [])
  if (pr.headRefOid === sha) return pr
  const branch = branchHead(pr.headRefName)
  if (branch !== sha) throw new Exit(5, `${sha} is not the PR head (${pr.headRefOid}) and not the branch head (${branch})`)
  for (let read = 1; read <= READS; read++) {
    console.error(`bump-reread: waiting for GitHub: the PR head is still ${pr.headRefOid.slice(0, 7)}, the branch is ${sha.slice(0, 7)} (${read}/${READS})`)
    sleep(Number(process.env.BUMP_REREAD_RETRY_MS) || 5000)
    pr = pullRequest(number, [])
    if (pr.headRefOid === sha) return pr
  }
  throw new Exit(5, `${sha} is not the PR head (${pr.headRefOid}) after 60 s; GitHub has the branch at ${sha}`)
}

function mark(args) {
  const [number, sha, ...rest] = args
  const flags = {}
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--verdict', '--reason'].includes(rest[i]) || rest[i + 1] === undefined) throw new Exit(64, USAGE)
    flags[rest[i]] = rest[i + 1]
  }
  if (!sha || !VERDICTS.includes(flags['--verdict'])) throw new Exit(64, USAGE)
  const pr = waitForHead(number, sha)
  gh(markArgs({ sha, head: pr.headRefOid, verdict: flags['--verdict'], reason: flags['--reason'] }))
  console.log(`marked ${sha}: ${flags['--verdict']}`)
}

// ---------------------------------------------------------------- remark

/** How many first-parent commits of the PR are searched for the mark. */
const CHAIN = 50
/** The full name: a tag `origin/main`, which a plain `git fetch origin` brings along, would win over the short one. */
const MAIN = 'refs/remotes/origin/main'

/** The re-read statuses of a commit, from all pages (as `list` in scripts/bump-merge.mjs reads them): any login can post many. */
function rereadStatuses(sha) {
  const path = `repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100`
  const out = gh(['api', '--paginate', path, '--jq', '.[] | {id, context, state, creator: .creator.login} | @json'])
  return out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((s) => s.context === STATUS_CONTEXT)
}

/**
 * The commit of `chain` (newest first) whose LAND may be carried, or null. The newest commit that holds any re-read status decides, and
 * its newest status (the highest id) must be a success of `creator`: a BLOCK or STOP is never passed by an older LAND, and a status of
 * another login on top of one does not hide it (decision 2606).
 */
function markedCommit(chain, creator) {
  for (const sha of chain) {
    const newest = rereadStatuses(sha).reduce((a, b) => (!a || b.id > a.id ? b : a), undefined)
    if (newest) return newest.state === 'success' && newest.creator === creator ? sha : null
  }
  return null
}

/** What the PR changes at `commit`: its diff against where it left main, with nothing left to the user's git config that could hide some. */
const ownDiff = (commit) => {
  const base = git(['merge-base', commit, MAIN]).trim()
  const fixed = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--binary', '--no-color', '--src-prefix=a/', '--dst-prefix=b/']
  return git(['diff', ...fixed, base, commit])
}

function onMain(sha) {
  try {
    git(['merge-base', '--is-ancestor', sha, MAIN])
    return true
  } catch (error) {
    if (error.status === 1) return false
    throw error
  }
}

/** Slice 239c (decisions 2653, 2662-2664): main was merged into the bump after its re-read; carry the reviewer's LAND to the head. */
async function remark(args) {
  const [number, ...rest] = args
  if (rest.length > 0 && !(rest.length === 2 && rest[0] === '--verdict' && rest[1] === 'LAND')) throw new Exit(64, USAGE)
  // Imported here: `mark` runs without the merge's own rules. Decision 2625: the one login whose status counts.
  const { STATUS_CREATOR } = await import('./lib/bumpMerge.mjs')
  const head = pullRequest(number, []).headRefOid
  git(['fetch', '--quiet', 'origin', `+refs/heads/main:${MAIN}`, `pull/${number}/head`])
  // Not the commits of main: the mark of an earlier bump may sit there.
  const chain = git(['rev-list', '--first-parent', `--max-count=${CHAIN}`, head, `^${MAIN}`]).split('\n').filter(Boolean)
  const from = markedCommit(chain, STATUS_CREATOR)
  if (!from) throw new Exit(6, `no LAND mark of ${STATUS_CREATOR} on this branch`)
  if (from === head) throw new Exit(6, 'the head already has its mark')

  const commits = git(['rev-list', '--parents', `${from}..${head}`, `^${MAIN}`])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, ...parents] = line.split(' ')
      return { sha, parents }
    })
  const mainAncestors = new Set(commits.flatMap((c) => c.parents).filter(onMain))
  const refusal = remarkRefusal({ commits, mainAncestors, diffBefore: ownDiff(from), diffAfter: ownDiff(head) })
  if (refusal) throw new Exit(6, `remark refused: ${refusal}`)
  console.log(`remark: allowed: carried from ${from} over ${commits.length} merge(s) of main; the PR's own diff is unchanged`)
  console.log(`from ${from}\nhead ${head}`)
  if (rest.length === 0) return

  const pr = waitForHead(number, head)
  const description = `LAND by dozer-reviewer (remark of ${from.slice(0, 7)}: main merged, diff unchanged)`.slice(0, 140)
  gh(markArgs({ sha: head, head: pr.headRefOid, verdict: 'LAND' }).map((a) => (a.startsWith('description=') ? `description=${description}` : a)))
  console.log(`marked ${head}: LAND (remark of ${from})`)
}

// ----------------------------------------------------------------

const [command, ...rest] = process.argv.slice(2)
try {
  if (command === 'prepare' && rest.length === 1) {
    await bringParser()
    prepare(rest[0])
  } else if (command === 'check-push' && rest.length === 1) {
    await bringParser()
    checkPush(resolve(rest[0]))
  } else if (command === 'mark') mark(rest)
  else if (command === 'remark') await remark(rest)
  else if (command === '__capture' && rest.length === 3) await captureArgs(rest[0], rest[1], JSON.parse(rest[2]))
  else throw new Exit(64, USAGE)
} catch (error) {
  if (error.message) console.error(`bump-reread: ${error instanceof Exit ? error.message : error.stderr || error.message}`)
  process.exitCode = error instanceof Exit ? error.code : 1
}
