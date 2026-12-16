#!/usr/bin/env node
// Slice 86a (decisions 6, 623, 705; P1-P20 of docs/slices/86-agent-cli-bump.md): finds newer stable versions of the three bundled
// agents and bumps one provider at a time. Writes nothing to git (decision 85): it edits package.json, package-lock.json (through npm) and
// the pinned-version constants, and prints what it did. The workflow (slice 86b) does the branch, the checks and the pull request.
//
//   node scripts/bump-agents.mjs check [--json] [--root <dir>]
//   node scripts/bump-agents.mjs bump <claude|codex|copilot> [--json] [--root <dir>]
//   env AGENTS_BUMP_NPM  the npm binary (tests: tests/fakes/fakeNpm.mjs)
//   exit 0 ok or nothing to do, 1 refusal or npm failure, 2 usage
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const USAGE = 'usage: node scripts/bump-agents.mjs check [--json] [--root <dir>] | bump <claude|codex|copilot> [--json] [--root <dir>]'
const STABLE = /^\d+\.\d+\.\d+$/
const PIN_FILES = ['package.json', 'package-lock.json', 'src/main/codex/binary.ts', 'src/main/copilot/runtime.ts']
const CODEX_FILE = 'src/main/codex/binary.ts'
const COPILOT_FILE = 'src/main/copilot/runtime.ts'
const SDK_PACKAGE = '@anthropic-ai/claude-agent-sdk'
const COPILOT_SDK = '@github/copilot-sdk'
const COPILOT_PLATFORM = '@github/copilot-sdk-darwin-arm64'
const COPILOT_X64 = '@github/copilot-sdk-darwin-x64'
const CODEX_ALIAS = '@openai/codex-darwin-arm64'
const CODEX_X64 = '@openai/codex-darwin-x64'

class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(`refusing: ${message}`)
}

/** The three providers: where the pinned version is read from (`pinned` returns [raw text, version or '']) and which npm dist-tag is "latest" (P9: stable tags only). */
const PROVIDERS = [
  { id: 'claude', label: 'Claude', package: SDK_PACKAGE, tag: 'latest', pinned: (deps) => [deps[SDK_PACKAGE], deps[SDK_PACKAGE]], latest: (v) => v },
  {
    id: 'codex',
    label: 'Codex',
    package: '@openai/codex',
    tag: 'darwin-arm64',
    // Slice 182 (decision 1404): both arches are read and must sit on one version.
    pinned: (deps) => {
      const arm = deps[CODEX_ALIAS] ?? ''
      const x64 = deps[CODEX_X64] ?? ''
      const a = /^npm:@openai\/codex@(\d+\.\d+\.\d+)-darwin-arm64$/.exec(arm)
      const x = /^npm:@openai\/codex@(\d+\.\d+\.\d+)-darwin-x64$/.exec(x64)
      if (!a) return [arm, '']
      if (!x) return [x64, '']
      if (a[1] !== x[1]) refuse(`codex pins differ: arm64 ${a[1]}, x64 ${x[1]}`)
      return [arm, a[1]]
    },
    latest: (v) => {
      const m = /^(\d+\.\d+\.\d+)-darwin-arm64$/.exec(v)
      return m ? m[1] : ''
    }
  },
  {
    id: 'copilot',
    label: 'Copilot',
    package: COPILOT_SDK,
    tag: 'latest',
    pinned: (deps) => {
      const a = deps[COPILOT_SDK]
      const b = deps[COPILOT_PLATFORM]
      const c = deps[COPILOT_X64]
      if (a !== b || a !== c) refuse(`copilot pins differ: ${COPILOT_SDK} ${a}, ${COPILOT_PLATFORM} ${b}, ${COPILOT_X64} ${c}`)
      return [a, a]
    },
    latest: (v) => v
  }
]

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = { json: false, root: resolve(dirname(fileURLToPath(import.meta.url)), '..') }
  const positional = []
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--json') flags.json = true
    else if (rest[i] === '--root' && rest[i + 1] !== undefined) flags.root = resolve(rest[++i])
    else if (rest[i]?.startsWith('--')) return null
    else positional.push(rest[i])
  }
  if (command === 'check' && positional.length === 0) return { command, ...flags }
  if (command === 'bump' && positional.length === 1 && PROVIDERS.some((p) => p.id === positional[0])) {
    return { command, provider: positional[0], ...flags }
  }
  return null
}

const npmBinary = () => process.env.AGENTS_BUMP_NPM || 'npm'
// A test stand-in written in JavaScript runs through node: Windows cannot execute a .mjs file directly (EFTYPE). Any other binary is called as before.
const viaNode = (bin, args) => (/\.m?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args])

const MAX_BUFFER = 64 * 1024 * 1024

/** `npm view ...`; on a failure npm's stderr is passed on (a registry or network error shows in the log) and '' is returned
 * (an unpublished version is a normal answer, not a crash). */
function npmView(root, args) {
  try {
    return execFileSync(...viaNode(npmBinary(), ['view', ...args]), { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_BUFFER }).trim()
  } catch (error) {
    if (error.stderr) process.stderr.write(String(error.stderr))
    return ''
  }
}

const compare = (a, b) => {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1
  return 0
}

function readState(root, provider) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const [rawPinned, pinned] = provider.pinned({ ...pkg.dependencies, ...pkg.optionalDependencies })
  if (!STABLE.test(pinned ?? '')) refuse(`cannot read the pinned ${provider.label} version from package.json ('${rawPinned ?? ''}')`)
  const raw = npmView(root, [provider.package, `dist-tags.${provider.tag}`])
  const latest = provider.latest(raw)
  if (!STABLE.test(latest)) refuse(`${provider.package} ${provider.tag} is '${raw}', not a stable X.Y.Z`)
  const c = compare(latest, pinned)
  return { provider: provider.id, pinned, latest, status: c > 0 ? 'behind' : c === 0 ? 'current' : 'ahead' }
}

function check(opts) {
  const providers = PROVIDERS.map((p) => readState(opts.root, p))
  if (opts.json) return JSON.stringify({ providers })
  return providers
    .map((s) => `${s.provider.padEnd(8)}${s.status === 'behind' ? `${s.pinned} -> ${s.latest}` : s.pinned}  ${s.status}`)
    .join('\n')
}

/** The line `export const NAME = '...'` must be in the file exactly once; returns the file text and its current value. */
function constantOf(root, file, name) {
  const pattern = new RegExp(`^export const ${name} = '[^']*'$`, 'gm')
  const text = readFileSync(join(root, file), 'utf8')
  const found = text.match(pattern) ?? []
  if (found.length !== 1) refuse(`${name} is not exactly once in ${file}`)
  return { text, value: /'([^']*)'/.exec(found[0])[1] }
}

const setConstant = (text, name, value) =>
  text.replace(new RegExp(`^export const ${name} = '[^']*'$`, 'm'), () => `export const ${name} = '${value}'`)

function stableField(root, spec, field) {
  const value = npmView(root, [spec, field])
  if (!STABLE.test(value)) refuse(`${spec} has no stable ${field} ('${value}')`)
  return value
}

function bump(opts) {
  const { root } = opts
  const provider = PROVIDERS.find((p) => p.id === opts.provider)
  let tree = ''
  try {
    tree = execFileSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    /* not a repository */
  }
  if (tree !== 'true') refuse(`${root} is not a git work tree`)
  const dirty = execFileSync('git', ['-C', root, 'status', '--porcelain', '--', ...PIN_FILES], { encoding: 'utf8' }).trimEnd()
  if (dirty) refuse(`uncommitted changes to the pin files:\n${dirty}`)

  const state = readState(root, provider)
  const { pinned, latest } = state
  if (state.status !== 'behind') {
    return opts.json
      ? JSON.stringify({ provider: provider.id, changed: false, pinned, latest })
      : `${provider.id} is ${state.status} (${pinned}); nothing to do`
  }

  // Validate everything before the first write.
  let installs
  let packages
  let extra
  let rewrite = () => {}
  if (provider.id === 'claude') {
    const newCli = stableField(root, `${SDK_PACKAGE}@${latest}`, 'claudeCodeVersion')
    // The old CLI is the pinned SDK's claudeCodeVersion from the registry: node_modules does not exist yet in the bump job (slice 87, P1).
    const oldRaw = npmView(root, [`${SDK_PACKAGE}@${pinned}`, 'claudeCodeVersion'])
    const oldCli = STABLE.test(oldRaw) ? oldRaw : 'unknown'
    installs = [[`${SDK_PACKAGE}@${latest}`]]
    packages = [{ name: SDK_PACKAGE, from: pinned, to: latest }]
    extra = { label: 'bundled CLI', from: oldCli, to: newCli }
  } else if (provider.id === 'codex') {
    // Slice 182 (P2): the x64 twin of the new version must be published before the first write.
    if (npmView(root, [`@openai/codex@${latest}-darwin-x64`, 'version']) !== `${latest}-darwin-x64`) refuse(`@openai/codex@${latest}-darwin-x64 is not published`)
    const current = constantOf(root, CODEX_FILE, 'PINNED_CODEX_VERSION')
    installs = [
      ['--save-optional', `${CODEX_ALIAS}@npm:@openai/codex@${latest}-darwin-arm64`],
      ['--save-optional', `${CODEX_X64}@npm:@openai/codex@${latest}-darwin-x64`]
    ]
    packages = [
      { name: CODEX_ALIAS, from: pinned, to: latest },
      { name: CODEX_X64, from: pinned, to: latest }
    ]
    rewrite = () => writeFileSync(join(root, CODEX_FILE), setConstant(current.text, 'PINNED_CODEX_VERSION', latest))
  } else {
    if (npmView(root, [`${COPILOT_PLATFORM}@${latest}`, 'version']) !== latest) refuse(`${COPILOT_PLATFORM}@${latest} is not published`)
    if (npmView(root, [`${COPILOT_X64}@${latest}`, 'version']) !== latest) refuse(`${COPILOT_X64}@${latest} is not published`)
    const runtime = stableField(root, `${COPILOT_SDK}@${latest}`, 'copilotCliVersion')
    const sdkConst = constantOf(root, COPILOT_FILE, 'PINNED_COPILOT_SDK_VERSION')
    const runtimeConst = constantOf(root, COPILOT_FILE, 'PINNED_COPILOT_RUNTIME_VERSION')
    installs = [[`${COPILOT_SDK}@${latest}`], ['--save-optional', `${COPILOT_PLATFORM}@${latest}`], ['--save-optional', `${COPILOT_X64}@${latest}`]]
    packages = [
      { name: COPILOT_SDK, from: pinned, to: latest },
      { name: COPILOT_PLATFORM, from: pinned, to: latest },
      { name: COPILOT_X64, from: pinned, to: latest }
    ]
    extra = { label: 'runtime', from: runtimeConst.value, to: runtime }
    rewrite = () =>
      writeFileSync(join(root, COPILOT_FILE), setConstant(setConstant(sdkConst.text, 'PINNED_COPILOT_SDK_VERSION', latest), 'PINNED_COPILOT_RUNTIME_VERSION', runtime))
  }

  // Slice 113 (B6): the darwin-only platform packages are optionalDependencies, so they are installed with --save-optional, one call each.
  for (const args of installs) {
    try {
      execFileSync(...viaNode(npmBinary(), ['install', '--save-exact', ...args]), { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_BUFFER })
    } catch (error) {
      if (error.stderr) process.stderr.write(String(error.stderr))
      throw new Refusal(`npm install failed (exit ${error.status ?? 'unknown'})`)
    }
  }
  rewrite()

  if (opts.json) {
    const result = { provider: provider.id, changed: true, from: pinned, to: latest, branch: `agents/${provider.id}-${latest}`, packages }
    if (extra) result.extra = extra
    return JSON.stringify(result)
  }
  return [`bumped ${provider.id} ${pinned} -> ${latest}`, ...(extra ? [`${extra.label} ${extra.from} -> ${extra.to}`] : [])].join('\n')
}

/** Sets process.exitCode instead of calling process.exit, so a long stderr write is flushed before the process ends. */
function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts) {
    process.stderr.write(`${USAGE}\n`)
    process.exitCode = 2
    return
  }
  try {
    process.stdout.write(`${opts.command === 'check' ? check(opts) : bump(opts)}\n`)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  }
}

main()
